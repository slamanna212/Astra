"""Import pre-profile SQLite stores once, before any component opens them."""
import hashlib
import logging
import os
import shutil
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from astra.config import Settings

log = logging.getLogger(__name__)

# Frozen destination schemas. Never execute DDL from a legacy profile database.
_SCHEMA = {
    "revoked": "nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL",
    "review_merges": "id TEXT PRIMARY KEY, merged TEXT NOT NULL",
    "tasks": "id TEXT PRIMARY KEY, updated REAL, body TEXT",
    "turns": "turn TEXT PRIMARY KEY, session TEXT, task TEXT, active INTEGER",
    "turn_history": "id TEXT PRIMARY KEY, ended REAL, summary TEXT",
    "work": "session TEXT PRIMARY KEY, token TEXT, goal TEXT",
    "evidence": "session TEXT, payload TEXT",
    "snapshots": "id TEXT PRIMARY KEY,path TEXT,session TEXT,task TEXT,version INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP,text TEXT",
    "artifact_events": "session TEXT, task TEXT, at REAL, revision TEXT UNIQUE",
    "research_notes": "task TEXT PRIMARY KEY,body TEXT",
    "report_sources": "task TEXT,id TEXT,url TEXT,PRIMARY KEY(task,id)",
    "reviews": "id TEXT PRIMARY KEY, proposal TEXT,sha TEXT,base_sha TEXT,status TEXT,comment TEXT,url TEXT,created INTEGER DEFAULT (unixepoch())",
}


@contextmanager
def _legacy(path: Path):
    # The old process must be stopped. Replay any surviving WAL on a private copy:
    # even a read-only SQLite connection can create sidecars in Hermes home.
    with TemporaryDirectory() as folder:
        wal = path.with_name(path.name + "-wal")
        if wal.is_file():
            copy = Path(folder) / path.name
            shutil.copyfile(path, copy)
            shutil.copyfile(wal, Path(folder) / wal.name)
            db = sqlite3.connect(copy)
        else:
            db = sqlite3.connect(path.as_uri() + "?immutable=1", uri=True)
        with closing(db):
            db.execute("PRAGMA trusted_schema=OFF")
            yield db


def _import_empty(target: Path, sources: dict[Path, tuple[str, ...]]) -> None:
    existing = [p for p in sources if p != target and p.is_file() and not p.is_symlink()]
    if not existing:
        return
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(target)) as dest, dest:
        dest.execute("BEGIN IMMEDIATE")
        if dest.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone():
            return
        for path in existing:
            with _legacy(path) as src:
                tables = {row[0] for row in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                for name in sources[path]:
                    old = "turns" if name == "turn_history" else name
                    if old not in tables:
                        continue
                    dest.execute(f"CREATE TABLE IF NOT EXISTS {name} ({_SCHEMA[name]})")
                    if dest.execute(f"SELECT 1 FROM {name} LIMIT 1").fetchone():
                        continue
                    cols = [row[1] for row in dest.execute(f"PRAGMA table_info({name})")]
                    rows = src.execute(f"SELECT {','.join(cols)} FROM {old}")
                    marks = ','.join('?' for _ in cols)
                    dest.executemany(f"INSERT INTO {name} VALUES ({marks})", rows)
    log.info("Migrated %s to %s; originals retained", existing, target)


def migrate(settings: Settings) -> None:
    home = settings.hermes_home
    ui = home / "astra-ui"
    local = Path.home() / ".local/state/astra"
    roots = [ui]
    if settings.profile_id == "default":
        _import_empty(settings.data_dir / "auth.sqlite3", {ui / "auth.sqlite3": ("revoked",)})
        roots.insert(0, settings.data_dir)

    key = hashlib.sha256(str(home).encode()).hexdigest()[:16]
    sources = {}
    for root in roots:
        sources[root / f"connected-{key}.sqlite3"] = ("tasks", "turns")
        sources[root / f"work-{key}.sqlite3"] = ("work", "evidence")
        sources[root / f"turns-{key}.sqlite3"] = ("turn_history",)
    sources[local / "tasks" / f"turns-{key}.sqlite3"] = ("turn_history",)
    report = hashlib.sha256(f"{home.resolve()}\0{settings.workspace_dir}".encode()).hexdigest()
    # This retired override is only a migration source, never a write location.
    folder = Path(os.environ.get("ASTRA_DELIVERABLES_DIR") or local / "deliverables").absolute()
    sources[folder / f"{report}.sqlite3"] = (
        "snapshots", "artifact_events", "research_notes", "report_sources", "reviews", "review_merges",
    )
    _import_empty(settings.work_db, sources)
