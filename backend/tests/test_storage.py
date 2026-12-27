import hashlib
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from astra.config import ConfigError, Settings


@pytest.fixture
def env(tmp_path, password_hash, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    home = tmp_path / "hermes"
    home.mkdir()
    return {"HERMES_HOME": str(home), "ASTRA_PASSWORD_HASH": password_hash,
                "ASTRA_SESSION_SECRET": "a" * 48, "XDG_STATE_HOME": str(tmp_path / "state")}


def test_deployment_volume():
    import yaml

    deploy = Path(__file__).resolve().parents[2] / 'deploy'
    assert 'ASTRA_DATA_DIR=/data' in (deploy / 'Dockerfile').read_text()
    compose = yaml.safe_load((deploy / 'compose.storage.yaml').read_text())
    assert 'astra-data:/data' in compose['services']['astra']['volumes']
    assert compose['volumes']['astra-data']['name'] == 'astra-data'


def test_private_root(env, tmp_path):
    settings = Settings.from_env(env)
    assert settings.data_dir == tmp_path / "state/astra"
    assert settings.profile_data_dir == settings.data_dir / "profiles/default"


@pytest.mark.parametrize("target", ["home", "worker", "redirect"])
def test_reject_unsafe_root(env, tmp_path, target):
    home = Path(env["HERMES_HOME"])
    profiles = tmp_path / "external"
    profiles.mkdir()
    (home / "profiles").symlink_to(profiles)
    root = {"home": home / "ui", "worker": profiles / "alpha/ui", "redirect": tmp_path / "data"}[target]
    if target == "redirect":
        root.mkdir()
        (root / "profiles").symlink_to(home)
    with pytest.raises(ConfigError, match="ASTRA_DATA_DIR"):
        Settings.from_env(dict(env, ASTRA_DATA_DIR=str(root)))


def test_replacement_process(env, tmp_path):
    script = """
import os, sys
from types import SimpleNamespace
from astra.config import Settings
from astra.turn_store import Task
from astra import connected
from astra.routes.deliverables import store
s = Settings.from_env(os.environ)
from astra.app import create_app
from astra.auth import SessionToken
ctx = create_app(s).state.ctx
m = ctx.chat
token = SessionToken(1, 4000000000, 'revoked')
if sys.argv[1] == 'write':
    ctx.revoked.revoke(token)
    m._store.save(Task(turn_id='t', session_id='s', operation='chat', status='completed',
                       started_at=1, ended_at=2, duration_ms=1000, seq=1))
    with connected._write(s) as db:
        db.execute("INSERT INTO turns VALUES('t','s','task',0)")
    m._work.begin('s','t','goal')
    with store(SimpleNamespace(settings=s)) as db:
        db.execute("insert into research_notes values('task','saved')")
else:
    assert ctx.revoked.is_revoked(token)
    assert m._store.history(1)[0].turn_id == 't'
    with connected._read(s) as db:
        assert db.execute('select task from turns').fetchone()[0] == 'task'
    assert m._work.read('s')
    with store(SimpleNamespace(settings=s)) as db:
        assert db.execute('select body from research_notes').fetchone()[0] == 'saved'
"""
    for mode in ['write', 'read']:
        subprocess.run([sys.executable, '-c', script, mode], env=dict(env, HOME=str(tmp_path)), check=True)
    settings = Settings.from_env(env)
    assert set(tmp_path.rglob('*.sqlite3')) == {settings.work_db, settings.data_dir / 'auth.sqlite3'}


def test_worker_replacement(env, monkeypatch):
    from asyncio import run

    import httpx

    from astra.app import create_app

    settings = Settings.from_env(env)
    monkeypatch.setenv('HERMES_HOME', str(settings.hermes_home))
    home = settings.hermes_home / 'profiles/bot'
    home.mkdir(parents=True)
    (home / 'config.yaml').touch()
    for iteration in range(2):
        contexts = create_app(settings).state.ctx.profile_contexts
        worker = contexts.get('bot')
        try:
            with httpx.Client(transport=httpx.HTTPTransport(uds=str(worker.socket_path)), timeout=15) as client:
                response = client.get('http://localhost/api/deliverables')
                assert response.status_code == 200, response.text
                path = settings.data_dir / 'profiles/bot/work.sqlite3'
                assert path.exists()
                if iteration == 0:
                    with sqlite3.connect(path) as db:
                        db.execute("INSERT INTO snapshots(id,path,version,text) VALUES('r','test.md',1,'saved')")
                else:
                    assert 'test.md' in response.text
            assert not settings.work_db.exists()
        finally:
            run(contexts.close())


def test_migrate_once(env, tmp_path, monkeypatch, caplog):
    from astra.app import create_app

    s = Settings.from_env(env)
    monkeypatch.setenv('HERMES_HOME', str(s.hermes_home))
    ui = s.hermes_home / 'astra-ui'
    tasks = tmp_path / '.local/state/astra/tasks'
    reports = tmp_path / 'reports'
    monkeypatch.setenv('ASTRA_DELIVERABLES_DIR', str(reports))
    key = hashlib.sha256(str(s.hermes_home).encode()).hexdigest()[:16]
    report = hashlib.sha256(f'{s.hermes_home}\0{s.workspace_dir}'.encode()).hexdigest()
    sources = {
        ui / 'auth.sqlite3': "CREATE TABLE revoked AS SELECT 'logout' nonce, 4000000000 expires_at",
        ui / f'connected-{key}.sqlite3': "CREATE TABLE turns AS SELECT 't' turn,'s' session,'task' task,0 active",
        ui / f'work-{key}.sqlite3': "CREATE TABLE work AS SELECT 's' session,'t' token,'goal' goal",
        tasks / f'turns-{key}.sqlite3': "CREATE TABLE turns AS SELECT 't' id,2 ended,'summary' summary",
        reports / f'{report}.sqlite3': "CREATE TABLE research_notes AS SELECT 'task' task,'note' body",
    }
    for path, sql in sources.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(path) as db:
            db.execute(sql)
    with sqlite3.connect(reports / f'{report}.sqlite3') as db:
        db.execute("CREATE TABLE review_merges AS SELECT 'r' id,'yes' merged")
    before = {p: p.read_bytes() for p in sources}
    with caplog.at_level('INFO'):
        create_app(s)
    assert s.work_db.exists() and (s.data_dir / 'auth.sqlite3').exists()
    assert 'migrated' in caplog.text.lower()
    with sqlite3.connect(s.data_dir / 'auth.sqlite3') as db:
        assert db.execute('SELECT nonce FROM revoked').fetchone() == ('logout',)
    with sqlite3.connect(s.work_db) as db:
        assert db.execute('SELECT task, goal, summary, body FROM turns JOIN work USING(session) '
                          'JOIN turn_history ON id=turn JOIN research_notes USING(task)').fetchone() == (
                              'task', 'goal', 'summary', 'note')
        assert db.execute('SELECT merged FROM review_merges').fetchone() == ('yes',)
        db.execute('DELETE FROM research_notes')
    create_app(s)
    with sqlite3.connect(s.work_db) as db:
        assert not db.execute('SELECT * FROM research_notes').fetchall()
    assert before == {p: p.read_bytes() for p in sources}
