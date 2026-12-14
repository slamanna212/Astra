"""Profile-local write-ahead checkpoints. Never deserialize work into executable calls."""

import fcntl
import hashlib
import json
import sqlite3
from contextlib import closing
from pathlib import Path


class Checkpoints:
    def __init__(self, path: Path):
        self.path = path

    def _open(self):
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        db = sqlite3.connect(self.path)
        db.execute(
            "CREATE TABLE IF NOT EXISTS work (session TEXT PRIMARY KEY, token TEXT, goal TEXT)"
        )
        db.execute("CREATE TABLE IF NOT EXISTS evidence (session TEXT, payload TEXT)")
        return db

    def _lease(self, session):
        # Never unlink the inode: overlapping workers must contend on the same lock.
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        key = hashlib.sha256(session.encode()).hexdigest()
        handle = self.path.with_suffix(f".{key}.lock").open("a")
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            handle.close()
            return None
        return handle

    def begin(self, session, token, goal, previous=None):
        lease = self._lease(session)
        if lease:
            try:
                if self._claim(session, token, goal, previous):
                    return lease
            except BaseException:
                lease.close()
                raise
            lease.close()
        return None

    def _claim(self, session, token, goal, previous):
        with closing(self._open()) as db, db:
            if previous:
                claimed = db.execute(
                    "UPDATE work SET token=? WHERE session=? AND token=?",
                    (token, session, previous),
                ).rowcount
                if claimed:
                    review = json.dumps({"event": "review", "summary": goal})
                    db.execute("INSERT INTO evidence VALUES (?,?)", (session, review))
                return claimed
            return db.execute(
                "INSERT OR IGNORE INTO work VALUES (?,?,?)", (session, token, goal)
            ).rowcount

    def finish(self, session, token):
        with closing(self._open()) as db, db:
            if db.execute(
                "DELETE FROM work WHERE session=? AND token=?", (session, token)
            ).rowcount:
                db.execute("DELETE FROM evidence WHERE session=?", (session,))

    def append(self, session, token, event):
        with closing(self._open()) as db, db:
            db.execute(
                "INSERT INTO evidence SELECT session, ? FROM work WHERE session=? AND token=?",
                (json.dumps(event), session, token),
            )

    def interrupted(self, session):
        if self.path.exists() and (lease := self._lease(session)):
            with lease:
                return self.read(session)
        return None

    def read(self, session):
        if not self.path.exists():
            return None
        with closing(self._open()) as db:
            db.execute("BEGIN")
            row = db.execute("SELECT token, goal FROM work WHERE session=?", (session,)).fetchone()
            if not row:
                return None
            events = [
                json.loads(data)
                for (data,) in db.execute(
                    "SELECT payload FROM evidence WHERE session=? ORDER BY rowid", (session,)
                )
            ]
        pending = []
        for event in events:
            name = event.get("name") or "tool"
            kind = event["event"]
            child = event.get("subagent_id") or event.get("child_session_id") or "child"
            if kind in ("approval", "clarify"):
                pending.append(kind)
            elif kind.endswith("_resolved") and kind[:-9] in pending:
                pending.remove(kind[:-9])
            elif kind == "subagent.start":
                pending.append(child)
            elif kind == "subagent.complete" and child in pending:
                pending.remove(child)
            elif event["event"] == "tool.started":
                pending.append(name)
            elif (
                event["event"] == "tool.completed" and name in pending and not event.get("is_error")
            ):
                pending.remove(name)
        return {"token": row[0], "goal": row[1], "events": events, "uncertain": pending}
