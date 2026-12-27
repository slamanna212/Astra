from fastapi import APIRouter
from pydantic import BaseModel, Field

from astra import today
from astra.deps import Ctx

router = APIRouter(prefix="/api/today", tags=["today"])


class Seen(BaseModel):
    seen_at: float = Field(strict=True, ge=0, allow_inf_nan=False)


@router.put("/seen")
def acknowledge(ctx: Ctx, body: Seen):
    return {"seen_at": today.seen(ctx.settings, body.seen_at)}


@router.get("")
async def index(ctx: Ctx):
    import asyncio
    from urllib.parse import quote

    payload = await asyncio.to_thread(today.snapshot, ctx)
    if hasattr(ctx, "chat"):
        try:
            active = await asyncio.wait_for(ctx.chat.active_turns(), timeout=1)
            for session, operation, waiting in active:
                if waiting:
                    payload["needs"].insert(0, today.row(
                        "chat", session, "Waiting for your response", operation,
                        "/chats/" + quote(session, safe=""), payload["as_of"],
                    ))
        except Exception:
            payload["errors"].append({"source": "chat", "message": "Source unavailable"})
    return payload


@router.get("/stream")
async def stream(ctx: Ctx):
    import asyncio
    import json

    from fastapi.responses import StreamingResponse

    async def events():
        while True:
            payload = await index(ctx)
            yield "event: message\ndata: " + json.dumps(payload) + "\n\n"
            await asyncio.sleep(5)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
