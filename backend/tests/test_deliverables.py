import time

import pytest
from fastapi.testclient import TestClient

from astra.app import create_app
from astra.config import Settings

from .conftest import CSRF, SECRET, login

URL = "/api/deliverables"


@pytest.fixture
def api(tmp_path, password_hash, monkeypatch):
    root = tmp_path / "workspace"
    root.mkdir()
    (tmp_path / "hermes").mkdir()
    settings = Settings.from_env(
        {
            "HERMES_HOME": str(tmp_path / "hermes"),
            "ASTRA_DATA_DIR": str(tmp_path / "store"),
            "ASTRA_WORKSPACE_DIR": str(root),
            "ASTRA_SESSION_SECRET": SECRET,
            "ASTRA_PASSWORD_HASH": password_hash,
            "ASTRA_COOKIE_SECURE": "false",
            "ASTRA_STATIC_DIR": str(tmp_path / "none"),
        }
    )
    from astra import app as module
    from astra.routes import deliverables

    if deliverables not in module.PROFILE_ROUTERS:
        monkeypatch.setattr(module, "PROFILE_ROUTERS", (*module.PROFILE_ROUTERS, deliverables))
    app = create_app(settings)
    with TestClient(app) as c:
        assert c.get(URL).status_code == 401
        login(c)
        assert c.post(URL, json={}).status_code == 403
        c.headers.update(CSRF)
        yield c, root


def test_research_events(api, monkeypatch):
    from astra import connected

    c, root = api
    task = {"id": "papers", "sessions": ["s"]}
    monkeypatch.setattr(
        connected, "task_for_session", lambda settings, session: task if session == "s" else None
    )
    monkeypatch.setattr(connected, "list_tasks", lambda settings: [task])
    data = {"path": "report.md", "session": "s"}
    assert c.post(URL, json=data).status_code == 400
    (root / "report.md").write_text("report text")
    revision = c.post(URL, json=data).json()
    c.post(URL, json={**data, "session": "elsewhere"})
    events = c.get(URL + "/events/session/s").json()
    assert [e["kind"] for e in events] == ["artifact.failed", "artifact.saved"]
    assert events[-1]["revision"] == revision["id"]
    history = URL + "/research/papers"
    assert c.get(history).json()["events"] == events
    assert c.get(URL + "/research/other").status_code == 404
    assert "report text" not in c.get(history).text
    (root / "report.md").write_text("[Source](https://example.org/info#section)")
    c.post(URL, json=data)
    (source,) = c.get(history).json()["sources"]
    assert source["url"] == "https://example.org/info"
    notes = {
        "constraints": ["Under $100"],
        "eliminated": [{"option": "Pro", "reason": "Cost", "source": source["id"]}],
    }
    assert c.put(history, json=notes).status_code == 200
    assert c.get(history).json()["eliminated"] == notes["eliminated"]
    notes["eliminated"][0]["source"] = "other"
    assert c.put(history, json=notes).status_code == 400


def test_versions(api):
    c, root = api
    path = root / "notes.md"
    data = {"path": path.name, "session": "s1", "task": "t1"}
    for n in (1, 2):
        path.write_text(f"<script>{n}</script>")
        res = c.post(URL, json=data)
        assert res.status_code == 200, res.text
        assert res.json()["version"] == n
    items = c.get(URL + "?session=s1&task=t1").json()
    assert items[0]["size"] == len("<script>2</script>") and items[0]["session_title"] is None
    assert len(items) == 2 and not c.get(URL + "?task=t2").json()
    item = URL + "/" + items[-1]["id"]
    assert c.get(item).json()["text"] == "<script>1</script>"
    dl = c.get(item + "/download")
    assert dl.text == "<script>1</script>" and dl.headers["content-disposition"].startswith(
        "attachment"
    )
    assert dl.headers["x-content-type-options"] == "nosniff"
    (root / "link.md").symlink_to(path)
    for name in [
        "link.md",
        "../notes.md",
        "/notes.md",
        "credentials.md",
        ".env.json",
        "unsafe.html",
    ]:
        assert c.post(URL, json={**data, "path": name}).is_client_error
    for content in ["x" * 300000, "a\0b", "GITHUB_TOKEN=fake"]:
        path.write_text(content)
        assert c.post(URL, json=data).is_client_error


