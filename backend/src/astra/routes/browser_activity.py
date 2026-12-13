"""Profile-local browser visibility; never accept executable commands."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Response

from astra.browser_activity import list_activity, lookup, observe
from astra.deps import Ctx

router = APIRouter(prefix="/api/browser-activity", tags=["browser"])


@router.get("")
async def activity(ctx: Ctx, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return list_activity(ctx.settings.hermes_home)


@router.get("/{identifier}/{mode}")
async def inspect_browser(
    ctx: Ctx, response: Response, identifier: str, mode: Literal["preview", "table"]
):
    lease = lookup(ctx.settings.hermes_home, identifier)
    if not lease:
        raise HTTPException(404, "Browser task not found")
    result = await observe(lease, mode == "table")
    if result is None:
        raise HTTPException(409, "Managed page unavailable or protected")
    response.headers["Cache-Control"] = "no-store"
    return result
