import json
from types import SimpleNamespace

import pytest

from astra import browser_activity as a


def test_isolated_steps_and_cleanup(monkeypatch, tmp_path):
    calls, closed = [], []
    runtime = SimpleNamespace(
        browser_exec=lambda **kw: calls.append(kw) or '{"success":true,"output":"password"}',
        _backend_cache_key=lambda task, name: name,
    )
    monkeypatch.setattr(a, "_runtime", lambda: runtime)
    monkeypatch.setattr(a, "_cleanup", closed.append)
    monkeypatch.setattr(a, "_plugin", lambda: None)
    turn = SimpleNamespace(session_id="chat", turn_id="turn")
    with a.browser_turn(tmp_path, turn):
        runtime.browser_exec(code="secret", task_id="chat", timeout_s=999)
        runtime.browser_exec(code="secret", task_id="chat", timeout_s=2)
        assert calls[0]["timeout_s"] == 45 and calls[1]["timeout_s"] == 5
        assert calls[0]["session"] == calls[1]["session"]
        assert not a.list_activity(tmp_path / "other")
        rows = a.list_activity(tmp_path)
        assert rows[0]["steps"] == 2
        assert "secret" not in json.dumps(rows) and "password" not in json.dumps(rows)
    assert closed == [calls[0]["session"]]


def test_redaction_and_handoff():
    assert a.classify({"success": True, "output": "verification code"}) == "handoff"
    assert a.classify({"error": "timed out"}) == "timeout"
    assert a.safe_rows([["password", "123"], ["Blue", "20"], ["ws://localhost:9222"]]) == [
        ["Blue", "20"]
    ]


def test_timeout_recovery_never_replays(tmp_path, monkeypatch):
    closed = []
    calls = []
    runtime = SimpleNamespace(
        browser_exec=lambda **kw: calls.append(kw) or '{"error":"timed out: private"}',
        _backend_cache_key=lambda task, name: name,
    )
    monkeypatch.setattr(a, "_runtime", lambda: runtime)
    monkeypatch.setattr(a, "_cleanup", closed.append)
    monkeypatch.setattr(a, "_plugin", lambda: None)
    with a.browser_turn(tmp_path, SimpleNamespace(session_id="s", turn_id="t")):
        assert "private" not in runtime.browser_exec("submit", task_id="s")
        assert len(calls) == len(closed) == 1
        assert a.list_activity(tmp_path)[0]["state"] == "timeout"
    assert not a.list_activity(tmp_path)[0]["active"]


def test_read_only_preview(monkeypatch, tmp_path):
    import asyncio

    calls = []

    class Client:
        async def connect(self, endpoint):
            calls.append("connect")

        async def call(self, method, *args):
            calls.append(method)
            return {
                "Target.getTargets": {
                    "targetInfos": [
                        {"type": "page", "url": "https://example.org", "targetId": "private"}
                    ]
                },
                "Target.attachToTarget": {"sessionId": "private"},
                "Page.getFrameTree": {"frameTree": {"frame": {"id": "private"}}},
                "Page.createIsolatedWorld": {"executionContextId": 1},
                "Runtime.evaluate": {
                    "result": {"value": {"boxes": [[0, 0, 1, 1, 0]], "rows": [["Blue"]]}}
                },
            }[method]

        async def close(self):
            calls.append("close")

    lease = a.Lease(tmp_path, "s", "t")
    monkeypatch.setattr(a, "_endpoint", lambda lease: "private")
    monkeypatch.setattr(a, "_module", lambda file: SimpleNamespace(CDP=Client))
    lease.state = "handoff"
    assert asyncio.run(a.observe(lease, False)) is None
    assert not calls
    lease.state = "ready"
    assert asyncio.run(a.observe(lease, False)) == {"boxes": [[0, 0, 1, 1, 0]]}
    assert asyncio.run(a.observe(lease, True)) == {"rows": [["Blue"]]}
    assert calls.count("close") == 2


@pytest.mark.parametrize(
    ("code", "label"),
    [
        ('await page.goto("https://grafana.lan/d/x?token=secret")', "navigate · grafana.lan"),
        ("await page.click('text=Disk I/O panel')", "click · Disk I/O panel"),
        ('await page.select_option("#range", "6h")', "select · #range"),
        ('await page.fill("#password", "hunter2")', "type"),
        ('await page.wait_for_selector("text=dashboard loaded")', "wait · dashboard loaded"),
        ("await page.mouse.wheel(0, 400)", "scroll"),
        ('cpu = await page.inner_text(".cpu")', "read"),
        ("x = 1", "step"),
        (None, "step"),
    ],
)
def test_step_labels_never_show_typed_values_or_url_paths(code, label):
    from astra.browser_activity import step_label

    assert step_label(code) == label
    assert "hunter2" not in step_label(code) and "token" not in step_label(code)
