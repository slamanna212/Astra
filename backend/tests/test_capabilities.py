import json
import subprocess
from pathlib import Path

import pytest


def test_native_deferred_registration(tmp_path):
    python = Path("/opt/hermes/.venv/bin/python")
    if not python.exists():
        pytest.skip("installed Hermes integration only")
    server = tmp_path / "fixture_server.py"
    server.write_text("""import json,sys
for line in sys.stdin:
    q=json.loads(line)
    if 'id' not in q: continue
    result={
        'initialize': {'protocolVersion':q.get('params',{}).get('protocolVersion'), 'capabilities':{'tools':{}}, 'serverInfo':{'name':'fixture','version':'1'}},
        'tools/list':{'tools':[{'name':'ping','description':'probe','inputSchema':{'type':'object','properties':{}}}]},
        'tools/call':{'content':[{'type':'text','text':'pong'}]},
    }.get(q['method'],{})
    print(json.dumps({'jsonrpc':'2.0','id':q['id'],'result':result}),flush=True)
""")
    config = {
        "mcp_servers": {
            "fixture": {"command": str(python), "args": [str(server)], "env": {"TEST": "PRIVATE"}}
        }
    }
    (tmp_path / "config.yaml").write_text(json.dumps(config))
    subprocess.run(
        [
            python,
            "-c",
            """
from astra.capability_runtime import Registry
from pathlib import Path
runtime = Registry(Path.cwd())
try:
    runtime.refresh()
    state = runtime.snapshot()
    assert 'PRIVATE' not in str(state)
    row, = state['servers']
    assert row['reachable'] and row['registered'] and row['available'] and row['last_success'], state
    assert 'tool_search' in state['tools'] and not any(t.startswith('mcp__') for t in state['tools'])
    from model_tools import handle_function_call
    assert 'pong' in str(handle_function_call('tool_call', {'calls':[{'name':'mcp__fixture__ping','arguments':{}}]}))
    import json
    config = json.loads(Path('config.yaml').read_text())
    config['platform_toolsets'] = {'webui': []}
    Path('config.yaml').write_text(json.dumps(config))
    scoped, = runtime.snapshot()['servers']
    assert scoped['registered'] and not scoped['available']
    Path('config.yaml').write_text('mcp_servers: {}')
    runtime.refresh()
    from tools.registry import registry
    assert not registry.get_tool_names_for_toolset('mcp-fixture')
finally:
    runtime.close()
""",
        ],
        cwd=tmp_path,
        env={
            "HOME": str(tmp_path),
            "HERMES_HOME": str(tmp_path),
            "PATH": "/usr/bin:/bin",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONPATH": f"{Path(__file__).resolve().parents[1] / 'src'}:/opt/hermes",
        },
        timeout=90,
        check=True,
    )


def test_worker_boundary_and_idle_refresh(tmp_path, monkeypatch):
    import asyncio
    import threading
    from types import SimpleNamespace as NS

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from astra.config import HermesPaths
    from astra.routes import capabilities as caps

    app = FastAPI()
    app.include_router(caps.router)
    chat = NS(_lock=asyncio.Lock(), _turns={"busy": 1}, _cache_lock=threading.Lock(), _agents={})
    settings = NS(hermes_home=tmp_path, workspace_dir=tmp_path, paths=HermesPaths(tmp_path))
    ctx = app.state.ctx = NS(settings=settings, chat=chat)
    client = TestClient(app)
    (tmp_path / "config.yaml").write_text(
        "model: {default: sample, api_key: PRIVATE}\nmemory: {provider: openviking, token: PRIVATE}\n"
        "mcp_servers:\n  homelab: {description: 'Kubernetes and storage', env: {TOKEN: PRIVATE}}\n"
        "  bare: {command: PRIVATE}\n"
    )
    monkeypatch.setattr(
        caps.Registry,
        "snapshot",
        lambda self: {"servers": [{"name": "homelab"}, {"name": "bare"}], "tools": [], "warning": None},
    )
    monkeypatch.setattr(caps.Registry, "refresh", lambda self: None)
    assert client.post("/api/capabilities/refresh").status_code == 409
    chat._turns.clear()
    chat._agents["session"] = NS(
        agent=NS(
            model="actual",
            tools=[{"function": {"name": "tool_search", "description": "PRIVATE"}}],
            context_compressor=NS(compression_count=2, threshold_tokens=4000),
        )
    )
    result = client.post("/api/capabilities/refresh")
    assert result.status_code == 200
    assert result.json()["context"]["model"] == "sample"
    assert result.json()["context"]["sessions"][0]["compressions"] == 2
    assert [row["description"] for row in result.json()["servers"]] == ["Kubernetes and storage", None]
    # No state.db in this app: usage is simply unknown, not an error.
    assert result.json()["context"]["sessions"][0]["context_tokens"] is None
    assert "PRIVATE" not in result.text
    ctx.settings.hermes_home = tmp_path / "profiles" / "work"
    assert client.get("/api/capabilities").status_code == 404
    assert client.post("/api/capabilities/refresh").status_code == 404
