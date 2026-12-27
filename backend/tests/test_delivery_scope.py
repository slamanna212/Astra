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
                json={
                    "ref": "refs" + path[len("/git/ref") :],
                    "object": {"sha": BASE if path.endswith("/main") else HEAD},
                },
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


@pytest.fixture
def open_pr(api, monkeypatch):
    """An already-open PR #7 for feature → main; records every write sent to GitHub."""
    c, _ = api
    writes = []
    state = {
        "pr": {
            "state": "open",
            "merged": False,
            "mergeable": True,
            "head": {"ref": "feature", "sha": HEAD, "repo": {"full_name": P["repo"]}},
            "base": {"ref": "main", "sha": BASE, "repo": {"full_name": P["repo"]}},
        }
    }
    comparison = {
        "base_commit": {"sha": "d" * 40},
        "merge_base_commit": {"sha": "e" * 40},
        "status": "diverged",
        "files": [F.copy()],
    }

    def handle(req):
        path = req.url.path.removeprefix("/repos/" + P["repo"])
        if req.method != "GET":
            writes.append((req.method, path, req.content))
            if path == "/issues/7/comments":
                return httpx.Response(201, json={"html_url": "https://github.com/x/pull/7#c1"})
            if path == "/pulls/7/merge":
                return httpx.Response(200, json={"merged": True, "sha": "f" * 40})
            return httpx.Response(403)
        if not path:
            return httpx.Response(200, json={"full_name": P["repo"], "allow_merge_commit": True})
        if path == "/contents":
            return httpx.Response(200, json=[])
        if path == "/pulls/7":
            return httpx.Response(200, json=state["pr"])
        if path.startswith("/git/ref/"):
            return httpx.Response(
                200,
                json={
                    "ref": "refs" + path[len("/git/ref") :],
                    "object": {"sha": BASE if path.endswith("/main") else HEAD},
                },
            )
        if path == f"/compare/{BASE}...{HEAD}":
            return httpx.Response(200, json=comparison)
        return httpx.Response(404)

    monkeypatch.setattr(gh, "token", lambda: "fake")
    monkeypatch.setattr(gh, "transport", httpx.MockTransport(handle))
    return lambda action, body: c.post(URL + "/review/" + action, json=body), writes, state


PR = {k: v for k, v in P.items() if k != "intended"} | {"pr": 7}


def test_open_pr_without_file_list_is_reviewable_and_merges(open_pr):
    post, writes, _ = open_pr
    row = post("diff", PR).json()
    assert row["blockers"] == [] and row["pr"] == 7
    res = post("approve", decision(row))
    assert res.json() == {"url": "https://github.com/slamanna212/demo/pull/7", "merged": "f" * 40}
    assert [(m, p) for m, p, _ in writes] == [("PUT", "/pulls/7/merge")]
    assert HEAD.encode() in writes[0][2]


def test_open_pr_changes_are_posted_as_comment(open_pr):
    post, writes, _ = open_pr
    row = post("diff", PR).json()
    res = post("changes", decision(row) | {"comment": "Rename this"}).json()
    assert res["url"].endswith("#c1")
    assert writes[0][1] == "/issues/7/comments" and b"Rename this" in writes[0][2]


@pytest.mark.parametrize("bad", ["closed", "other-branch", "moved"])
def test_open_pr_mismatch_refused(open_pr, bad):
    post, writes, state = open_pr
    if bad == "closed":
        state["pr"]["state"] = "closed"
    if bad == "other-branch":
        state["pr"]["head"]["ref"] = "elsewhere"
    if bad == "moved":
        state["pr"]["head"]["sha"] = "9" * 40
    assert post("diff", PR).status_code == 409
    assert writes == []


def test_open_pr_new_commit_after_review_not_merged(open_pr):
    post, writes, state = open_pr
    row = post("diff", PR).json()
    state["pr"]["head"]["sha"] = "9" * 40
    assert post("approve", decision(row)).status_code == 409
    assert writes == []


def test_open_pr_still_enforces_declared_scope(open_pr):
    post, _, _ = open_pr
    row = post("diff", PR | {"intended": ["other"]}).json()
    assert row["blockers"] == ["Unexpected: src/a", "Missing: other"]
