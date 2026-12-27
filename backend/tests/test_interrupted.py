import asyncio
import os
import signal
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from astra.chat import ChatManager


def manager(root):
    return ChatManager(SimpleNamespace(hermes_home=root / "hermes", work_db=root / "work.sqlite3"))


async def crash(root):
    import astra.chat as chat

    chat.redact_sensitive_text = lambda text: text.replace("PRIVATE", "[hidden]")
    chat_manager = manager(root)

    class Agent:
        tool_progress_callback = None

        def run_conversation(self, **kwargs):
            emit = self.tool_progress_callback
            emit("tool.started", "inspect", None, {"secret": "PRIVATE"})
            emit("tool.completed", "inspect", result="baseline PRIVATE")
            emit(
                "subagent.complete",
                None,
                None,
                None,
                child_session_id="child",
                summary="audit passed",
            )
            emit("tool.started", "send", "invoice 42", {})
            with (root / "effects").open("a") as f:
                f.write("sent")
            os.kill(os.getpid(), signal.SIGKILL)

    def build(turn):
        turn.session_db = SimpleNamespace(get_messages_as_conversation=lambda sid: [])
        agent = Agent()
        chat_manager._wire_agent_callbacks(agent, turn)
        return agent

    chat_manager._register_approvals = lambda turn: None
    chat_manager._build_agent = build
    await chat_manager.start("s", "check and send", model=None, provider=None)
    await chat_manager._turns["s"].pump


@pytest.mark.anyio
async def test_shutdown_preserves_waiting_work(tmp_path, monkeypatch):
    import threading

    chat = manager(tmp_path)
    ready = threading.Event()
    monkeypatch.setattr("astra.chat.redact_sensitive_text", lambda text: text)

    def run(turn):
        chat._emit(turn, "subagent", {"event": "subagent.start", "subagent_id": "child"})
        chat._emit(turn, "approval", {"description": "publish?", "request_id": "old"})
        ready.set()
        turn.cancel.wait(3)
        chat._emit(turn, "cancel", {})
        turn.done.set()

    monkeypatch.setattr(chat, "_run_turn", run)
    await chat.start("s", "work", model=None, provider=None)
    assert await asyncio.to_thread(ready.wait, 1)
    assert await chat.interrupted("s") is None
    await chat.close()
    fresh = manager(tmp_path)
    record = await fresh.interrupted("s")
    assert record and record["uncertain"] == ["child", "approval"]
    assert "publish?" in str(record) and "old" not in str(record)
    await fresh.close()


@pytest.mark.anyio
async def test_stream_offers_checkpoint_without_replay(replaced):
    import json

    from astra.routes.chat import stream

    async def exists(fn):
        return True

    ctx = SimpleNamespace(chat=replaced, db=SimpleNamespace(run=exists))
    response = await stream("s", SimpleNamespace(headers={}, query_params={}), ctx)
    it = response.body_iterator
    await anext(it)
    data = json.loads((await anext(it)).split("data: ")[1])
    await it.aclose()
    assert data["interrupted"] == await replaced.interrupted("s")
    await replaced.close()


@pytest.mark.anyio
async def test_second_interruption_keeps_review_and_rotates_token(replaced, monkeypatch):
    original = await replaced.interrupted("s")
    monkeypatch.setattr("astra.chat.redact_sensitive_text", lambda text: text)

    def fail(turn):
        replaced._emit(turn, "error", {"message": "provider failed"})
        turn.done.set()

    monkeypatch.setattr(replaced, "_run_turn", fail)
    await replaced.start(
        "s", "sent once", model=None, provider=None, resume_token=original["token"], reconciled=True
    )
    await replaced._turns["s"].pump
    current = await replaced.interrupted("s")
    assert current["token"] != original["token"]
    assert current["events"][:-1] == original["events"]
    assert current["events"][-1] == {"event": "review", "summary": "sent once"}
    await replaced.close()


