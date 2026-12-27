"""Local application context and remote profile registry."""

from __future__ import annotations

import asyncio
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Annotated

from fastapi import Depends, Request

from astra.auth import LoginRateLimiter, RevokedNonces
from astra.chat import ChatManager
from astra.config import Settings, worker_settings
from astra.cron_events import CronEventBroadcaster
from astra.db import StateDB
from astra.openviking import OpenVikingClient
from astra.profile_proxy import ProfileWorker
from astra.terminal import TerminalManager


@dataclass
class AppContext:
    settings: Settings
    db: StateDB
    limiter: LoginRateLimiter = field(default_factory=LoginRateLimiter)
    revoked: RevokedNonces | None = None
    cron_events: CronEventBroadcaster | None = None
    chat: ChatManager | None = None
    openviking: OpenVikingClient | None = None
    terminal: TerminalManager | None = None
    # Set by create_app once the registry exists (every context shares the one registry).
    profile_contexts: ProfileContexts | None = None

    def __post_init__(self) -> None:
        if self.revoked is None:
            self.revoked = RevokedNonces(self.settings.data_dir / "auth.sqlite3")
        if self.cron_events is None:
            self.cron_events = CronEventBroadcaster(
                self.settings.paths.cron_jobs, poll_interval_s=self.settings.cron_poll_interval_s
            )
        if self.chat is None:
            self.chat = ChatManager(self.settings)
        if self.openviking is None:
            self.openviking = OpenVikingClient(self.settings)
        if self.terminal is None:
            self.terminal = TerminalManager(self.settings.workspace_dir)


class ProfileContexts:
    def __init__(self, base: AppContext) -> None:
        self._base = base
        self._contexts: dict[str, ProfileWorker] = {}
        self._lock = threading.Lock()

    @property
    def root(self) -> Path:
        return self._base.settings.hermes_home

    def home(self, name: str) -> Path:
        """Validated home for ``name`` (404 when it is not a profile)."""
        from astra.profiles import profile_home

        return profile_home(self.root, name)

    def get(self, name: str) -> AppContext | ProfileWorker:
        if name == "default":
            return self._base
        with self._lock:
            home = self.home(name)
            cached = self._contexts.get(name)
            if cached is not None:
                if cached.process.poll() is None:
                    return cached
                # A dead worker's pooled client only holds sockets to the exited process; it is
                # dropped with the worker (this runs in a thread, so it cannot be awaited here).
                cached.close()
            base = self._base.settings
            settings = worker_settings(
                home,
                hermes_src=base.hermes_src,
                data_dir=base.data_dir,
                profile_id=name,
                workspace_dir=home / "notes" if name == "work" else base.workspace_dir,
                upload_max_bytes=base.upload_max_bytes,
                cron_poll_interval_s=base.cron_poll_interval_s,
            )
            context = ProfileWorker(settings)
            self._contexts[name] = context
            return context

    async def drop(self, name: str) -> None:
        """Forget a profile's context (its home is about to be deleted)."""
        with self._lock:
            context = self._contexts.pop(name, None)
        if context is not None:
            await context.aclose()
            await asyncio.to_thread(context.close)

    def loaded(self) -> dict[str, ProfileWorker]:
        with self._lock:
            return dict(self._contexts)

    async def close(self) -> None:
        for context in list(self._contexts.values()):
            await context.aclose()
            await asyncio.to_thread(context.close)
        self._contexts.clear()


async def close_context(ctx: AppContext) -> None:
    if ctx.terminal is not None:
        await ctx.terminal.close()
    if ctx.cron_events is not None:
        await ctx.cron_events.stop()
    if ctx.chat is not None:
        await ctx.chat.close()
    if ctx.openviking is not None:
        await ctx.openviking.close()
    ctx.db.close()


def get_ctx(request: Request) -> AppContext:
    name = request.scope.get("astra_profile") or request.path_params.get("profile")
    if not name or name == "default":
        return request.app.state.ctx
    raise RuntimeError("Named profile escaped proxy")


Ctx = Annotated[AppContext, Depends(get_ctx)]
