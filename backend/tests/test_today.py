import json
import sqlite3
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from astra import connected, today
from astra.app import create_app
from astra.config import Settings
from tests.conftest import CSRF, SECRET, login


@pytest.fixture
def settings(tmp_path, password_hash, monkeypatch):
    from astra import hermes_bridge

    def offline(*args):
        raise ConnectionError

    monkeypatch.setattr(hermes_bridge, "today_read", offline)
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("ASTRA_DELIVERABLES_DIR", str(tmp_path / "deliverables"))
    monkeypatch.setenv("HERMES_HOME", str(home))
    return Settings.from_env(
        {
            "HERMES_HOME": str(home),
            "ASTRA_DATA_DIR": str(tmp_path / "data"),
            "ASTRA_PASSWORD_HASH": password_hash,
            "ASTRA_SESSION_SECRET": SECRET,
            "ASTRA_COOKIE_SECURE": "false",
        }
    )


def test_stop_checks_turn(settings, monkeypatch):
    with TestClient(create_app(settings)) as client:
        login(client)
        async def stop(session, turn_id=None):
            return turn_id == "current"
        monkeypatch.setattr(client.app.state.ctx.chat, "stop", stop)
        assert client.post("/api/chat/s/stop?turn_id=current", headers=CSRF).status_code == 204
        assert client.post("/api/chat/s/stop?turn_id=old", headers=CSRF).status_code == 409


def test_seen(settings):
    with TestClient(create_app(settings)) as client:
        url = "/api/today"
        assert client.get(url).status_code == 401
        login(client)
        data = client.get(url).json()
        assert data["seen_at"] == 0 and data["as_of"] <= time.time()
        assert set(data) == {"as_of", "seen_at", "needs", "day", "recent", "status", "errors"}
        for stamp in [110.5, 100]:
            assert client.put(url + "/seen", json={"seen_at": stamp}, headers=CSRF).json() == {
                "seen_at": 110.5
            }
        assert client.get(url).json()["seen_at"] == 110.5
        assert (settings.profile_data_dir / "work.sqlite3").exists()
        assert client.put(url + "/seen", json={"seen_at": -1}, headers=CSRF).status_code == 422


def test_tasks(settings):
    ctx = SimpleNamespace(settings=settings)
    with connected._write(settings) as db:
        for i, status in enumerate(["done", "blocked", "interrupted", "review", "done"]):
            task = dict(
                connected._new("s", str(i), "chat"), status=status, updated=i + 1, id=str(i)
            )
            if i == 4:
                task["parent_id"] = "2"
            db.execute("insert into tasks values(?,?,?)", (str(i), i + 1, json.dumps(task)))
    today.seen(settings, 1)
    data = today.snapshot(ctx)
    assert {row["title"] for row in data["needs"]} == {"1", "3"}
    assert [row["title"] for row in data["recent"]] == ["2"]
    assert data["recent"][0]["children"][0]["target"] == "/tasks?task=4"


def test_work(settings):
    today.seen(settings, 1)
    with sqlite3.connect(settings.work_db) as db:
        db.execute("create table reviews(id,proposal,status,created)")
        db.execute(
            "insert into reviews values(?,?,?,?)",
            (
                "r",
                json.dumps({"repo": "a/b", "head": "f&x", "base": "main"}),
                "ready",
                int(time.time()),
            ),
        )
        db.execute("create table snapshots(id,path,created)")
        db.execute("insert into snapshots values('a&b','report',CURRENT_TIMESTAMP)")
    result = today.snapshot(SimpleNamespace(settings=settings))
    assert "head=f%26x" in result["needs"][0]["target"]
    assert result["recent"][0]["target"] == "/deliverables?revision=a%26b"


def test_cron_isolated(settings, monkeypatch):
    settings.paths.cron_jobs.parent.mkdir(exist_ok=True)
    settings.paths.cron_jobs.write_text(
        json.dumps(
            {
                "jobs": [
                    {
                        "id": "nightly",
                        "name": "Nightly",
                        "last_status": "error",
                        "last_run_at": "2026-01-01T00:00:00Z",
                    }
                ]
            }
        )
    )

    def fail(settings):
        raise ValueError("private")

    monkeypatch.setattr(connected, "list_tasks", fail)
    result = today.snapshot(SimpleNamespace(settings=settings))
    assert result["needs"][0]["target"] == "/cron/nightly"
    assert result["errors"][0]["source"] == "tasks" and "private" not in str(result)


def test_bridge(settings, monkeypatch):
    from astra import hermes_bridge as bridge

    monkeypatch.undo()
    monkeypatch.setenv("HERMES_HOME", str(settings.hermes_home))
    calls = []

    def entry(name, *, scope=None):
        def handler(args, **kwargs):
            calls.append((name, args))
            return json.dumps({"result": json.dumps({"overdue": []})})

        return SimpleNamespace(handler=handler, toolset="mcp-opentodo")

    modules = {
        "tools.registry": SimpleNamespace(registry=SimpleNamespace(get_entry=entry)),
        "tools.mcp_tool_discovery": SimpleNamespace(
            get_mcp_status=lambda: [
                {"name": "opentodo", "connected": True},
                {"name": "homelab", "connected": False},
            ]
        ),
    }
    monkeypatch.setattr(bridge, "_import", modules.__getitem__)
    assert bridge.today_read(settings, "opentodo") == {"overdue": []}
    with pytest.raises(KeyError):
        bridge.today_read(settings, "delete_task")
    with pytest.raises(ConnectionError):
        bridge.today_read(settings, "homelab")
    assert calls == [("mcp__opentodo__today_summary", {})]


def test_live(settings, monkeypatch):
    import threading

    from astra import hermes_bridge

    gate = threading.Event()
    calls = []

    def fake(settings, source):
        calls.append(source)
        if source == "homelab":
            raise ConnectionError
        assert gate.wait(3)
        return {
            "overdue": [
                {"id": "a", "title": "Invoice", "due_date": "2026-01-01", "target": "//bad"}
            ],
            "due_today": [],
        }

    monkeypatch.setattr(hermes_bridge, "today_read", fake)
    ctx = SimpleNamespace(settings=settings)
    first = today.snapshot(ctx)
    gate.set()
    assert not first["day"]
    for _ in range(50):
        data = today.snapshot(ctx)
        if data["day"] and data["errors"]:
            break
        time.sleep(0.01)
    assert data["day"][0]["target"] == "/tasks"
    assert data["errors"] == [{"source": "homelab", "message": "Disconnected"}]
    assert sorted(calls) == ["homelab", "opentodo"]


@pytest.mark.anyio
async def test_waiting_turn(settings):
    from astra.routes.today import index

    async def active():
        return [("a/b", "chat", True), ("busy", "chat", False)]

    data = await index(SimpleNamespace(settings=settings, chat=SimpleNamespace(active_turns=active)))
    assert [item["target"] for item in data["needs"]] == ["/chats/a%2Fb"]


def test_stream(settings):
    import asyncio

    from astra.routes import today as routes

    async def check():
        ctx = SimpleNamespace(settings=settings)
        response = await routes.stream(ctx)
        assert response.media_type == "text/event-stream"
        frame = await anext(response.body_iterator)
        assert frame.startswith("event: message\ndata: ")
        assert set(json.loads(frame.split("data: ")[1])) == set(today.snapshot(ctx))
        await response.body_iterator.aclose()

    asyncio.run(check())
