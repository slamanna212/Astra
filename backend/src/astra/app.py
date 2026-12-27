"""Application factory."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import anyio.to_thread
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response

from astra import __version__
from astra.completions import CompletionConsumer
from astra.config import Settings, apply_hermes_src
from astra.db import StateDB, StateDBUnavailable
from astra.deps import AppContext, ProfileContexts, close_context
from astra.middleware import (
    ApiGuardMiddleware,
    ProfilePathMiddleware,
    SecurityHeadersMiddleware,
)
from astra.profile_proxy import ProfileProxy
from astra.research import WORK_POLICY, install_research
from astra.routes import auth as auth_routes
from astra.routes import (
    browser_activity,
    capabilities,
    deliverables,
    development,
    incidents,
    performance,
    today,
)
from astra.routes import chat as chat_routes
from astra.routes import connected as connected_routes
from astra.routes import cron as cron_routes
from astra.routes import files as files_routes
from astra.routes import health as health_routes
from astra.routes import insights as insights_routes
from astra.routes import logs as logs_routes
from astra.routes import media as media_routes
from astra.routes import memory as memory_routes
from astra.routes import messages as message_routes
from astra.routes import openviking as openviking_routes
from astra.routes import profiles_api as profiles_routes
from astra.routes import search as search_routes
from astra.routes import sessions as session_routes
from astra.routes import skills as skills_routes
from astra.routes import terminal as terminal_routes

log = logging.getLogger(__name__)


PROFILE_ROUTERS = (
    browser_activity, performance, deliverables,
    chat_routes,
    connected_routes,
    development,
    incidents,
    session_routes,
    message_routes,
    search_routes,
    insights_routes,
    files_routes,
    media_routes,
    logs_routes,
    memory_routes,
    openviking_routes,
    cron_routes,
    skills_routes,
    terminal_routes,
    today,
)


def create_app(settings: Settings, *, worker: bool = False) -> FastAPI:
    from astra.storage import migrate

    migrate(settings)
    apply_hermes_src(settings)
    ctx = AppContext(settings=settings, db=StateDB(settings.paths.state_db))
    contexts = ProfileContexts(ctx)
    ctx.profile_contexts = contexts

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        try:
            await anyio.to_thread.run_sync(ctx.db.introspect)
        except StateDBUnavailable as exc:
            # Not fatal: health reports it and queries retry lazily.
            log.error("state.db unavailable at startup: %s", exc)
        # Hermes detaches every top-level delegation and hands the result back through a
        # process-global completion queue. Without a consumer on this surface those results are
        # lost silently; see astra.completions for the full story.
        if not worker:
            await capabilities.startup(ctx)
        if settings.hermes_src is not None:
            from astra.workspace import CARD_POLICY, install_workspace

            await anyio.to_thread.run_sync(lambda: install_workspace(worker=worker))
            ctx.chat.workspace_policy = CARD_POLICY
            if not worker:
                install_research("default")
            elif settings.hermes_home.name == "work":
                install_research("work")
                ctx.chat.workspace_policy += "\n" + WORK_POLICY
        consumer_task = asyncio.create_task(
            CompletionConsumer(ctx, contexts).run(), name="astra-completions"
        )
        log.info(
            "astra started",
            extra={"version": __version__, "static": settings.static_dir.is_dir()},
        )
        from astra.telemetry import monitor

        try:
            async with monitor(ctx, worker=worker):
                yield
        finally:
            consumer_task.cancel()
            await asyncio.gather(consumer_task, return_exceptions=True)
            await contexts.close()
            await close_context(ctx)
            if not worker:
                await capabilities.shutdown(ctx)

    app = FastAPI(
        title="Astra",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        # The API contract for typed clients (web, and a future native app). Under /api, so it
        # needs a session like every other route; no docs UI is served.
        openapi_url=None if worker else "/api/openapi.json",
    )
    app.state.ctx = ctx
    app.state.contexts = contexts

    @app.exception_handler(StateDBUnavailable)
    async def _state_db_unavailable(_: Request, __: StateDBUnavailable) -> JSONResponse:
        return JSONResponse({"detail": "state.db unavailable"}, status_code=503)

    if not worker:
        app.include_router(capabilities.router)
        app.include_router(health_routes.router)
        app.include_router(auth_routes.router)
        app.include_router(profiles_routes.router)
    else:

        @app.post("/idle")
        async def idle():
            await ctx.chat.commit_idle()

        @app.post("/completion")
        async def completion(payload: dict):
            pump = await ctx.chat.start_completion_turn(**payload)
            await asyncio.shield(pump)

    for module in PROFILE_ROUTERS:
        if (
            worker
            and settings.hermes_home.name == "work"
            and module in (memory_routes, openviking_routes)
        ):
            continue
        app.include_router(module.router)
    if worker:
        return app

    @app.api_route(
        "/api/{rest:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        include_in_schema=False,
    )
    async def _api_not_found(rest: str) -> JSONResponse:
        # Keep unknown /api paths from falling through to the SPA fallback.
        return JSONResponse({"detail": "Not Found"}, status_code=404)

    _mount_spa(app, settings.static_dir)
    app.add_middleware(ProfileProxy, contexts=contexts)
    app.add_middleware(ProfilePathMiddleware)
    app.add_middleware(ApiGuardMiddleware, secret=settings.session_secret, revoked=ctx.revoked)
    # Added last, so outermost: 401/403s from the guard and proxied profile responses get it too.
    app.add_middleware(SecurityHeadersMiddleware)

    return app


def _mount_spa(app: FastAPI, static_dir: Path) -> None:
    """Serve the built frontend with SPA fallback, if it exists. Never under /api."""
    index = static_dir / "index.html"
    if not index.is_file():
        log.info("no frontend build found; serving API only")
        return
    root = static_dir.resolve()

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _spa(full_path: str) -> Response:
        if full_path:
            candidate = (root / full_path).resolve()
            if candidate.is_relative_to(root) and candidate.is_file():
                cache = (
                    "public, max-age=31536000, immutable"
                    if full_path.startswith("assets/")
                    else "no-cache"
                )
                return FileResponse(candidate, headers={"Cache-Control": cache})
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
