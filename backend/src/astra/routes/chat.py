"""Authenticated direct-Hermes chat routes. No call is made to port 8642."""

from __future__ import annotations

import asyncio
import contextlib
import json
import sqlite3

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from astra.chat import (
    ChatError,
    ChatEvent,
    NoActiveTurn,
    SessionBusy,
)
from astra.chat_config import config_model_aliases, load_chat_config
from astra.db import session_titles
from astra.deps import Ctx
from astra.models import (
    ChatActive,
    ChatActiveTurn,
    ChatAnswerRequest,
    ChatApprovalRequest,
    ChatCompactRequest,
    ChatModelOption,
    ChatOptions,
    ChatRegenerateRequest,
    ChatSendRequest,
    ChatState,
    ChatSteerRequest,
    ChatTurnStarted,
)
from astra.routes.sessions import _with_session_db
from astra.turn_store import Tasks

router = APIRouter(prefix="/api", tags=["chat"])

_SSE_COALESCE = 256


def _sse_frame(event: ChatEvent) -> str:
    data = dict(event.data, turn_id=event.turn_id, seq=event.seq, turn_status=event.status)
    return f"id: {event.seq}\nevent: {event.name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _require_session(ctx, session_id: str) -> None:
    """404 unless ``session_id`` is a canonical session (checked before any expensive work)."""
    if len(session_id) > 256:
        raise HTTPException(status_code=404, detail="Session not found")
    exists = await ctx.db.run(
        lambda conn: (
            conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone()
            is not None
        )
    )
    if not exists:
        raise HTTPException(status_code=404, detail="Session not found")


@router.get("/tasks")
async def tasks(ctx: Ctx, limit: int = Query(100, ge=1, le=1000)) -> Tasks:
    result = await ctx.chat.tasks(limit)
    names = await session_titles(
        ctx.db, (task.session_id for task in [*result.active, *result.history])
    )
    for task in [*result.active, *result.history]:
        task.title = names.get(task.session_id)
    return result


@router.get("/chat/active", response_model=ChatActive)
async def active(ctx: Ctx) -> ChatActive:
    """In-memory snapshot of running turns for the chat list's live indicators."""
    return ChatActive(
        turns=[
            ChatActiveTurn(session_id=session_id, operation=operation, waiting=waiting)
            for session_id, operation, waiting in await ctx.chat.active_turns()
        ]
    )


@router.get("/chat/{session_id}/state", response_model=ChatState)
async def state(session_id: str, ctx: Ctx) -> ChatState:
    await _require_session(ctx, session_id)
    return ChatState(
        running=await ctx.chat.is_running(session_id),
        recovery_available=ctx.chat.recovery_available(session_id),
    )


