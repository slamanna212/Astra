"""Astra must not create any store in HERMES_HOME."""

from __future__ import annotations

import hashlib
import os
import sqlite3
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient

from astra.app import create_app
from astra.config import Settings
from astra.db import StateDB

from .conftest import CSRF, PASSWORD


def _snapshot(root: Path) -> dict[str, tuple[int, int]]:
    out: dict[str, tuple[int, int]] = {}
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            p = Path(dirpath) / name
            st = p.lstat()
            out[str(p.relative_to(root))] = (st.st_size, st.st_mtime_ns)
    return out


def _sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def test_worker_private_store(tmp_path, password_hash, monkeypatch):
    import asyncio

    import httpx

    home = tmp_path / "hermes"
    bot = home / "profiles/bot"
    bot.mkdir(parents=True)
    (bot / "config.yaml").touch()
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("HERMES_HOME", str(home))
    settings = Settings.from_env({
        "HERMES_HOME": str(home), "ASTRA_PASSWORD_HASH": password_hash,
        "ASTRA_SESSION_SECRET": "a" * 48, "ASTRA_DATA_DIR": str(tmp_path / "data"),
    })
    old = bot / "astra-ui"
    old.mkdir()
    key = hashlib.sha256(str(bot).encode()).hexdigest()[:16]
    with sqlite3.connect(old / f"work-{key}.sqlite3") as db:
        db.execute("CREATE TABLE work AS SELECT 's' session,'turn' token,'goal' goal")
    before = _snapshot(home)
    contexts = create_app(settings).state.ctx.profile_contexts
    try:
        worker = contexts.get("bot")
        with httpx.Client(transport=httpx.HTTPTransport(uds=str(worker.socket_path)), timeout=15) as client:
            assert client.get("http://localhost/api/deliverables").status_code == 200
    finally:
        asyncio.run(contexts.close())
    assert _snapshot(home) == before
    with sqlite3.connect(settings.data_dir / "profiles/bot/work.sqlite3") as db:
        assert db.execute("SELECT goal FROM work").fetchone() == ("goal",)
    assert not settings.work_db.exists()


def test_app_writes_nothing_into_hermes_home(base_settings: Settings, tmp_path: Path) -> None:
    # UI-owned state (logout revocations, checkpoints) lives in ASTRA_DATA_DIR, never in
    # HERMES_HOME itself; point it outside the home so the snapshot covers everything else.
    base_settings = replace(base_settings, data_dir=tmp_path / "astra-data")
    home = base_settings.hermes_home
    before = _snapshot(home)
    digest = _sha(home / "state.db")

    with TestClient(create_app(base_settings)) as c:
        assert c.get("/api/health").status_code == 200
        assert c.post("/api/auth/login", json={"password": PASSWORD}, headers=CSRF).status_code == 204
        cursor = None
        while True:
            params = {"limit": 20, "status": "all"}
            if cursor:
                params["cursor"] = cursor
            body = c.get("/api/sessions", params=params).json()
            for item in body["items"][:2]:
                assert c.get(f"/api/sessions/{item['id']}").status_code == 200
            cursor = body["next_cursor"]
            if not cursor:
                break
        assert c.get("/api/status").status_code == 200
        assert c.post("/api/auth/logout", headers=CSRF).status_code == 204

    assert _snapshot(home) == before, "Astra created or modified files in HERMES_HOME"
    assert _sha(home / "state.db") == digest
    # Browsing writes nothing; the only UI-owned file is the logout revocation.
    assert sorted(p.name for p in base_settings.data_dir.iterdir()) == ["auth.sqlite3"]


def test_wal_sidecar_behaviour_documented(tmp_path: Path) -> None:
    """mode=ro never creates or modifies the DB file. For a WAL-mode DB whose -wal/-shm are
    absent, SQLite creates those coordination files (Hermes keeps them present while running);
    they are not a store. A rollback-journal DB gets no sidecars at all."""
    wal_db = tmp_path / "wal.db"
    w = sqlite3.connect(wal_db)
    w.execute("PRAGMA journal_mode=wal")
    w.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at REAL)")
    w.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY)")
    w.execute("INSERT INTO sessions VALUES ('a', 1.0)")
    w.commit()
    w.close()
    assert sorted(p.name for p in tmp_path.iterdir()) == ["wal.db"]
    digest = _sha(wal_db)

    db = StateDB(wal_db)
    assert db.ping()
    db.close()
    assert sorted(p.name for p in tmp_path.iterdir()) == ["wal.db", "wal.db-shm", "wal.db-wal"]
    assert _sha(wal_db) == digest
    assert (tmp_path / "wal.db-wal").stat().st_size == 0
