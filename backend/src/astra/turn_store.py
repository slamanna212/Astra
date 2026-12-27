"""Profile-local, bounded task summaries. Never persist chat or callback payloads."""
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from astra.wire import WireModel

Operation = Literal["chat", "notification", "compact", "regenerate"]
Status = Literal["queued", "running", "waiting", "completed", "failed", "cancelled"]


def _identifier(value: object) -> str | None:
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,159}", value):
        return None
    if "//" in value or value.lower().startswith(("sk-", "ghp_", "bearer", "aiza")):
        return None
    return value


class Identity(WireModel):
    provider: str | None = None
    model: str | None = None
    requested_model: str | None = None
    requested_provider: str | None = None
    quota: dict[str, tuple[int, int]] = {}
    issue: Literal["quota", "rate limit", "billing", "interrupted"] | None = None

    @classmethod
    def reported(cls, agent, result, started: float, initial: 'Identity | None' = None):
        # Hermes can restore the primary agent before returning the fallback result.
        data = result if isinstance(result, dict) else {}
        provider = _identifier(data.get('provider')) or _identifier(getattr(agent, 'provider', None))
        model = (_identifier(data.get('served_model')) or _identifier(data.get('model'))
                 or _identifier(getattr(agent, 'model', None)))
        report = cls(provider=provider, model=model,
                     requested_model=_identifier(data.get('requested_model')) or (initial.model if initial else None),
                     requested_provider=initial.provider if initial else None)
        if data.get('failed') or data.get('interrupted'):
            reason = _identifier(data.get('failure_reason'))
            report.issue = {
                'usage_limit_reached': 'quota', 'quota': 'quota', 'insufficient_quota': 'quota',
                'rate_limit': 'rate limit', 'rate_limit_exceeded': 'rate limit', 'billing': 'billing',
            }.get(reason, 'interrupted' if data.get('interrupted') else None)
        if initial is not None and provider:
            try:
                # Local header snapshot only. A cached agent can retain another turn's limits.
                state = agent.get_rate_limit_state()
                if state.provider == provider and state.captured_at >= started:
                    for key in ('requests_min', 'requests_hour', 'tokens_min', 'tokens_hour'):
                        bucket = getattr(state, key, None)
                        if (
                            bucket
                            and type(bucket.limit) is int
                            and type(bucket.remaining) is int
                            and bucket.limit > 0
                            and 0 <= bucket.remaining <= bucket.limit
                        ):
                            report.quota[key] = (bucket.remaining, bucket.limit)
            except Exception:
                pass  # Optional Hermes telemetry must not fail a turn.
        return report


class StepCounts(WireModel):
    done: int = 0
    failed: int = 0
    running: int = 0
    total: int = 0


class Task(WireModel):
    identity: Identity | None = None
    # Tool steps in this turn and the one running now (None between steps). Older stored rows
    # lack them and validate with the defaults.
    steps: StepCounts = StepCounts()
    step: str | None = None
    # The chat's title, filled in by the route from state.db; never stored.
    title: str | None = None
    task_id: str | None = None
    turn_id: str
    session_id: str
    operation: Operation
    status: Status
    started_at: float
    ended_at: float | None
    duration_ms: int
    seq: int


class Tasks(WireModel):
    active: list[Task]
    history: list[Task]


class TurnStore:
    def __init__(self, path: Path):
        self.path = path

    def _open(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path)
        db.execute("CREATE TABLE IF NOT EXISTS turn_history (id TEXT PRIMARY KEY, ended REAL, summary TEXT)")
        return db

    def save(self, task: Task) -> None:
        with closing(self._open()) as db, db:
            db.execute("INSERT OR IGNORE INTO turn_history VALUES (?,?,?)",
                       (task.turn_id, task.ended_at, task.model_dump_json()))
            db.execute("DELETE FROM turn_history WHERE id IN (SELECT id FROM turn_history ORDER BY ended DESC LIMIT -1 OFFSET 1000)")

    def history(self, limit: int) -> list[Task]:
        if not self.path.exists():
            return []
        with closing(self._open()) as db:
            rows = db.execute("SELECT summary FROM turn_history ORDER BY ended DESC LIMIT ?", (limit,))
            return [Task.model_validate_json(row[0]) for row in rows]
