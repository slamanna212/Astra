from types import SimpleNamespace

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from astra import hermes_bridge
from astra.development import merge_evidence
from astra.routes import development as dev


def test_tracker(monkeypatch):
    monkeypatch.setattr(
        hermes_bridge, "redact_sensitive_text", lambda s: s.replace("secret", "***")
    )
    item = {"ItemId": "one"}
    merge_evidence(
        item,
        {
            "ItemId": "one",
            "Diff": "src/a",
            "Tests": "secret",
            "External": "cron",
            "Blockers": "auth",
            "SHA": "a" * 40,
        },
    )
    assert item["External"] == "cron" and item["Tests"] == "***"
    merge_evidence(item, {"ItemId": "two", "Diff": "wrong"})
    assert item["Diff"] == "src/a"
    merge_evidence(item, {"ItemId": "one", "SHA": "b" * 40})
    assert "Tests" not in item and "Diff" not in item


def test_refresh(tmp_path, monkeypatch):
    app = FastAPI()
    app.include_router(dev.router)
    settings = SimpleNamespace(hermes_home=tmp_path, work_db=tmp_path / "work.sqlite3")
    app.dependency_overrides[dev.Ctx.__metadata__[0].dependency] = lambda: SimpleNamespace(
        settings=settings
    )
    task = {
        "id": "plan",
        "repo": "org/app",
        "base": "main",
        "items": [{"ItemId": "one", "PR": "7", "SHA": "a" * 40}],
    }
    monkeypatch.setattr(dev, "list_tasks", lambda s: [task] if s is settings else [])
    sha = "b" * 40

    async def get(self, url, **kwargs):
        assert url.startswith("https://api.github.com/repos/org/app/")
        data = {
            "pulls/7": {"head": {"sha": sha}, "base": {"ref": "main"}, "state": "open"},
            f"commits/{sha}/check-runs": {
                "total_count": 1,
                "check_runs": [{"head_sha": sha, "conclusion": "success"}],
            },
            f"commits/{sha}/status": {"sha": sha, "total_count": 0, "state": "pending"},
        }
        return httpx.Response(
            200, json=data[url.split("/app/")[1]], request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    with TestClient(app) as client:
        path = "/api/development/plan/refresh?item=one"
        assert client.get(path.replace("plan", "other")).status_code == 404
        assert client.get(path.replace("one", "two")).status_code == 404
        result = client.get(path).json()
        assert result["stale"] and result["head"] == sha and result["ci"] == "success"
        task["items"][0]["PR"] = "https://github.com/org/other/pull/7"
        assert client.get(path).status_code == 422
