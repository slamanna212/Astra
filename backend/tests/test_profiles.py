"""Profile/Bots behaviour: registry, per-profile worker isolation, native Bot Chats.

No live Hermes home, provider, MCP server or OpenViking instance is touched: each test builds
a throwaway home under ``tmp_path``. Bot Chat tests use Hermes' real ``SessionDB`` when its
source tree is present, and skip (never fake) when it is not.
"""

from __future__ import annotations

import os
import sqlite3
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import astra.profiles as profile_registry
from astra.auth import hash_password
from astra.config import Settings
from tests.conftest import CSRF, PASSWORD, login

HERMES_SRC = Path(os.environ.get("ASTRA_TEST_HERMES_SRC", "/opt/hermes"))
HERMES_AVAILABLE = (HERMES_SRC / "hermes_state.py").is_file()
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def make_settings(tmp_path: Path, **overrides) -> Settings:
    home = tmp_path / "hermes"
    home.mkdir(parents=True, exist_ok=True)
    (home / "config.yaml").write_text(
        "model:\n  default: base-model\n  provider: openrouter\n", encoding="utf-8"
    )
    (home / "SOUL.md").write_text("default soul", encoding="utf-8")
    values = {
        "HERMES_HOME": str(home),
        "ASTRA_PASSWORD_HASH": hash_password(PASSWORD, n=2**14),
        "ASTRA_SESSION_SECRET": "test-secret-" + "y" * 40,
        "ASTRA_COOKIE_SECURE": "false",
        "ASTRA_STATIC_DIR": str(tmp_path / "static"),
        "ASTRA_WORKSPACE_DIR": str(tmp_path / "workspace"),
    }
    settings = Settings.from_env(values)
    return replace(settings, **overrides) if overrides else settings


def add_profile(settings: Settings, name: str, *, soul: str, model: str = "writer-model") -> Path:
    home = settings.hermes_home / "profiles" / name
    home.mkdir(parents=True)
    (home / "config.yaml").write_text(
        f"model:\n  default: {model}\n  provider: fake\n", encoding="utf-8"
    )
    (home / "profile.yaml").write_text(f"description: {name} bot\n", encoding="utf-8")
    (home / "SOUL.md").write_text(soul, encoding="utf-8")
    return home


@pytest.fixture
def gateway(tmp_path):
    from astra.app import create_app

    settings = make_settings(tmp_path)
    client = TestClient(create_app(settings))
    client.__enter__()
    try:
        yield client, settings
    finally:
        client.__exit__(None, None, None)


