"""Profile-local, bounded task summaries. Never persist chat or callback payloads."""
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

Operation = Literal["chat", "notification", "compact", "regenerate"]
Status = Literal["queued", "running", "waiting", "completed", "failed", "cancelled"]


class Task(BaseModel):
    turn_id: str
    session_id: str
    operation: Operation
    status: Status
    started_at: float
    ended_at: float | None
    duration_ms: int
    seq: int


class Tasks(BaseModel):
    active: list[Task]
    history: list[Task]


class TurnStore:
    def __init__(self, path: Path):
        self.path = path

    def _open(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path)
        db.execute("CREATE TABLE IF NOT EXISTS turns (id TEXT PRIMARY KEY, ended REAL, summary TEXT)")
        return db

    def save(self, task: Task) -> None:
        with closing(self._open()) as db, db:
            db.execute("INSERT OR IGNORE INTO turns VALUES (?,?,?)",
                       (task.turn_id, task.ended_at, task.model_dump_json()))
            db.execute("DELETE FROM turns WHERE id IN (SELECT id FROM turns ORDER BY ended DESC LIMIT -1 OFFSET 1000)")

    def history(self, limit: int) -> list[Task]:
        if not self.path.exists():
            return []
        with closing(self._open()) as db:
            rows = db.execute("SELECT summary FROM turns ORDER BY ended DESC LIMIT ?", (limit,))
            return [Task.model_validate_json(row[0]) for row in rows]
