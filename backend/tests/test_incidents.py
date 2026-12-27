import json
from types import SimpleNamespace

from astra.connected import list_tasks


def alert(at):
    return {"status": "bad", "streak": 3, "since": 1, "alerted": True, "last_alert": at}


def test_monitor(tmp_path):
    from astra.routes.incidents import ingest

    settings = SimpleNamespace(hermes_home=tmp_path, work_db=tmp_path / "work.sqlite3")
    path = tmp_path / ".cache/search_health_state.json"
    path.parent.mkdir()
    state = {"engine:brave": dict(alert(3), muted=True), "firecrawl:search": alert(3)}
    path.write_text(json.dumps(state))
    assert ingest(settings) is None
    state["canary:kubernetes.io"] = alert(4)
    path.write_text(json.dumps(state))
    task = ingest(settings)
    assert task["kind"] == "incident"
    assert task["incident"]["alerts"] == {"canary:kubernetes.io": 4}
    assert ingest(settings) == task
    state["canary:kubernetes.io"] = alert(42)
    path.write_text(json.dumps(state))
    assert ingest(settings)["incident"]["count"] == 2
    assert len(list_tasks(settings)) == 1
    other = tmp_path / "profiles/bot"
    other.mkdir(parents=True)
    (other / ".cache").symlink_to(path.parent)
    assert ingest(SimpleNamespace(hermes_home=other)) is None


def test_resolution(tmp_path, monkeypatch):
    import httpx
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from astra.routes import incidents

    path = tmp_path / ".cache/search_health_state.json"
    path.parent.mkdir()
    path.write_text(json.dumps({"engine:test": alert(42)}))
    app = FastAPI()
    app.state.ctx = SimpleNamespace(settings=SimpleNamespace(hermes_home=tmp_path, work_db=tmp_path / "work.sqlite3"))
    app.include_router(incidents.router)
    client = TestClient(app)
    url = "/api/incidents"
    monkeypatch.setattr(incidents.connected.hermes_bridge, "redact_sensitive_text", str)
    result: dict = {"results": [{"url": "https://kubernetes.io.invalid"}]}

    def probe(request):
        assert json.loads(request.content) == {"query": "kubernetes deployments rolling update"}
        return httpx.Response(200, json=result)

    monkeypatch.setattr(incidents, "_transport", httpx.MockTransport(probe))
    task = client.get(url).json()
    body = {"updated": task["updated"], "diagnosis": "Timeout", "revision": "abcdef1"}
    assert client.post(url, json={**body, "query": "other", "success": True}).status_code == 422
    saved = client.post(url, json=body).json()
    assert saved["incident"]["revision"] == "abcdef1"
    assert saved["status"] == "open"
    body["verify"] = True
    assert client.post(url, json=body).status_code == 409

    def verify():
        body["updated"] = client.get(url).json()["updated"]
        return client.post(url, json=body).json()

    timing = {"id": "test", "status": "ok", "resultCount": 1}
    result["engineTimings"] = [timing]
    assert verify()["status"] == "open"
    result["results"][0]["url"] = "https://kubernetes.io/docs/"
    timing["resultCount"] = 0
    assert verify()["status"] == "open"
    timing["resultCount"] = 2
    assert verify()["status"] == "done"
    assert client.get(url).json()["incident"]["proof"]["success"]
    path.write_text(json.dumps({"engine:test": alert(52)}))
    assert client.get(url).json()["status"] == "open"