def test_roster_path_guards_and_legacy_surface(gateway, monkeypatch):
    client, settings = gateway
    add_profile(settings, "writer", soul="writer soul")
    add_profile(settings, "researcher", soul="researcher soul")
    outside = settings.hermes_home / "outside"
    outside.mkdir()
    (outside / "config.yaml").write_text("model: {default: nope}\n", encoding="utf-8")
    (settings.hermes_home / "profiles" / "escape").symlink_to(outside, target_is_directory=True)
    (settings.hermes_home / "profiles" / "bare").mkdir()  # no identity file: not a profile
    (settings.hermes_home / "profiles" / "apikey").mkdir()
    (settings.hermes_home / "profiles" / "apikey" / "config.yaml").write_text(
        "model:\n  default: m\n  provider: p\n  api_key: sk-should-never-be-returned\n",
        encoding="utf-8",
    )

    # Readiness must come from the home's own .env, not whatever keys the test host exports.
    for key in list(os.environ):
        if key.endswith(("_API_KEY", "_API_TOKEN", "_AUTH_TOKEN")):
            monkeypatch.delenv(key)
    (settings.hermes_home / ".env").write_text(
        "OPENAI_API_KEY=sk-default-secret\n", encoding="utf-8"
    )

    assert client.get("/api/bots").status_code == 401
    login(client)

    response = client.get("/api/bots")
    assert response.status_code == 200, response.text
    names = [row["name"] for row in response.json()["profiles"]]
    assert names == ["default", "apikey", "researcher", "writer"]
    assert "sk-should-never-be-returned" not in response.text
    assert "api_key" not in response.text
    assert "sk-default-secret" not in response.text
    # Readiness is reported, key material is not.
    assert response.json()["profiles"][0]["credentials_ready"] is True
    assert [row["title"] for row in response.json()["profiles"][1:]] == [
        "apikey",
        "researcher",
        "writer",
    ]

    assert client.get("/api/bots/escape").status_code == 404
    assert client.get("/api/bots/bare").status_code == 404
    assert client.get("/api/profiles/missing/sessions").status_code == 404
    assert client.get("/api/bots/..%2F..%2Fetc").status_code == 404
    # A URL-encoded traversal never resolves outside the profiles root either.
    assert client.get("/api/profiles/escape/sessions").status_code == 404

    detail = client.get("/api/bots/writer")
    assert detail.status_code == 200, detail.text
    assert detail.json()["soul"] == "writer soul"
    assert detail.json()["model"] == "writer-model"

    # The pre-profiles surface still answers for the default profile.
    legacy = client.get("/api/memory/files")
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["files"]["soul"] == "default soul"
    scoped = client.get("/api/profiles/writer/memory/files")
    assert scoped.status_code == 200, scoped.text
    assert scoped.json()["files"]["soul"] == "writer soul"


def test_two_profiles_run_in_distinct_workers(gateway):
    """The gateway holds only remote handles."""
    client, settings = gateway
    alpha = add_profile(settings, "alpha", soul="alpha soul", model="alpha-model")
    beta = add_profile(settings, "beta", soul="beta soul", model="beta-model")

    login(client)
    first = client.get("/api/profiles/alpha/memory/files")
    second = client.get("/api/profiles/beta/memory/files")
    assert [first.status_code, second.status_code] == [200, 200], [first.text, second.text]
    assert [first.json()["files"]["soul"], second.json()["files"]["soul"]] == [
        "alpha soul",
        "beta soul",
    ]

    contexts = client.app.state.contexts.loaded()
    assert len({os.getpid(), contexts["alpha"].process.pid, contexts["beta"].process.pid}) == 3
    assert os.environ["HERMES_HOME"] == str(settings.hermes_home)
    assert not contexts["alpha"].settings.session_secret
    assert contexts["alpha"].settings.hermes_home == alpha
    assert contexts["beta"].settings.hermes_home == beta
    # Each bot answers with its own model, and the default profile is untouched.
    assert client.get("/api/bots/alpha").json()["model"] == "alpha-model"
    assert client.get("/api/bots/beta").json()["model"] == "beta-model"
    assert client.app.state.ctx.settings.hermes_home == settings.hermes_home

    # An unknown bot never resolves to a real home.
    assert client.get("/api/profiles/nope/memory/files").status_code == 404


def _fake_admin(created: list[dict], deleted: list[str]):
    """A stand-in for the native Hermes CLI boundary (that path needs the real source tree)."""

    def run(op: dict) -> dict:
        name = op["name"]
        if op["op"] == "create":
            home = Path(os.environ["HERMES_HOME"]) / "profiles" / name
            source = op.get("clone_from")
            home.mkdir(parents=True)
            if source:
                (home / "config.yaml").write_text("model:\n  default: cloned\n  provider: fake\n")
            else:
                (home / "config.yaml").write_text("model:\n  default: fresh\n  provider: fake\n")
            (home / "profile.yaml").write_text("description: ''\n")
            (home / "SOUL.md").write_text("")
            created.append(op)
            return {"ok": True, "name": name, "path": str(home)}
        if op["op"] == "describe":
            path = Path(os.environ["HERMES_HOME"]) / "profiles" / name / "profile.yaml"
            path.write_text(f"description: {op['description']}\n")
            return {"ok": True}
        if op["op"] == "pin_model":
            path = Path(os.environ["HERMES_HOME"]) / "profiles" / name / "config.yaml"
            path.write_text(f"model:\n  default: {op['model']}\n  provider: {op['provider']}\n")
            return {"ok": True}
        if op["op"] == "delete":
            import shutil

            shutil.rmtree(Path(os.environ["HERMES_HOME"]) / "profiles" / name)
            deleted.append(name)
            return {"ok": True}
        raise AssertionError(f"unexpected admin op {op}")

    return run


