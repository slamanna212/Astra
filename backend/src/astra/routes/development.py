"""On-demand GitHub snapshots, scoped to a recorded task, item and PR."""

import asyncio
import re

import httpx
from dotenv import dotenv_values
from fastapi import APIRouter, HTTPException, Response

from astra.connected import list_tasks
from astra.deps import Ctx
from astra.development import SHA

router = APIRouter(prefix="/api/development", tags=["development"])


def _ci(head, checks, status):
    runs = checks["check_runs"]
    if status["sha"] != head or any(run["head_sha"] != head for run in runs):
        return "stale"
    if len(runs) != checks["total_count"]:
        return "incomplete"
    states = [run["conclusion"] or "pending" for run in runs]
    if status["total_count"]:
        states.append(status["state"])
    if not states:
        return "no checks"
    if set(states) - {"success", "neutral", "skipped", "pending"}:
        return "failed"
    if "pending" in states:
        return "pending"
    return "success" if "success" in states else "skipped or neutral"


def _headers(home):
    env = dotenv_values(home / ".env", interpolate=False)
    token = env.get("GH_TOKEN") or env.get("GITHUB_TOKEN")
    return {"Authorization": f"Bearer {token}"} if token else {}


def _record(settings, key, original, snapshot):
    from astra.connected import _get, _save, _write

    with _write(settings) as db:
        task = _get(db, key)
        if not task or "incident" in task:
            return
        for row in task["items"]:
            if row == original:
                row["CI"] = snapshot["ci"]
                row["Attention"] = (
                    "Target changed" if snapshot["baseChanged"] else
                    "Stale evidence" if snapshot["stale"] else
                    "CI failed" if snapshot["ci"] == "failed" else ""
                )
                _save(db, task)
                return


@router.get("/{task_id}/refresh")
async def refresh(ctx: Ctx, task_id: str, item: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    tasks = await asyncio.to_thread(list_tasks, ctx.settings)
    task = next((t for t in tasks if t["id"] == task_id), None)
    row = next((r for r in task["items"] if r["ItemId"] == item), None) if task else None
    if not row:
        raise HTTPException(404, "Item not found")
    repo = task["repo"]
    if not re.fullmatch(r"[a-zA-Z0-9-]{1,39}/[a-zA-Z0-9_.-]{1,100}", repo) or repo.split("/")[
        1
    ] in (".", ".."):
        raise HTTPException(422, "Missing or invalid repository")
    link = f"https://github.com/{repo}/pull/"
    number = row.get("PR", "").removeprefix(link).removeprefix("#")
    if not re.fullmatch(r"[1-9][0-9]{0,9}", number):
        raise HTTPException(422, "No matching pull request")
    root = f"https://api.github.com/repos/{repo}"
    headers = await asyncio.to_thread(_headers, ctx.settings.hermes_home)
    try:
        async with (
            asyncio.timeout(12),
            httpx.AsyncClient(headers=headers, timeout=5, follow_redirects=False) as client,
        ):
            pr = (await client.get(f"{root}/pulls/{number}")).raise_for_status().json()
            head = pr["head"]["sha"]
            if not SHA.fullmatch(head) or pr["state"] not in ("open", "closed"):
                raise ValueError
            commit = f"{root}/commits/{head}"
            checks = (
                (await client.get(f"{commit}/check-runs", params={"per_page": 100}))
                .raise_for_status()
                .json()
            )
            status = (await client.get(f"{commit}/status")).raise_for_status().json()
            snapshot = {
                "url": link + number,
                "state": "merged" if pr.get("merged") else pr["state"],
                "head": head,
                "baseChanged": bool(task["base"] and task["base"] != pr["base"]["ref"]),
                "stale": head != row["SHA"] if row.get("SHA") else None,
                "ci": _ci(head, checks, status),
            }
            await asyncio.to_thread(_record, ctx.settings, task_id, row, snapshot)
            return snapshot
    except (TimeoutError, httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "GitHub snapshot unavailable") from None