@router.get("/chat/{session_id}/options", response_model=ChatOptions)
async def options(session_id: str, ctx: Ctx) -> ChatOptions:
    config = await asyncio.to_thread(load_chat_config, ctx.settings.paths.config_yaml)
    model_config = config.get("model") if isinstance(config.get("model"), dict) else {}
    default_model = (
        model_config.get("default") if isinstance(model_config.get("default"), str) else None
    )
    default_provider = (
        model_config.get("provider") if isinstance(model_config.get("provider"), str) else None
    )

    def recent_values(conn):
        row = conn.execute(
            "SELECT model, billing_provider FROM sessions WHERE id = ?", (session_id,)
        ).fetchone()
        if row is None:
            return None
        # `sessions.model` only keeps the first accounted route; the latest main-loop route
        # (task = '') lives in session_model_usage, which older state.db files may lack.
        last_route = None
        with contextlib.suppress(sqlite3.OperationalError):
            last_route = conn.execute(
                "SELECT model, billing_provider FROM session_model_usage"
                " WHERE session_id = ? AND task = '' AND model != ''"
                " ORDER BY last_seen DESC LIMIT 1",
                (session_id,),
            ).fetchone()
        session_route = tuple(last_route or row)
        model_rows = conn.execute(
            "SELECT DISTINCT model, billing_provider FROM sessions"
            " WHERE model IS NOT NULL AND model != ''"
            " ORDER BY last_activity_at DESC LIMIT 30"
        ).fetchall()
        providers = [
            r[0]
            for r in conn.execute(
                "SELECT DISTINCT billing_provider FROM sessions WHERE billing_provider IS NOT NULL AND billing_provider != '' ORDER BY last_activity_at DESC LIMIT 20"
            )
        ]
        return model_rows, providers, session_route

    values = await ctx.db.run(recent_values)
    if values is None:
        raise HTTPException(status_code=404, detail="Session not found")
    model_rows, providers, (session_model, session_provider) = values
    session_model = session_model or None
    session_provider = session_provider or None

    # Entries are (model, provider) pairs: one model id can run on several providers (DeepSeek's
    # own API and OpenRouter, say), and each route needs its own row so picking one sends that
    # provider. `model` and `billing_provider` pair up per session, recovering the provider a
    # model actually ran on rather than guessing it from the name.
    entries: list[tuple[str, str | None]] = []

    def add(name: str, provider: str | None, *, first: bool = False) -> None:
        entry = (name, provider or None)
        if entry in entries:
            return
        if entry[1] is None and any(n == name for n, _ in entries):
            return
        # A provider-less row for this name is superseded by one that knows its route.
        if entry[1] is not None and (name, None) in entries:
            entries.remove((name, None))
        if first:
            entries.insert(0, entry)
        else:
            entries.append(entry)

    for model_name, billing_provider in model_rows:
        add(model_name, billing_provider)

    for alias_name, (alias_provider, alias_model) in config_model_aliases(config).items():
        add(alias_name, alias_provider)
        # Usage rows record the resolved model id; show the alias the user picked.
        if session_model == alias_model and (session_provider or None) == alias_provider:
            session_model = alias_name

    fallbacks = config.get("fallback_providers")
    if isinstance(fallbacks, list):
        for fallback in fallbacks:
            if not isinstance(fallback, dict):
                continue
            fallback_model = fallback.get("model")
            fallback_provider = fallback.get("provider")
            if not isinstance(fallback_provider, str) or not fallback_provider:
                fallback_provider = None
            if isinstance(fallback_model, str) and fallback_model:
                add(fallback_model, fallback_provider)
            if fallback_provider:
                providers.append(fallback_provider)

    if default_model:
        add(default_model, default_provider, first=True)
    if session_model:
        add(session_model, session_provider)
    if default_provider and default_provider not in providers:
        providers.insert(0, default_provider)
    # Every provider a model actually resolved to must have a group to render into.
    providers.extend(p for _, p in entries if p)
    providers = list(dict.fromkeys(providers))
    return ChatOptions(
        default_model=default_model,
        default_provider=default_provider,
        session_model=session_model,
        session_provider=session_provider,
        models=[ChatModelOption(name=name, provider=provider) for name, provider in entries],
        providers=providers,
    )


@router.post("/chat/{session_id}/send", response_model=ChatTurnStarted, status_code=202)
async def send(session_id: str, body: ChatSendRequest, ctx: Ctx) -> ChatTurnStarted:
    await _require_session(ctx, session_id)
    try:
        await ctx.chat.start(
            session_id,
            body.message,
            resume_token=body.resume_token,
            reconciled=body.reconciled,
            model=body.model,
            provider=body.provider,
            reasoning_effort=body.reasoning_effort,
        )
    except SessionBusy as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ChatError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return ChatTurnStarted()


@router.post("/chat/{session_id}/regenerate", response_model=ChatTurnStarted, status_code=202)
async def regenerate(session_id: str, body: ChatRegenerateRequest, ctx: Ctx) -> ChatTurnStarted:
    """Rewind to the user turn that led to a selected message and run it again."""
    if len(session_id) > 256:
        raise HTTPException(status_code=404, detail="Session not found")

    def _rewind(db):
        from agent.context_compressor import (
            retryable_user_text,
            split_user_originated_turn,
            user_originated_turn_view,
        )

        active_ids = db.get_active_message_ids(session_id)
        messages = db.get_messages_as_conversation(session_id, include_row_ids=True)
        selected_index = next(
            (
                index
                for index, message in enumerate(messages)
                if int(message.get("_row_id", -1)) == body.message_id
            ),
            None,
        )
        if selected_index is None:
            raise ValueError("Message not found in the active conversation")
        target = messages[selected_index]
        if user_originated_turn_view(target) is not None:
            user = target
        else:
            user = next(
                (
                    message
                    for message in reversed(messages[: selected_index + 1])
                    if user_originated_turn_view(message) is not None
                ),
                None,
            )
        if user is None:
            raise ValueError("This message does not have a text user prompt to retry")
        handoff, live_view = split_user_originated_turn(user)
        if live_view is None:
            raise ValueError("This message does not have a user prompt to retry")
        prompt = retryable_user_text(live_view.get("content"))
        db.rewind_to_message(
            session_id,
            int(user["_row_id"]),
            preserve_compaction_handoff=handoff is not None,
            expected_active_ids=active_ids,
            expected_target_content=live_view.get("content"),
        )
        return prompt

    try:
        await ctx.chat.start_after_prepare(
            session_id,
            lambda: _with_session_db(ctx, _rewind),
            model=body.model,
            provider=body.provider,
            reasoning_effort=body.reasoning_effort,
        )
    except SessionBusy as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ChatError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    return ChatTurnStarted()


