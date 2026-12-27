"""Explicit, immutable text snapshots. No workspace crawling or client-supplied bytes."""

import asyncio
import hashlib
import json
import os
import re
import sqlite3
import stat
import time
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Response
from pydantic import ConfigDict, Field

from astra import connected, files
from astra import delivery_review as gh
from astra.db import session_titles
from astra.deps import Ctx
from astra.wire import WireModel

router = APIRouter(prefix="/api/deliverables", tags=["deliverables"])
Link = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,159}$")]
LIMIT = 256 * 1024
REVIEW_TTL = 900  # seconds a loaded diff can be approved or sent back


class Snapshot(WireModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(max_length=1024)
    session: Link | None = None
    task: Link | None = None


@contextmanager
def store(ctx: Ctx):
    # Private profile-specific data, independent of Hermes' state database.
    folder = ctx.settings.profile_data_dir
    path = ctx.settings.work_db
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (
        folder.is_symlink()
        or path.is_symlink()
        or folder.resolve().is_relative_to(ctx.settings.workspace_dir.resolve())
    ):
        raise HTTPException(503, "Unsafe storage directory")
    with closing(sqlite3.connect(path)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute(
            "CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY,path TEXT,session TEXT,task TEXT,version INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP,text TEXT)"
        )
        db.execute("""CREATE TABLE IF NOT EXISTS artifact_events(
            session TEXT, task TEXT, at REAL, revision TEXT UNIQUE)""")
        db.execute("CREATE INDEX IF NOT EXISTS by_session ON artifact_events(session,at)")
        db.execute("CREATE INDEX IF NOT EXISTS by_task ON artifact_events(task,at)")
        db.execute("CREATE TABLE IF NOT EXISTS research_notes(task TEXT PRIMARY KEY,body TEXT)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS report_sources(task TEXT,id TEXT,url TEXT,PRIMARY KEY(task,id))"
        )
        yield db


def _events(db, *, session=None, task=None):
    where = "e.session=?" if session else "e.task=?"
    rows = db.execute(
        f"""SELECT e.session,e.task,e.at,e.revision,s.path,s.version
            FROM artifact_events e LEFT JOIN snapshots s ON s.id=e.revision
            WHERE {where} ORDER BY e.at DESC LIMIT 100""",
        (session or task,),
    ).fetchall()
    return [
        dict(row, kind="artifact.saved" if row["revision"] else "artifact.failed")
        for row in reversed(rows)
    ]


@router.get("/events/session/{session}")
def session_events(ctx: Ctx, session: Link):
    with store(ctx) as db:
        return _events(db, session=session)


def _require_task(ctx, task):
    if not any(
        t["id"] == task or task in t.get("combined", []) for t in connected.list_tasks(ctx.settings)
    ):
        raise HTTPException(404, "Unknown task")


@router.get("/research/{task}")
def research_history(ctx: Ctx, task: Link):
    _require_task(ctx, task)
    with store(ctx) as db:
        notes = db.execute("SELECT body FROM research_notes WHERE task=?", (task,)).fetchone()
        sources = db.execute(
            "SELECT id,url FROM report_sources WHERE task=? ORDER BY id LIMIT 100", (task,)
        )
        return {
            "events": _events(db, task=task),
            "sources": list(map(dict, sources)),
            **(json.loads(notes[0]) if notes else {"constraints": [], "eliminated": []}),
        }


Note = Annotated[str, Field(max_length=300, pattern=r"\S")]


class Elimination(WireModel):
    option: Note
    reason: Note
    source: str = Field(default="", max_length=32)


class ResearchNotes(WireModel):
    constraints: list[Note] = Field(max_length=20)
    eliminated: list[Elimination] = Field(max_length=20)


@router.put("/research/{task}")
def save_research(ctx: Ctx, task: Link, notes: ResearchNotes):
    _require_task(ctx, task)
    body = notes.model_dump_json()
    if re.search(
        r"(?i)password|bearer\s+|gh[pousr]_|github_pat_|sk-[\w-]{16}|(?:secret|token|api[_-]?key)\s*[:=]",
        body,
    ):
        raise HTTPException(400, "Remove sensitive data")
    with store(ctx) as db:
        known = {r[0] for r in db.execute("SELECT id FROM report_sources WHERE task=?", (task,))}
        if any(row.source and row.source not in known for row in notes.eliminated):
            raise HTTPException(400, "Unknown source")
        db.execute("INSERT OR REPLACE INTO research_notes VALUES(?,?)", (task, body))
    return notes


def _sources(db, task, text):
    from astra.research import valid

    count = db.execute("SELECT count(*) FROM report_sources WHERE task=?", (task,)).fetchone()[0]
    for match in re.finditer(r"https?://[^\s<>()\[\]`\"']+", text):
        if count >= 100:
            break
        url = match.group().split("#")[0].rstrip(".,;")
        if valid(url):
            key = "S" + hashlib.sha256(url.encode()).hexdigest()[:12]
            count += db.execute(
                "INSERT OR IGNORE INTO report_sources VALUES(?,?,?)", (task, key, url)
            ).rowcount


@router.post("")
def capture(ctx: Ctx, data: Snapshot):
    # A free-form snapshot label is not a connected-task association.
    active = connected.task_for_session(ctx.settings, data.session) if data.session else None
    task = active["id"] if active else None
    if data.task and any(t["id"] == data.task for t in connected.list_tasks(ctx.settings)):
        if task and task != data.task:
            raise HTTPException(409, "Snapshot conflicts with active task")
        task = data.task
    if task:
        data = data.model_copy(update={"task": task})
    try:
        return _capture(ctx, data, task)
    except HTTPException as error:
        if task and error.status_code == 400:
            with store(ctx) as db:
                db.execute(
                    "INSERT INTO artifact_events VALUES(?,?,?,NULL)",
                    (data.session, task, time.time()),
                )
        raise


def _capture(ctx, data, task):
    try:
        parts = files.split_relative_path(data.path)
        files.check_deny_wall(parts)
        if (
            not parts
            or any(
                re.search(r"(?i)^\.|credential|secret|token|password|github-voyager", p)
                for p in parts
            )
            or Path(parts[-1]).suffix.lower()
            not in {
                ".md",
                ".txt",
                ".csv",
                ".json",
                ".py",
                ".ts",
                ".tsx",
                ".js",
                ".css",
                ".diff",
                ".patch",
                ".yaml",
                ".yml",
                ".rst",
            }
        ):
            raise HTTPException(400, "Choose a non-sensitive text or source file")
        with files.anchored_file_fd(
            ctx.settings.workspace_dir, parts, flags=os.O_RDONLY | os.O_NONBLOCK
        ) as fd:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > LIMIT:
                raise HTTPException(400, "Expected a regular file up to 256 KiB")
            with os.fdopen(fd, "rb", closefd=False) as stream:
                raw = stream.read(LIMIT + 1)
            text = raw.decode()
    except (files.FilesError, OSError, UnicodeError):
        raise HTTPException(400, "Cannot read workspace text file") from None
    if (
        len(raw) > LIMIT
        or "\x00" in text
        or re.search(
            r"(?i)-----BEGIN .*PRIVATE KEY|gh[pousr]_|github_pat_|sk-[A-Za-z0-9_-]{16}|(?:token|password|secret|api[_-]?key|authorization)['\"]?\s*[:=]|bearer\s+",
            text,
        )
    ):
        raise HTTPException(400, "Oversized, binary or sensitive content")
    path = "/".join(parts)
    with store(ctx) as db:
        db.execute("BEGIN IMMEDIATE")
        version = db.execute(
            "SELECT coalesce(max(version),0)+1 FROM snapshots WHERE path=? AND session IS ? AND task IS ?",
            (path, data.session, data.task),
        ).fetchone()[0]
        id = uuid4().hex
        db.execute(
            "INSERT INTO snapshots(id,path,session,task,version,text) VALUES(?,?,?,?,?,?)",
            (id, path, data.session, data.task, version, text),
        )
        if task:
            _sources(db, task, text)
            db.execute(
                "INSERT INTO artifact_events VALUES(?,?,?,?)", (data.session, task, time.time(), id)
            )
        return {
            "id": id,
            "version": version,
            "path": path,
            "session": data.session,
            "task": data.task,
        }


@router.get("")
async def revisions(ctx: Ctx, session: Link | None = None, task: Link | None = None):
    def listing():
        with store(ctx) as db:
            return [
                dict(row)
                for row in db.execute(
                    "SELECT id,path,session,task,version,created,length(CAST(text AS BLOB)) AS size FROM snapshots WHERE (? IS NULL OR session=?) AND (? IS NULL OR task=?) ORDER BY rowid DESC",
                    (session, session, task, task),
                )
            ]

    rows = await asyncio.to_thread(listing)
    titles = await session_titles(ctx.db, (row["session"] for row in rows))
    for row in rows:
        row["session_title"] = titles.get(row["session"]) if row["session"] else None
    return rows


@router.get("/{item}")
def preview(ctx: Ctx, item: str):
    with store(ctx) as db:
        row = db.execute("SELECT * FROM snapshots WHERE id=?", (item,)).fetchone()
        if not row:
            raise HTTPException(404, "Unknown revision")
        return dict(row)


@router.get("/{item}/download")
def download(ctx: Ctx, item: str):
    row = preview(ctx, item)
    return Response(
        row["text"],
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(Path(row["path"]).name),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )


class Decision(WireModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern="^[a-f0-9]{32}$")
    sha: str = Field(pattern="^[a-f0-9]{40}$")
    base_sha: str = Field(pattern="^[a-f0-9]{40}$")


class Changes(Decision):
    comment: str = Field(min_length=1, max_length=4000, pattern=r"\S")


@contextmanager
def reviews(ctx: Ctx):
    if not ctx.settings.session_secret or ctx.settings.hermes_home.name.casefold() == "work":
        raise HTTPException(403, "Review is only available in the default profile")
    with store(ctx) as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, proposal TEXT,sha TEXT,base_sha TEXT,status TEXT,comment TEXT,url TEXT,created INTEGER DEFAULT (unixepoch()))"""
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS review_merges(id TEXT PRIMARY KEY, merged TEXT NOT NULL)"
        )
        yield db


@router.post("/review/diff")
def diff(ctx: Ctx, p: gh.Proposal):
    with reviews(ctx) as db:
        if p.task:
            _require_task(ctx, p.task)
        base, head, files, blockers = gh.compare(p)
        key = uuid4().hex
        proposal = p.model_dump_json()
        db.execute(
            "UPDATE reviews SET status='superseded' WHERE json_extract(proposal,'$.repo')=? AND json_extract(proposal,'$.base')=? AND json_extract(proposal,'$.head')=? AND json_extract(proposal,'$.task') IS ? AND status IN ('pending','ready','blocked')",
            (p.repo, p.base, p.head, p.task),
        )
        db.execute(
            "INSERT INTO reviews(id,proposal,sha,base_sha,status) VALUES(?,?,?,?,?)",
            (key, proposal, head, base, "blocked" if blockers else "ready"),
        )
        created = db.execute("SELECT created FROM reviews WHERE id=?", (key,)).fetchone()[0]
        additions = sum(1 for f in files for line in f["lines"] if line["text"].startswith("+"))
        deletions = sum(1 for f in files for line in f["lines"] if line["text"].startswith("-"))
        return {
            "id": key,
            "sha": head,
            "base_sha": base,
            "files": files,
            "blockers": blockers,
            # The same window claim() enforces: a decision after this is refused.
            "expires_at": created + REVIEW_TTL,
            "additions": additions,
            "deletions": deletions,
            "pr": p.pr,
        }


@router.get("/review/history")
def history(ctx: Ctx, task: Link | None = None):
    with reviews(ctx) as db:
        return [
            dict(row) | {"proposal": gh.Proposal.model_validate_json(row["proposal"])}
            for row in db.execute(
                """SELECT *, json_extract(proposal,'$.task') AS task FROM reviews LEFT JOIN review_merges USING(id)
                WHERE ? IS NULL OR json_extract(proposal,'$.task')=? ORDER BY reviews.rowid DESC LIMIT 50""",
                (task, task),
            )
        ]


def claim(ctx, data, comment):
    with reviews(ctx) as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT *, created>unixepoch()-? AS fresh FROM reviews WHERE id=? AND sha=? AND base_sha=?",
            (REVIEW_TTL, data.id, data.sha, data.base_sha),
        ).fetchone()
        conflict = HTTPException(409, "Review expired or already decided. Reload the diff.")
        if not row:
            raise conflict
        p = gh.Proposal.model_validate_json(row["proposal"])
        operation = "merging" if p.pr else "opening"
        if comment is not None:
            operation = "commenting" if p.pr else "changes requested"
        if (
            row["status"] == operation
            and operation != "changes requested"
            and row["comment"] == comment
        ):
            return p, operation, True
        if not row["fresh"] or not (
            row["status"] == "ready" or (row["status"] == "blocked" and comment)
        ):
            raise conflict
        # A refreshed diff must not bypass an outstanding claim on another review ID.
        prior = db.execute(
            """SELECT status,comment,json_extract(proposal,'$.pr') AS pr FROM reviews
            WHERE id<>? AND sha=? AND json_extract(proposal,'$.repo')=? AND (? IS NOT NULL OR json_extract(proposal,'$.base')=?)""",
            (data.id, data.sha, p.repo, p.pr, p.base),
        )
        for previous in prior:
            if previous["pr"] != p.pr:
                continue
            if previous["status"] in (
                "opening",
                "merging",
                "commenting",
                "opened",
                "merged",
                "unverified",
            ):
                raise conflict
            if (
                p.pr
                and comment
                and previous["status"] == "changes requested"
                and previous["comment"] == comment
            ):
                raise conflict
        db.execute(
            "UPDATE reviews SET status=?,comment=? WHERE id=?", (operation, comment, data.id)
        )
        return p, operation, False


def _decide(ctx, data, comment=None):
    p, operation, retry = claim(ctx, data, comment)
    try:
        return _perform(ctx, data, comment, p, operation, retry)
    except gh.NoWrite:
        with reviews(ctx) as db:
            db.execute("UPDATE reviews SET status='superseded' WHERE id=? AND status=?", (data.id, operation))
        raise


def _perform(ctx, data, comment, p, operation, retry):
    body = None
    if comment is not None:
        if not p.pr:
            return {"comment": comment}
        body = f"**Changes requested** in Astra review of `{data.sha[:7]}`:\n\n{comment}\n\n<!-- astra-review:{data.id} -->"
    if retry:
        result = gh.reconcile(p, data.base_sha, data.sha, data.id, body)
    elif body:
        result = {"url": gh.comment(p, body, data.base_sha, data.sha)}
    elif p.pr:
        url, merged = gh.merge_pr(p, data.base_sha, data.sha)
        result = {"url": url, "merged": merged}
    else:
        result = {"url": gh.create_pr(p, data.base_sha, data.sha, data.id)}
    status = "merged" if result.get("merged") else "opened"
    if comment is not None:
        result["comment"] = comment
        status = "changes requested"
    with reviews(ctx) as db:
        updated = db.execute(
            "UPDATE reviews SET status=?,url=? WHERE id=? AND status=?",
            (status, result["url"], data.id, operation),
        )
        if updated.rowcount and result.get("merged"):
            db.execute("INSERT INTO review_merges VALUES(?,?)", (data.id, result["merged"]))
    return result


@router.post("/review/changes")
def request_changes(ctx: Ctx, data: Changes):
    return _decide(ctx, data, data.comment)


@router.post("/review/approve")
def approve(ctx: Ctx, data: Decision):
    return _decide(ctx, data)
