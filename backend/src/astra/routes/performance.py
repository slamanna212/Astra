"""Profile-local aggregate snapshots. Never select chat text or expose identifiers."""

import sqlite3
from collections import Counter
from math import ceil

from fastapi import APIRouter

from astra.db import Schema
from astra.deps import Ctx

router = APIRouter(prefix="/api", tags=["performance"])
Metric = int | float | None


def _usage(conn: sqlite3.Connection, schema: Schema) -> dict[str, Metric]:
    # Session counters already include main-loop usage. Do not add session_model_usage again.
    fields = {
        "models": ("model", "COUNT(DISTINCT NULLIF(model, ''))"),
        "model_calls": ("api_call_count", "SUM(api_call_count)"),
        "tool_calls": ("tool_call_count", "SUM(tool_call_count)"),
        "mean_context_tokens": (
            "last_prompt_tokens",
            "ROUND(AVG(CASE WHEN last_prompt_tokens > 0 THEN last_prompt_tokens END), 1)",
        ),
    }
    for col in (
        "input_tokens",
        "output_tokens",
        "cache_read_tokens",
        "cache_write_tokens",
        "reasoning_tokens",
    ):
        fields[col] = (col, f"SUM({col})")
    if not schema.table("sessions"):
        return dict.fromkeys(fields)
    expressions = [sql if schema.has("sessions", col) else "NULL" for col, sql in fields.values()]
    row = conn.execute("SELECT COUNT(*), " + ", ".join(expressions) + " FROM sessions").fetchone()
    return dict(zip(fields, row[1:], strict=True))


@router.get("/performance")
async def performance(ctx: Ctx) -> dict[str, list[dict[str, Metric]]]:
    """Latest 1,000 terminal turns plus lifetime session counters, as one Grafana row."""
    tasks = await ctx.chat.tasks(1000)
    counts = Counter(t.status for t in tasks.history)
    durations = sorted(t.duration_ms for t in tasks.history if t.status == "completed")
    attempts = counts["completed"] + counts["failed"]

    def percentile(p: int) -> int | None:
        return durations[ceil(len(durations) * p / 100) - 1] if durations else None

    row = await ctx.db.run_with_schema(_usage)
    row.update(
        active=sum(t.status != "waiting" for t in tasks.active),
        waiting=sum(t.status == "waiting" for t in tasks.active),
        completed=counts["completed"],
        failed=counts["failed"],
        cancelled=counts["cancelled"],
        success_pct=round(100 * counts["completed"] / attempts, 2) if attempts else None,
        p50_ms=percentile(50),
        p95_ms=percentile(95),
    )
    return {"snapshot": [row]}
