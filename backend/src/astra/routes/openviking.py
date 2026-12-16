"""Safe read-only OpenViking inspector routes."""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field

from astra.deps import Ctx
from astra.openviking import OpenVikingUnavailable
from astra.wire import WireModel

router = APIRouter(prefix="/api/openviking", tags=["openviking"])

class SearchRequest(WireModel):
    query: str = Field(min_length=1, max_length=2000)
    mode: Literal["fast", "deep"] = "fast"
    target_uri: str | None = Field(default=None, max_length=2000)
    limit: int = Field(default=20, ge=1, le=100)
    query_expansion: Literal["off", "auto"] = "off"

def _uri(uri: str) -> str:
    if not uri.startswith("viking://") or len(uri) > 2000:
        raise HTTPException(400, "Invalid OpenViking URI")
    return uri

async def _call(ctx: Ctx, method: str, path: str, **kwargs: Any) -> Any:
    try:
        return await ctx.openviking.request(method, path, **kwargs)  # type: ignore[union-attr]
    except OpenVikingUnavailable as exc:
        raise HTTPException(503, str(exc)) from None
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from None


async def _parallel(*calls: Awaitable[Any]) -> list[Any]:
    """Cancel sibling requests on failure; the shared client bounds upstream concurrency."""
    tasks = [asyncio.ensure_future(call) for call in calls]
    try:
        return await asyncio.gather(*tasks)
    except BaseException:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        raise


@router.get("/health")
async def health(ctx: Ctx):
    health_data, system = await _parallel(
        _call(ctx, "GET", "/health", auth=False),
        _call(ctx, "GET", "/api/v1/observer/system"),
    )
    return {"reachable": True, "health": health_data, "system": system}

@router.get("/tree")
async def tree(ctx: Ctx, uri: str = Query("viking://")):
    result = await _call(ctx, "GET", "/api/v1/fs/ls", params={"uri": _uri(uri), "show_all_hidden": True, "recursive": False, "output": "agent", "abs_limit": 256})
    if isinstance(result, list):
        items = result
    elif isinstance(result, dict):
        items = next((result[key] for key in ("items", "entries", "children") if isinstance(result.get(key), list)), [])
    else:
        items = []
    # Releases have used both snake_case and camelCase in the agent-oriented listing.
    # Keep the original fields but give the browser one stable directory discriminator.
    normalized = []
    for item in items:
        if not isinstance(item, dict):
            continue
        node = dict(item)
        if "isDir" not in node:
            node["isDir"] = bool(node.get("is_dir") or node.get("type") in {"dir", "directory"})
        normalized.append(node)
    return {"uri": uri, "items": normalized}

@router.get("/stat")
async def stat(ctx: Ctx, uri: str):
    return await _call(ctx, "GET", "/api/v1/fs/stat", params={"uri": _uri(uri)})

@router.get("/content")
async def content(ctx: Ctx, uri: str, offset: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=5000)):
    uri = _uri(uri)
    abstract, overview, page = await _parallel(
        _call(ctx, "GET", "/api/v1/content/abstract", params={"uri": uri}),
        _call(ctx, "GET", "/api/v1/content/overview", params={"uri": uri}),
        _call(ctx, "GET", "/api/v1/content/read", params={"uri": uri, "offset": offset, "limit": limit}),
    )
    has_more: bool | None = None
    text = page
    if isinstance(page, dict):
        text = next((page[key] for key in ("content", "text", "data") if key in page), page)
        for key in ("has_more", "hasMore"):
            if isinstance(page.get(key), bool):
                has_more = page[key]
                break
        if has_more is None and isinstance(page.get("next_offset"), int):
            has_more = page["next_offset"] > offset
    return {"uri": uri, "abstract": abstract, "overview": overview, "content": text, "offset": offset, "limit": limit, "hasMore": has_more}

@router.post("/search")
async def search(body: SearchRequest, ctx: Ctx):
    if body.mode == "fast":
        payload: dict[str, Any] = {"query": body.query, "limit": body.limit, "peer_scope": "actor"}
        if body.target_uri:
            payload["target_uri"] = _uri(body.target_uri)
        result = await _call(ctx, "POST", "/api/v1/search/find", body=payload)
    else:
        result = await _call(ctx, "POST", "/api/v1/search/search", body={"query": body.query, "mode": "context", "query_expansion": body.query_expansion, "max_tokens": 4000, "peer_scope": "actor"})
    return {"mode": body.mode, "result": result}

@router.get("/status")
async def status(ctx: Ctx):
    paths = {"system": "/api/v1/observer/system", "queue": "/api/v1/observer/queue", "lock": "/api/v1/observer/lock", "vikingdb": "/api/v1/observer/vikingdb", "models": "/api/v1/observer/models", "retrieval": "/api/v1/observer/retrieval", "memories": "/api/v1/stats/memories", "tasks": "/api/v1/tasks"}
    results = await _parallel(*(
        _call(ctx, "GET", path, params={"limit": 20} if key == "tasks" else None)
        for key, path in paths.items()
    ))
    return {"reachable": True, **dict(zip(paths, results, strict=True))}
