"""The committed OpenAPI schema is the contract the frontend's generated types (and a future
native client) are built from; it must match what the app actually serves."""

from __future__ import annotations

import importlib.util
from pathlib import Path

from fastapi.testclient import TestClient

from astra.config import REPO_DIR

from .conftest import login

COMMITTED = REPO_DIR / "frontend" / "src" / "api" / "generated" / "openapi.json"
SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "export_openapi.py"


def _exporter():
    spec = importlib.util.spec_from_file_location("export_openapi", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_committed_schema_is_current() -> None:
    exporter = _exporter()
    current = exporter.render(exporter.build_schema())
    assert COMMITTED.read_text(encoding="utf-8") == current, (
        "API models changed: run `npm run gen:api` in frontend/ and commit the result"
    )


def test_schema_is_served_only_with_a_session(client: TestClient) -> None:
    assert client.get("/api/openapi.json").status_code == 401
    login(client)
    body = client.get("/api/openapi.json").json()
    assert "/api/chat/{session_id}/send" in body["paths"]
    assert "/api/{rest}" not in body["paths"]  # the catch-all 404 stays out of the contract