@router.post("/chat/{session_id}/compact", response_model=ChatTurnStarted, status_code=202)
async def compact(session_id: str, body: ChatCompactRequest, ctx: Ctx) -> ChatTurnStarted:
    await _require_session(ctx, session_id)
    try:
        await ctx.chat.start_compaction(
            session_id,
            body.focus_topic,
            model=body.model,
            provider=body.provider,
        )
    except SessionBusy as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ChatError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return ChatTurnStarted()


@router.get("/chat/{session_id}/stream")
async def stream(session_id: str, request: Request, ctx: Ctx) -> StreamingResponse:
    await _require_session(ctx, session_id)

    async def event_source():
        # A newly-created EventSource cannot set Last-Event-ID. The explicit cursor lets the
        # frontend retain the same replay position across its extended reconnect ladder and
        # after restoring a locally cached partial response from a page reload.
        raw_last_id = request.headers.get("last-event-id") or request.query_params.get(
            "after_seq", "0"
        )
        try:
            after_seq = max(0, int(raw_last_id))
        except ValueError:
            after_seq = 0
        subscriber, running = await ctx.chat.subscribe(session_id, after_seq=after_seq)
        try:
            yield ": connected\n\n"
            state_data = {
                "running": running,
                "recovery_available": ctx.chat.recovery_available(session_id),
            }
            if not running and (checkpoint := await ctx.chat.interrupted(session_id)):
                state_data["interrupted"] = checkpoint
            yield f"event: state\ndata: {json.dumps(state_data)}\n\n"
            while True:
                if await request.is_disconnected():
                    return
                try:
                    event = await asyncio.wait_for(subscriber.get(), timeout=15)
                except TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                # Whatever else is already queued goes out in the same write: one chunk per
                # burst instead of one per token.
                frames = [_sse_frame(event)]
                while len(frames) < _SSE_COALESCE and not subscriber.empty():
                    frames.append(_sse_frame(subscriber.get_nowait()))
                yield "".join(frames)
        finally:
            await ctx.chat.unsubscribe(session_id, subscriber)

    return StreamingResponse(
        event_source(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@router.post("/chat/{session_id}/stop", status_code=204)
async def stop(session_id: str, ctx: Ctx, turn_id: str | None = None) -> None:
    if not await ctx.chat.stop(session_id, turn_id):
        raise HTTPException(status_code=409, detail="no turn is running for this session")


@router.post("/chat/{session_id}/steer", status_code=204)
async def steer(session_id: str, body: ChatSteerRequest, ctx: Ctx) -> None:
    try:
        accepted = await ctx.chat.steer(session_id, body.text)
    except NoActiveTurn as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ChatError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    if not accepted:
        raise HTTPException(status_code=422, detail="steer was not accepted")


@router.post("/chat/{session_id}/answer", status_code=204)
async def answer(session_id: str, body: ChatAnswerRequest, ctx: Ctx) -> None:
    try:
        accepted = await ctx.chat.answer(session_id, body.question_id, body.answer)
    except NoActiveTurn as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    if not accepted:
        raise HTTPException(status_code=409, detail="clarify question is no longer pending")


@router.post("/chat/{session_id}/approve", status_code=204)
async def approve(session_id: str, body: ChatApprovalRequest, ctx: Ctx) -> None:
    try:
        accepted = await ctx.chat.approve(session_id, body.request_id, body.choice, body.reason)
    except NoActiveTurn as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    if not accepted:
        raise HTTPException(status_code=409, detail="approval request is no longer pending")