def test_profile_crud_ui_meta_and_avatar(gateway, monkeypatch):
    client, settings = gateway
    created: list[dict] = []
    deleted: list[str] = []
    monkeypatch.setenv("HERMES_HOME", str(settings.hermes_home))
    monkeypatch.setattr(profile_registry, "_admin_runner", _fake_admin(created, deleted))
    login(client)

    assert client.post("/api/bots", json={"name": "Bad Name"}, headers=CSRF).status_code == 422
    assert client.post("/api/bots", json={"name": "default"}, headers=CSRF).status_code == 422
    response = client.post(
        "/api/bots",
        json={
            "name": "editor",
            "title": "Copy Editor",
            "description": "Edits copy",
            "soul": "Be precise",
        },
        headers=CSRF,
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["title"] == "Copy Editor"
    assert body["description"] == "Edits copy"
    assert body["soul"] == "Be precise"
    assert body["is_default"] is False
    assert body["hidden"] is False

    # Duplicate names are rejected before the native boundary is invoked again.
    assert client.post("/api/bots", json={"name": "editor"}, headers=CSRF).status_code == 409
    assert len(created) == 1

    home = settings.hermes_home / "profiles" / "editor"
    import yaml

    meta = yaml.safe_load((home / "profile.yaml").read_text())
    assert meta["ui_meta"]["hermes-bots"]["title"] == "Copy Editor"
    assert meta["_ui_meta_revisions"]["title"] == 1

    patched = client.patch(
        "/api/bots/editor",
        json={
            "hidden": True,
            "section": "Editorial",
            "title": "Copy",
            "model": "m2",
            "provider": "p2",
        },
        headers=CSRF,
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["hidden"] is True
    assert patched.json()["section"] == "Editorial"
    assert patched.json()["model"] == "m2"
    meta = yaml.safe_load((home / "profile.yaml").read_text())
    assert meta["ui_meta"]["hermes-bots"] == {
        "title": "Copy",
        "hidden": True,
        "section": "Editorial",
    }
    assert meta["_ui_meta_revisions"]["title"] == 2
    assert patched.json()["color"] is None

    # The editor re-sends the current model with every save: that is not a re-pin and needs
    # no provider. A new model alone keeps the profile's provider.
    resent = client.patch(
        "/api/bots/editor", json={"title": "Copy Ed", "model": "m2"}, headers=CSRF
    )
    assert resent.status_code == 200, resent.text
    assert resent.json()["title"] == "Copy Ed"
    model_only = client.patch("/api/bots/editor", json={"model": "m3"}, headers=CSRF)
    assert model_only.status_code == 200, model_only.text
    assert (model_only.json()["model"], model_only.json()["provider"]) == ("m3", "p2")
    # Without any provider to keep, the save is rejected before anything is written.
    (home / "config.yaml").write_text("model:\n  default: m3\n")
    rejected = client.patch("/api/bots/editor", json={"title": "Nope", "model": "m4"}, headers=CSRF)
    assert rejected.status_code == 422
    assert client.get("/api/bots/editor").json()["title"] == "Copy Ed"
    (home / "config.yaml").write_text("model:\n  default: m3\n  provider: p2\n")

    colored = client.patch("/api/bots/editor", json={"color": "#C9495A"}, headers=CSRF)
    assert colored.status_code == 200, colored.text
    assert colored.json()["color"] == "#c9495a"
    assert (
        yaml.safe_load((home / "profile.yaml").read_text())["ui_meta"]["hermes-bots"]["color"]
        == "#c9495a"
    )
    for bad_color in ("red", "#fff", "#c9495a; x", "url(#a)"):
        assert (
            client.patch("/api/bots/editor", json={"color": bad_color}, headers=CSRF).status_code
            == 422
        )
    uncolored = client.patch("/api/bots/editor", json={"color": None}, headers=CSRF)
    assert uncolored.json()["color"] is None
    assert (
        "color" not in yaml.safe_load((home / "profile.yaml").read_text())["ui_meta"]["hermes-bots"]
    )

    upload = client.post(
        "/api/bots/editor/avatar", files={"file": ("a.png", PNG, "image/png")}, headers=CSRF
    )
    assert upload.status_code == 200, upload.text
    assert upload.json()["avatar_url"] == "/api/bots/editor/avatar"
    assert (home / "assets" / "avatar.png").read_bytes() == PNG
    image = client.get("/api/bots/editor/avatar")
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/png"

    bad = client.post(
        "/api/bots/editor/avatar",
        files={"file": ("a.svg", b"<svg onload=alert(1)>", "image/svg+xml")},
        headers=CSRF,
    )
    assert bad.status_code == 415
    big = client.post(
        "/api/bots/editor/avatar",
        files={"file": ("big.png", PNG + b"\x00" * (2_000_001)), "content-type": "image/png"},
        headers=CSRF,
    )
    assert big.status_code == 413

    cleared = client.delete("/api/bots/editor/avatar", headers=CSRF)
    assert cleared.status_code == 200
    assert cleared.json()["avatar_url"] is None
    assert client.get("/api/bots/editor/avatar").status_code == 404

    assert client.delete("/api/bots/default", headers=CSRF).status_code == 409
    assert client.delete("/api/bots/editor", headers=CSRF).status_code == 204
    assert deleted == ["editor"]
    assert client.get("/api/bots/editor").status_code == 404


def test_canonical_bot_chat_uses_native_title_hidden_pin(tmp_path):
    if not HERMES_AVAILABLE:
        pytest.skip("Hermes source tree not available")
    from astra.app import create_app

    settings = make_settings(tmp_path, hermes_src=HERMES_SRC)
    add_profile(settings, "writer", soul="writer soul")
    client = TestClient(create_app(settings))
    with client:
        login(client)
        first = client.post("/api/bots/writer/bot-chat", headers=CSRF)
        assert first.status_code == 200, first.text
        session_id = first.json()["session_id"]
        assert first.json()["created"] is True

        again = client.post("/api/bots/writer/bot-chat", headers=CSRF)
        assert again.json() == {"session_id": session_id, "created": False}

        db_path = settings.hermes_home / "profiles" / "writer" / "state.db"
        with sqlite3.connect(db_path) as db:
            row = db.execute(
                "SELECT title, hidden, pinned, archived FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
        assert row == ("Bot Chat", 1, 1, 0)

        # The roster previews and click target are the same canonical row.
        rows = {row["name"]: row for row in client.get("/api/bots").json()["profiles"]}
        assert rows["writer"]["bot_session_id"] == session_id

        assert client.post("/api/bots/writer/read", headers=CSRF).status_code == 204
        with sqlite3.connect(db_path) as db:
            assert (
                db.execute(
                    "SELECT last_read_at FROM sessions WHERE id = ?", (session_id,)
                ).fetchone()[0]
                is not None
            )

        archived = client.patch(
            f"/api/profiles/writer/sessions/{session_id}", json={"archived": True}, headers=CSRF
        )
        assert archived.status_code == 200, archived.text

        # Archiving retires the canonical chat; the next open mints a fresh one and the
        # retired row keeps its history but loses the name (native UNIQUE(title) rule).
        fresh = client.post("/api/bots/writer/bot-chat", headers=CSRF)
        assert fresh.status_code == 200, fresh.text
        new_id = fresh.json()["session_id"]
        assert new_id != session_id
        with sqlite3.connect(db_path) as db:
            old = db.execute(
                "SELECT title, archived FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            new = db.execute(
                "SELECT title, hidden, pinned FROM sessions WHERE id = ?", (new_id,)
            ).fetchone()
        assert old == (None, 1)
        assert new == ("Bot Chat", 1, 1)


def test_work_boundary(gateway, monkeypatch):
    client, settings = gateway
    home = add_profile(settings, "work", soul="work soul")
    monkeypatch.setenv("DEFAULT_ONLY_SECRET", "not-for-worker")
    url = "/api/profiles/work/chat/active"
    assert client.get(url).status_code == 401
    login(client)
    assert client.post("/api/profiles/work/chat/a/send").status_code == 403
    assert not client.app.state.contexts.loaded()
    assert client.get(url).json() == {"turns": []}
    worker = client.app.state.contexts.loaded()["work"]
    assert worker.socket_path.parent.stat().st_mode & 0o777 == 0o700
    assert worker.socket_path.stat().st_mode & 0o777 == 0o600
    env = Path(f"/proc/{worker.process.pid}/environ").read_bytes()
    assert b"DEFAULT_ONLY_SECRET=" not in env
    assert f"HERMES_HOME={home}".encode() in env
    for route in ("memory/files", "openviking/health", "auth/login", "bots"):
        assert client.get(f"/api/profiles/work/{route}").status_code == 404
    assert os.environ["HERMES_HOME"] == str(settings.hermes_home)


def test_work_preserves_session_store_without_learning():
    from astra.profile_worker import private_agent

    class Agent:
        def __init__(self, **kwargs):
            self.options = kwargs

    store = object()
    agent = private_agent(Agent)(session_db=store, enabled_toolsets=["memory"])
    assert agent.options["session_db"] is store
    assert agent.options["skip_memory"] and agent.options["skip_background_review"]
    assert {"memory", "skills", "openviking"} <= set(agent.options["disabled_toolsets"])


def test_work_sse_disconnect_and_history(tmp_path):
    import asyncio

    from astra.app import create_app

    if not HERMES_AVAILABLE:
        pytest.skip("Hermes source tree not available")
    settings = make_settings(tmp_path, hermes_src=HERMES_SRC)
    add_profile(settings, "work", soul="work soul")
    with TestClient(create_app(settings)) as client:
        login(client)
        sid = client.post("/api/bots/work/bot-chat", headers=CSRF).json()["session_id"]
        path = f"/api/profiles/work/chat/{sid}/stream"
        cookie = client.build_request("GET", path).headers["cookie"].encode()

        async def stream():
            disconnected = asyncio.Event()
            body = bytearray()
            first = True

            async def receive():
                nonlocal first
                if first:
                    first = False
                    return {"type": "http.request", "body": b""}
                await disconnected.wait()
                return {"type": "http.disconnect"}

            async def send(message):
                if message["type"] == "http.response.start":
                    assert message["status"] == 200
                    assert dict(message["headers"])[b"content-type"].startswith(
                        b"text/event-stream"
                    )
                else:
                    body.extend(message["body"])
                    if b"event: state" in body:
                        disconnected.set()

            scope = {
                "type": "http",
                "method": "GET",
                "path": path,
                "query_string": b"after_seq=0",
                "headers": [(b"cookie", cookie), (b"last-event-id", b"0")],
            }
            async with asyncio.timeout(8):
                await client.app(scope, receive, send)
            assert b": connected" in body and b"event: state" in body

        client.portal.call(stream)
        assert client.get(f"/api/profiles/work/sessions/{sid}").status_code == 200
        worker = client.app.state.contexts.loaded()["work"]
    assert worker.process.poll() is not None and not worker.socket_path.exists()
