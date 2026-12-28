"""Errors, events and per-turn state of the chat engine (``astra.chat``)."""

from __future__ import annotations

import asyncio
import contextlib
import queue
import threading
import time
from collections import deque
from concurrent.futures import Future
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from astra.connected import Tracking
from astra.turn_store import Identity, Operation, Status, StepCounts, Task


class ChatError(RuntimeError):
    pass


class SessionBusy(ChatError):
    pass


class NoActiveTurn(ChatError):
    pass


@dataclass(slots=True)
class ChatEvent:
    name: str
    data: dict[str, Any]
    seq: int = 0
    turn_id: str = ""
    status: Status = "running"


@dataclass(slots=True)
class PendingQuestion:
    id: int
    question: str
    choices: list[Any] | None
    response: str | None = None
    answered: threading.Event = field(default_factory=threading.Event)


@dataclass(slots=True)
class Turn:
    session_id: str
    message: str
    model: str | None
    provider: str | None
    reasoning_effort: str | None = None
    events: queue.SimpleQueue[ChatEvent] = field(default_factory=queue.SimpleQueue)
    recent: list[ChatEvent] = field(default_factory=list)
    cancel: threading.Event = field(default_factory=threading.Event)
    done: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)
    evidence_lock: threading.Lock = field(default_factory=threading.Lock)
    agent: Any = None
    scope: Any = None
    # The session store this turn was built against, owned by Astra (see _build_agent).
    # Hermes' AIAgent does not expose the store it is handed, so this is the only
    # reference callers may rely on.
    session_db: Any = None
    question: PendingQuestion | None = None
    next_question_id: int = 1
    pump: asyncio.Task[None] | None = None
    accepting_steers: bool = True
    started_at: float = field(default_factory=time.monotonic)
    start_output_tokens: int = 0
    recent_delta_times: deque[float] = field(default_factory=lambda: deque(maxlen=64))
    tracking: Tracking | None = None
    checkpoint: dict | None = None
    lease: Any = None
    operation: Operation = "chat"
    turn_id: str = field(default_factory=lambda: uuid4().hex)
    future: Future | None = None
    terminal: ChatEvent | None = None
    status: Status = "queued"
    created: float = field(default_factory=time.time)
    elapsed: float | None = None
    seq: int = 0

    identity: Identity | None = None
    steps: StepCounts = field(default_factory=StepCounts)
    running_tools: list[str] = field(default_factory=list)
    # Set by the pump: Hermes threads wake it through the loop instead of the pump parking a
    # worker thread on a blocking queue read for the whole turn.
    loop: asyncio.AbstractEventLoop | None = None
    wakeup: asyncio.Event | None = None
    # Stopped by ChatManager.close(), not by the user: its checkpoint survives for resume.
    stopped_for_shutdown: bool = False
    # Set for a turn started by a background completion rather than the composer: the persisted
    # user row is a notice card (``display_kind``), not a message the user typed.
    user_display_kind: str | None = None
    user_display_metadata: dict[str, Any] | None = None

    def notify(self) -> None:
        loop, wakeup = self.loop, self.wakeup
        if loop is None or wakeup is None:
            return
        with contextlib.suppress(RuntimeError):  # loop closed during shutdown
            loop.call_soon_threadsafe(wakeup.set)

    def count_tool(self, event: str, name: str | None, is_error: bool) -> None:
        """Keep the Task center's step counts: started and completed pair by name, oldest first."""
        label = name or "tool"
        if event == "tool.started":
            self.steps.total += 1
            self.steps.running += 1
            self.running_tools.append(label)
        elif event == "tool.completed":
            if label in self.running_tools:
                self.running_tools.remove(label)
                self.steps.running -= 1
            else:
                self.steps.total += 1  # completed without a started event
            if is_error:
                self.steps.failed += 1
            else:
                self.steps.done += 1

    def snapshot(self) -> Task:
        elapsed = self.elapsed if self.elapsed is not None else time.monotonic() - self.started_at
        return Task(
            identity=self.identity,
            turn_id=self.turn_id,
            session_id=self.session_id,
            operation=self.operation,
            status=self.status,
            started_at=self.created,
            seq=self.seq,
            ended_at=None if self.elapsed is None else self.created + elapsed,
            duration_ms=int(elapsed * 1000),
            steps=self.steps.model_copy(),
            step=self.running_tools[-1] if self.running_tools and self.elapsed is None else None,
        )


@dataclass(slots=True)
class CachedAgent:
    session_id: str
    signature: str
    agent: Any
    session_db: Any
