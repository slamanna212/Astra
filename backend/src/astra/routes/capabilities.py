"""Default-worker capabilities. No caller-supplied endpoint, credentials or tool arguments."""

from __future__ import annotations

from contextlib import suppress

import anyio
from fastapi import APIRouter, HTTPException

from astra.capability_runtime import Registry, identifier
from astra.chat_config import load_chat_config, profile_name
from astra.deps import AppContext, Ctx
from astra.sessions import get_session
from astra.skills_data import list_skills

router = APIRouter(prefix="/api/capabilities", tags=["capabilities"])


def _registry(ctx: AppContext) -> Registry:
    if profile_name(ctx.settings.hermes_home):
        raise HTTPException(404, "Default worker only")
    return vars(ctx).setdefault("_capabilities", Registry(ctx.settings.hermes_home))


async def startup(ctx: AppContext):
    registry = _registry(ctx)
    config = await anyio.to_thread.run_sync(load_chat_config, ctx.settings.paths.config_yaml)
    if config.get("mcp_servers"):
        try:
            await anyio.to_thread.run_sync(registry.refresh)
        except Exception:
            registry.warning = "MCP discovery failed. Retry when the worker is idle."


async def shutdown(ctx: AppContext):
    with suppress(Exception):
        await anyio.to_thread.run_sync(_registry(ctx).close)


def _section(config, key):
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _inspect(ctx: AppContext, registry: Registry):
    paths = ctx.settings.paths
    config = load_chat_config(paths.config_yaml)
    memory = _section(config, "memory")
    sources = []
    for file, flag in [("USER.md", "user_profile_enabled"), ("MEMORY.md", "memory_enabled")]:
        path = paths.memories_dir / file
        if not paths.memories_dir.is_symlink() and not path.is_symlink() and path.is_file():
            sources.append(file + (" (disabled)" if memory.get(flag) is False else " (present)"))
    if provider := identifier(memory.get("provider")):
        sources.append(provider + " (configured)")
    skills = None
    with suppress(Exception):
        skills = sorted(
            name
            for s in list_skills(paths.skills_dir, paths.config_yaml)
            if s.enabled and (name := identifier(s.name))
        )
    sessions = []
    with ctx.chat._cache_lock:
        for sid, cached in reversed(ctx.chat._agents.items()):
            agent = cached.agent
            compressor = getattr(agent, "context_compressor", None)
            count = getattr(compressor, "compression_count", None)
            threshold = getattr(compressor, "threshold_tokens", None)
            sessions.append(
                {
                    "id": identifier(sid),
                    "model": identifier(getattr(agent, "model", None)),
                    "tools": sorted(
                        n
                        for t in getattr(agent, "tools", [])
                        if isinstance(t, dict)
                        and (n := identifier(_section(t, "function").get("name")))
                    ),
                    "compressions": count if type(count) is int else None,
                    "threshold": threshold if type(threshold) is int else None,
                }
            )
    enabled = _section(config, "compression").get("enabled")
    snapshot = registry.snapshot()
    servers = _section(config, "mcp_servers")
    for server in snapshot.get("servers", []):
        # Only the optional human description; never env, headers, args or URLs (they hold tokens).
        block = servers.get(server.get("name")) if isinstance(servers.get(server.get("name")), dict) else {}
        text = block.get("description")
        server["description"] = text.strip()[:200] if isinstance(text, str) and text.strip() else None
    return {
        **snapshot,
        "context": {
            "profile": "default",
            "workspace": str(ctx.settings.workspace_dir),
            "memory": sources,
            "skills": skills,
            "model": identifier(_section(config, "model").get("default")),
            "compression": enabled if type(enabled) is bool else None,
            "sessions": sessions,
        },
    }


async def _with_usage(ctx: AppContext, result: dict) -> dict:
    """Add each cached chat's title and context use from state.db (read-only)."""
    for entry in result["context"]["sessions"]:
        entry.update(title=None, context_tokens=None, context_length=None)
        if not entry["id"]:
            continue
        try:
            detail = await ctx.db.run_with_schema(lambda conn, schema, sid=entry["id"]: get_session(conn, schema, sid))
        except Exception:
            continue
        if detail is not None:
            entry.update(title=detail.title, context_tokens=detail.context_tokens, context_length=detail.context_length)
    return result


@router.get("")
async def capabilities(ctx: Ctx):
    result = await anyio.to_thread.run_sync(_inspect, ctx, _registry(ctx))
    return await _with_usage(ctx, result)


@router.post("/refresh")
async def refresh(ctx: Ctx):
    registry = _registry(ctx)
    # Serialize against ChatManager turn admission, not just a racy active-turns check.
    # Hermes refreshes cached agent prefixes itself at the next turn boundary.
    if ctx.chat._lock.locked():
        raise HTTPException(409, "Worker busy")
    async with ctx.chat._lock:
        if ctx.chat._turns:
            raise HTTPException(409, "Wait until active turns finish")
        try:
            await anyio.to_thread.run_sync(registry.refresh)
        except Exception:
            raise HTTPException(503, "MCP discovery unavailable") from None
    return await capabilities(ctx)
