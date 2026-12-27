"""Read-only Today projections. Only the acknowledgement cursor is written."""

import json
import sqlite3
import time
from contextlib import closing
from threading import Lock, Thread
from urllib.parse import quote, urlencode

from astra import connected, hermes_bridge


def readonly(path):
    return closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.5))


def seen(settings, stamp=None):
    path = settings.profile_data_dir / "work.sqlite3"
    if stamp is not None:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS today_seen(id INTEGER PRIMARY KEY, at REAL NOT NULL)"
            )
            db.execute(
                "INSERT INTO today_seen VALUES(1,?) ON CONFLICT(id) DO UPDATE SET at=max(at,excluded.at)",
                (min(stamp, time.time()),),
            )
    if not path.exists():
        return 0
    with readonly(path) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='today_seen'").fetchone():
            return 0
        return db.execute("SELECT coalesce(max(at),0) FROM today_seen").fetchone()[0]


def snapshot(ctx):
    data = {
        "as_of": time.time(),
        "seen_at": 0,
        "needs": [],
        "recent": [],
        "day": [],
        "status": [],
        "errors": [],
    }
    for source in (cursor, work, tasks, cron):
        try:
            source(ctx, data)
        except Exception:
            data["errors"].append({"source": source.__name__, "message": "Source unavailable"})
    data["recent"].sort(key=lambda r: -r["at"])
    live(ctx, data)
    return data


def row(kind, key, title, detail, target, at):
    return {
        "id": f"{kind}:{key}",
        "kind": kind,
        "title": str(title),
        "detail": detail,
        "target": target,
        "at": float(at),
    }


def tasks(ctx, data):
    recent = {}
    parents = {}
    for task in connected.list_tasks(ctx.settings):
        status, key = task["status"], task["id"]
        item = row(
            "task",
            key,
            task["title"],
            status,
            "/tasks?task=" + quote(key, safe=""),
            task["updated"],
        )
        if status in ("review", "blocked"):
            data["needs"].append(item)
        elif status in ("done", "failed", "interrupted") and item["at"] > data["seen_at"]:
            recent[key] = item
            parents[key] = task.get("parent_id")
    for key, item in recent.items():
        parent = parents[key]
        if parent in recent and parents[parent] not in recent:
            recent[parent].setdefault("children", []).append(item)
        else:
            data["recent"].append(item)


def work(ctx, data):
    from astra.routes.deliverables import REVIEW_TTL

    path = ctx.settings.work_db
    if not path.exists():
        return
    with readonly(path) as db:
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "snapshots" in tables:
            for key, title, at in db.execute(
                "SELECT id,path,unixepoch(created) FROM snapshots WHERE unixepoch(created)>?",
                (data["seen_at"],),
            ):
                data["recent"].append(
                    row(
                        "deliverable",
                        key,
                        title,
                        "Revision",
                        "/deliverables?" + urlencode({"revision": key}),
                        at,
                    )
                )
        if "reviews" in tables:
            for key, body, status, at in db.execute(
                "SELECT id,proposal,status,created FROM reviews ORDER BY created"
            ):
                p = json.loads(body)
                target = "/deliverables?" + urlencode(
                    dict(
                        tab="review",
                        **{k: p[k] for k in ("repo", "head", "base", "pr", "title") if p.get(k)},
                    )
                )
                item = row("review", key, p.get("title") or p["repo"], status, target, at)
                if status in ("pending", "ready", "blocked"):
                    item["detail"] = (
                        status if at + REVIEW_TTL > data["as_of"] else "Expired — reload diff"
                    )
                    data["needs"].append(item)
                elif status != "superseded" and at > data["seen_at"]:
                    data["recent"].append(item)


def cursor(ctx, data):
    data["seen_at"] = seen(ctx.settings)


def timestamp(value):
    from datetime import datetime

    if isinstance(value, str):
        return datetime.fromisoformat(value).timestamp()
    return float(value)


def cron(ctx, data):
    from astra.cron_data import is_safe_job_id

    path = ctx.settings.paths.cron_jobs
    if not path.exists():
        return
    jobs = json.loads(path.read_text())
    for job in jobs["jobs"] if isinstance(jobs, dict) else jobs:
        key = job["id"]
        if not is_safe_job_id(key) or not job.get("last_run_at"):
            continue
        status = job.get("last_status") or "unknown"
        item = row(
            "cron",
            key,
            job.get("name") or key,
            status,
            "/cron/" + quote(key, safe=""),
            timestamp(job["last_run_at"]),
        )
        if status in ("error", "failed", "delivery_failed"):
            data["needs"].append(item)
        elif item["at"] > data["seen_at"]:
            data["recent"].append(item)


_lock = Lock()


def project(source, result):
    rows = []
    if source == "homelab":
        for i, alert in enumerate(result["firing"]):
            rows.append(
                row(
                    "alert",
                    i,
                    alert["name"],
                    str(alert.get("severity") or "Firing"),
                    "/capabilities",
                    timestamp(alert.get("startsAt") or time.time()),
                )
            )
        return rows
    for label, items in [
        ("Overdue", result["overdue"]),
        ("Due today", result.get("due_today", result.get("today"))),
    ]:
        for task in items:
            at = task.get("due_date") or task.get("due_at") or task.get("due")
            rows.append(
                row(
                    "opentodo",
                    task["id"],
                    task["title"],
                    label,
                    "/tasks",
                    timestamp(at or time.time()),
                )
            )
    return sorted(rows, key=lambda r: r["at"])


def refresh(cache, settings, source, reader):
    rows = []
    error = None
    try:
        rows = project(source, reader(settings, source))
    except ConnectionError:
        error = "Disconnected"
    except Exception:
        error = "Source unavailable"
    with _lock:
        cache[source] = (time.monotonic() + 180, rows, error)


def live(ctx, data):
    # Each worker owns one AppContext per profile; never wait on registry I/O.
    with _lock:
        cache = vars(ctx).setdefault("_today_cache", {})
        for source, section in [("opentodo", "day"), ("homelab", "status")]:
            expires, rows, error = cache.get(source, (0, [], None))
            if expires <= time.monotonic():
                cache[source] = (float("inf"), rows, error)
                Thread(
                    target=refresh,
                    args=(cache, ctx.settings, source, hermes_bridge.today_read),
                    daemon=True,
                ).start()
            data[section].extend(rows)
            if error:
                data["errors"].append({"source": source, "message": error})
