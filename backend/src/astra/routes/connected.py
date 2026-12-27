"""Authenticated, profile-routed connected tasks."""

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import ConfigDict, Field, StringConstraints

from astra.connected import TaskConflict, create_task, list_tasks, update_task
from astra.deps import Ctx
from astra.wire import WireModel

router = APIRouter(prefix="/api/connected", tags=["connected"])
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)]
Project = Annotated[str, StringConstraints(strip_whitespace=True, max_length=256)]
Session = Annotated[str, StringConstraints(min_length=1, max_length=256)]


class Create(WireModel):
    model_config = ConfigDict(extra="forbid")
    session: Session
    title: Title
    project: Project = ""
    objective: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""
    checks: list[Title] = Field(default_factory=list, max_length=60)


Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
Evidence = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class EditItem(WireModel):
    model_config = ConfigDict(extra="forbid")
    ItemId: Session
    Item: Label | None = None
    Status: Literal["open", "in progress", "blocked", "done"] | None = None
    Detail: Text | None = None
    PR: Evidence | None = None
    SHA: Annotated[str, StringConstraints(pattern=r"^(?:[a-fA-F0-9]{40})?$")] | None = None
    Tests: Evidence | None = None
    Diff: Evidence | None = None
    External: Evidence | None = None
    Blockers: Evidence | None = None


class Update(WireModel):
    model_config = ConfigDict(extra="forbid")
    combine: Session | None = None
    notes: Text | None = None
    add_item: Label | None = None
    edit_item: EditItem | None = None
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
    if body.combine and len(changes) != 1:
        raise HTTPException(422, "Combine separately")
    if body.edit_item and (body.add_item or len(changes["edit_item"]) == 1):
        raise HTTPException(422, "Provide one scope change")
    try:
        task = await asyncio.to_thread(update_task, ctx.settings, id, **changes)
    except TaskConflict as exc:
        raise HTTPException(409, str(exc)) from exc
    if not task:
        raise HTTPException(404, "Task not found")
    return task
