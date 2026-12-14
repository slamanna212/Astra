"""Authenticated, profile-routed connected tasks."""

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints

from astra.connected import create_task, list_tasks, update_task
from astra.deps import Ctx

router = APIRouter(prefix="/api/connected", tags=["connected"])
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)]
Project = Annotated[str, StringConstraints(strip_whitespace=True, max_length=256)]
Session = Annotated[str, StringConstraints(min_length=1, max_length=256)]


class Create(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session: Session
    title: Title
    project: Project = ""


class Update(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session: Session | None = None
    title: Title | None = None
    project: Project | None = None
    status: Literal["open", "running", "blocked", "done", "interrupted", "review"] | None = None


async def _check(ctx, session):
    if not await ctx.db.run(
        lambda db: db.execute("SELECT 1 FROM sessions WHERE id=?", (session,)).fetchone()
    ):
        raise HTTPException(404, "Session not found")


@router.get("")
async def index(ctx: Ctx):
    return {"tasks": await asyncio.to_thread(list_tasks, ctx.settings)}


@router.post("")
async def create(ctx: Ctx, body: Create):
    await _check(ctx, body.session)
    return await asyncio.to_thread(create_task, ctx.settings, **body.model_dump())


@router.patch("/{id}")
async def update(ctx: Ctx, id: str, body: Update):
    if body.session:
        await _check(ctx, body.session)
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(422, "No changes")
    task = await asyncio.to_thread(update_task, ctx.settings, id, **changes)
    if not task:
        raise HTTPException(404, "Task not found")
    return task
