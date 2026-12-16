"""Print Astra's OpenAPI schema (the browser/mobile API contract) as stable JSON.

Built from the app factory with throwaway settings, so it needs no HERMES_HOME, state.db or
running server, and never touches real data. ``npm run gen:api`` in ``frontend/`` turns the
output into TypeScript types; ``tests/test_openapi.py`` fails when the committed copy is stale.

    uv run python scripts/export_openapi.py > ../frontend/src/api/generated/openapi.json
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from astra.app import create_app
from astra.auth import hash_password
from astra.config import Settings


def build_schema() -> dict:
    with tempfile.TemporaryDirectory(prefix="astra-openapi-") as tmp:
        root = Path(tmp)
        (root / "home").mkdir()
        settings = Settings(
            hermes_home=root / "home",
            hermes_src=None,
            data_dir=root / "data",
            static_dir=root / "static",
            password_hash=hash_password("unused", n=2**14),
            session_secret=b"x" * 32,
            cookie_secure=True,
            workspace_dir=root / "workspace",
            upload_max_bytes=1,
        )
        return create_app(settings).openapi()


def render(schema: dict) -> str:
    return json.dumps(schema, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    sys.stdout.write(render(build_schema()))
