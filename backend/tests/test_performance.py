import json
import sqlite3
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from astra.db import StateDB
from astra.routes.performance import router
from astra.turn_store import Task, Tasks


def snapshot(tmp_path, sql, history):
    path = tmp_path / "state.db"
    with closing(sqlite3.connect(path)) as conn:
        conn.executescript(sql)
    app = FastAPI()
    app.include_router(router)
    tasks = AsyncMock(return_value=Tasks(active=[], history=history))
    with closing(StateDB(path)) as db, TestClient(app) as client:
        app.state.ctx = SimpleNamespace(db=db, chat=SimpleNamespace(tasks=tasks))
        response = client.get("/api/performance")
        assert response.status_code == 200
        assert "SECRET" not in response.text
        return response.json()["snapshot"][0]


def test_observed_metrics(tmp_path):
    history = [
        Task(
            turn_id=str(i),
            session_id="SECRET",
            operation="chat",
            status=status,
            started_at=0,
            ended_at=ms / 1000,
            duration_ms=ms,
            seq=1,
        )
        for i, (status, ms) in enumerate(
            [("completed", 100), ("completed", 500), ("failed", 700), ("cancelled", 800)]
        )
    ]
    row = snapshot(
        tmp_path,
        """
        CREATE TABLE sessions(model, api_call_count, tool_call_count, last_prompt_tokens, system_prompt);
        INSERT INTO sessions VALUES ('SECRET', 3, 2, 40, 'SECRET'), ('SECRET', 1, 1, 0, 'SECRET');
    """,
        history,
    )
    assert row["p95_ms"] == 500
    assert row["success_pct"] == 66.67
    assert row["cancelled"] == row["failed"] == 1
    assert row["model_calls"] == 4
    assert row["models"] == 1
    assert row["tool_calls"] == 3
    assert row["mean_context_tokens"] == 40


def test_no_samples_or_legacy_columns(tmp_path):
    row = snapshot(tmp_path, "CREATE TABLE sessions(id TEXT);", [])
    assert row["completed"] == 0
    for key in ("success_pct", "p95_ms", "model_calls", "tool_calls", "mean_context_tokens"):
        assert row[key] is None


def test_dashboard_contract(tmp_path):
    dashboard = Path(__file__).resolve().parents[2] / "deploy/grafana-performance.json"
    row = snapshot(tmp_path, "CREATE TABLE sessions(id TEXT);", [])
    from astra.telemetry import FIELDS

    assert sorted(FIELDS) == sorted(row)
    targets = [t for p in json.loads(dashboard.read_text())["panels"] for t in p.get("targets", [])]
    assert all(t["datasource"]["type"] == "prometheus" for t in targets)
    for field in FIELDS:
        metric = "astra_" + field.replace("_ms", "_seconds")
        assert any(metric in t["expr"] for t in targets), metric
    quality = [t["expr"] for t in targets if "astra_search_quality" in t["expr"]]
    assert quality and all("astra_canary_timestamp_seconds" in expr for expr in quality), (
        "quality panels must go N/A when the probe loop stops"
    )
    assert any("astra_canary_errors_total" in t["expr"] for t in targets)