@pytest.mark.anyio
async def test_overlap_cannot_take_live_work(tmp_path):
    import threading

    from astra.chat import SessionBusy

    owner, other = manager(tmp_path), manager(tmp_path)
    gate = threading.Event()
    owner._run_turn = lambda turn: (gate.wait(4), turn.done.set())
    try:
        await owner.start("s", "work", model=None, provider=None)
        token = owner._turns["s"].turn_id
        assert await other.interrupted("s") is None
        with pytest.raises(SessionBusy):
            await other.start(
                "s", "review", model=None, provider=None, resume_token=token, reconciled=True
            )
    finally:
        gate.set()
        await owner.close()
        await other.close()


if __name__ == "__main__":
    asyncio.run(crash(Path(sys.argv[1])))


@pytest.fixture
def replaced(tmp_path):
    result = subprocess.run(
        [sys.executable, __file__, str(tmp_path)],
        timeout=10,
        env=dict(os.environ, HOME=str(tmp_path), HERMES_HOME=str(tmp_path)),
    )
    assert result.returncode == -signal.SIGKILL
    return manager(tmp_path)


@pytest.mark.anyio
async def test_replacement_preserves_evidence(replaced, tmp_path):
    record = await replaced.interrupted("s")
    assert record["goal"] == "check and send"
    assert "PRIVATE" not in str(record)
    assert [
        (e["event"], e.get("result") or e.get("summary") or e.get("preview"))
        for e in record["events"]
    ] == [
        ("tool.started", None),
        ("tool.completed", "baseline [hidden]"),
        ("subagent.complete", "audit passed"),
        ("tool.started", "invoice 42"),
    ]
    assert record["events"][2]["child_session_id"] == "child"
    assert record["uncertain"] == ["send"]
    assert not await replaced.is_running("s")
    assert (tmp_path / "effects").read_text() == "sent"
    await replaced.close()


@pytest.mark.anyio
async def test_explicit_reconciliation(replaced, tmp_path, monkeypatch):
    from fastapi import HTTPException

    from astra.chat import SessionBusy
    from astra.models import ChatSendRequest
    from astra.routes.chat import send

    async def exists(fn):
        return True

    calls = []

    def build(turn):
        turn.session_db = SimpleNamespace(get_messages_as_conversation=lambda sid: ["history"])
        return SimpleNamespace(run_conversation=lambda **kwargs: calls.append(kwargs) or {})

    monkeypatch.setattr(replaced, "_build_agent", build)
    monkeypatch.setattr(replaced, "_register_approvals", lambda turn: None)
    ctx = SimpleNamespace(chat=replaced, db=SimpleNamespace(run=exists))
    checkpoint = await replaced.interrupted("s")
    token = checkpoint["token"]

    async def submit(**options):
        await send(
            "s", ChatSendRequest(message="receipt confirms sent; finish report", **options), ctx
        )

    with pytest.raises(SessionBusy):
        await replaced.start_completion_turn("s", "wake")
    with pytest.raises(SessionBusy):
        await replaced.start_after_prepare(
            "s", lambda: pytest.fail("rewound"), model=None, provider=None
        )
    for options in [{}, {"resume_token": token}, {"resume_token": "bad", "reconciled": True}]:
        with pytest.raises(HTTPException) as exc:
            await submit(**options)
        assert exc.value.status_code == 409
    assert not calls
    await submit(resume_token=token, reconciled=True)
    await replaced._turns["s"].pump
    assert len(calls) == 1
    assert calls[0]["conversation_history"] == ["history"]
    prompt = calls[0]["user_message"]
    for phrase in [
        "check and send",
        "audit passed",
        "invoice 42",
        "baseline",
        "receipt confirms sent",
        "Do not repeat",
    ]:
        assert phrase in prompt
    assert await replaced.interrupted("s") is None
    with pytest.raises(HTTPException):
        await submit(resume_token=token, reconciled=True)
    assert (tmp_path / "effects").read_text() == "sent"
    await replaced.close()
