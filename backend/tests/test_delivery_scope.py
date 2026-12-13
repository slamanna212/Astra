import httpx
import pytest

from astra import delivery_review as gh

from .test_deliverables import URL
from .test_deliverables import api as api

BASE, HEAD = "a" * 40, "b" * 40
P = {
    "repo": "slamanna212/demo",
    "base": "main",
    "head": "feature",
    "title": "Title",
    "intended": ["src/a"],
}
F = {
    "filename": "src/a",
    "status": "modified",
    "patch": "@@ -2 +3 @@\n-old\n+new",
    "additions": 1,
    "deletions": 1,
    "sha": "c" * 40,
}


@pytest.fixture
def review(api, monkeypatch):
    c, root = api
    comparison = {
        "base_commit": {"sha": BASE},
        "merge_base_commit": {"sha": BASE},
        "status": "ahead",
        "files": [F.copy()],
    }

    def handle(req):
        assert req.method == "GET"
        path = req.url.path.removeprefix("/repos/" + P["repo"])
        if not path:
            return httpx.Response(200, json={"full_name": P["repo"]})
        if path == "/contents":
            return httpx.Response(200, json=[])
        if path.startswith("/git/ref/"):
            return httpx.Response(
                200,
                json={"ref": "refs" + path[len("/git/ref") :], "object": {"sha": BASE if path.endswith("/main") else HEAD}},
            )
        if path == f"/compare/{BASE}...{HEAD}":
            return httpx.Response(200, json=comparison)
        return httpx.Response(403)

    monkeypatch.setattr(gh, "token", lambda: "fake")
    monkeypatch.setattr(gh, "transport", httpx.MockTransport(handle))

    def post(action, body):
        return c.post(URL + "/review/" + action, json=body)

    return comparison, post, root


def decision(obj):
    return {k: obj[k] for k in ("id", "sha", "base_sha")}


def test_wrong_scope_blocks_approval(review):
    _, post, _ = review
    row = post("diff", P | {"intended": ["other"]}).json()
    assert row["blockers"] == ["Unexpected: src/a", "Missing: other"]
    assert post("approve", decision(row)).status_code == 409


@pytest.mark.parametrize("case", ["removed", "stale", "rename", "truncated", "empty"])
def test_unsafe_diff(review, case):
    comparison, post, _ = review
    f = comparison["files"][0]
    if case == "removed":
        f.update(status="removed", patch="@@ -2 +0,0 @@\n-old", additions=0)
    if case == "rename":
        f.update(status="renamed", previous_filename="secret")
    if case == "stale":
        comparison["merge_base_commit"]["sha"] = "e" * 40
    if case == "truncated":
        f.update(additions=2)
    row = post("diff", P if case != "empty" else P | {"intended": []}).json()
    assert row["blockers"]
    assert post("approve", decision(row)).status_code == 409
    assert post("changes", decision(row) | {"comment": "Fix scope"}).is_success