def test_review(api, monkeypatch):
    import httpx

    from astra import delivery_review as gh

    c, _ = api
    repo = "slamanna212/demo"

    def target(ref, sha):
        return {"ref": ref, "sha": sha, "repo": {"full_name": repo}}

    shas = {"main": "a" * 40, "feature": "b" * 40}
    writes = []

    def handle(req):
        import json

        assert req.headers["authorization"] == "Bearer fake"
        assert req.url.path.startswith("/repos/" + repo)
        path = req.url.path.removeprefix("/repos/" + repo)
        if req.method == "POST":
            data = json.loads(req.content)
            writes.append((path, data))
            if path == "/git/refs":
                shas[data["ref"].removeprefix("refs/heads/")] = data["sha"]
                return httpx.Response(
                    201, json={"ref": data["ref"], "object": {"sha": data["sha"]}}
                )
            assert path == "/pulls"
            return httpx.Response(
                201,
                json={
                    "number": 7,
                    "head": target(data["head"], shas["feature"]),
                    "base": target("main", shas["main"]),
                },
            )
        if path == "":
            return httpx.Response(200, json={"full_name": repo})
        if path == "/contents" or path == "/pulls":
            return httpx.Response(200, json=[])
        if path.startswith("/git/ref/heads/"):
            ref = path.removeprefix("/git/ref/heads/")
            return httpx.Response(
                200, json={"ref": "refs/heads/" + ref, "object": {"sha": shas[ref]}}
            )
        assert path == "/compare/" + shas["main"] + "..." + shas["feature"]
        assert req.headers["accept"] == "application/vnd.github+json"
        base = {"sha": shas["main"]}
        return httpx.Response(
            200,
            json={
                "base_commit": base,
                "merge_base_commit": base,
                "status": "ahead",
                "files": [
                    {
                        "filename": "test",
                        "status": "added",
                        "patch": "@@ -0,0 +1 @@\n+real",
                        "additions": 1,
                        "deletions": 0,
                    }
                ],
            },
        )

    monkeypatch.setattr(gh, "token", lambda: "fake")
    monkeypatch.setattr(gh, "transport", httpx.MockTransport(handle))

    def post(action, **body):
        return c.post(URL + "/review/" + action, json=body)

    data = {
        "repo": repo,
        "base": "main",
        "head": "feature",
        "title": "New feature",
        "intended": ["test"],
    }
    assert post("diff", **(data | {"repo": "upstream/test"})).status_code == 422
    assert post("diff", **(data | {"head": "../main"})).is_client_error

    def review():
        diff = post("diff", **data).json()
        assert diff["files"][0]["lines"][-1]["text"] == "+real"
        assert (diff["additions"], diff["deletions"]) == (1, 0)
        assert 0 < diff["expires_at"] - time.time() <= 900
        return {"id": diff["id"], "sha": diff["sha"], "base_sha": diff["base_sha"]}

    previous = review()
    blocked = post("diff", **(data | {"intended": ["elsewhere"]})).json()
    assert blocked["blockers"] == ["Unexpected: test", "Missing: elsewhere"]
    assert post("approve", **previous).status_code == 409
    rejected = {k: blocked[k] for k in ("id", "sha", "base_sha")}
    assert post("approve", **rejected).status_code == 409
    assert post("changes", **rejected, comment="test new:1 — out of scope").is_success
    assert not writes
    approval = review()
    assert post("approve", **(approval | {"sha": "c" * 40})).status_code == 409
    assert post("changes", **approval, comment="Fix tests").json()["comment"] == "Fix tests"
    assert post("approve", **approval).status_code == 409
    approval = review()
    shas["feature"] = "d" * 40
    assert post("approve", **approval).status_code == 409
    approval = review()
    shas["main"] = "e" * 40
    assert post("approve", **approval).status_code == 409
    assert not writes
    approval = review()
    assert post("approve", **approval).json()["url"] == "https://github.com/" + repo + "/pull/7"
    assert post("approve", **approval).status_code == 409
    assert post("approve", **review()).status_code == 409
    assert [w[0] for w in writes] == ["/git/refs", "/pulls"]
    assert writes[0][1] == {"ref": "refs/heads/" + writes[1][1]["head"], "sha": approval["sha"]}


def test_work_blocked(api, monkeypatch):
    from astra import delivery_review as gh

    c, root = api
    monkeypatch.setattr(gh, "token", lambda: pytest.fail("Voyager invoked"))
    monkeypatch.setattr(
        type(c.app.state.ctx.settings), "hermes_home", property(lambda _: root / "work")
    )
    assert (
        c.post(
            URL + "/review/diff",
            json={"repo": "slamanna212/demo", "base": "main", "head": "feature", "title": "Demo"},
        ).status_code
        == 403
    )
