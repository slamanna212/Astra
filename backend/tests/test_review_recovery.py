import json

import httpx
import pytest
from fastapi import HTTPException

from astra import connected
from astra import delivery_review as gh
from astra.routes import deliverables as routes

from .test_deliverables import api as api


@pytest.fixture
def ctx(api):
    return api[0].app.state.ctx


def test_link_artifact(ctx):
    task = connected.create_task(ctx.settings, "s", "report")
    (ctx.settings.workspace_dir / "result.txt").write_text("report")
    revision = routes.capture(ctx, routes.Snapshot(task=task["id"], path="result.txt"))
    assert routes.research_history(ctx, task["id"])["events"][0]["revision"] == revision["id"]


def test_task_review_history(ctx, monkeypatch):
    first, second = [connected.create_task(ctx.settings, s, s)["id"] for s in ("one", "two")]
    monkeypatch.setattr(gh, "compare", lambda _: (BASE, HEAD, [], []))
    fields = {"repo": REPO, "title": "Fix", "base": "main", "head": "fix"}
    review = routes.diff(ctx, gh.Proposal(**fields, task=first))
    routes.diff(ctx, gh.Proposal(**fields, task=second))
    (row,) = routes.history(ctx, task=first)
    assert row["id"] == review["id"] and row["task"] == first and row["status"] == "ready"
    with pytest.raises(HTTPException) as exc:
        routes.diff(ctx, gh.Proposal(**fields, task="unknown"))
    assert exc.value.status_code == 404


REPO = "slamanna212/demo"
BASE, HEAD, MERGED = "a" * 40, "b" * 40, "c" * 40


@pytest.mark.parametrize("action", ["create", "merge", "comment"])
def test_ack_loss(ctx, monkeypatch, action):
    p = gh.Proposal(
        task=connected.create_task(ctx.settings, "s", "review")["id"],
        repo=REPO, title="Fix", base="main", head="fix", pr=None if action == "create" else 7
    )
    monkeypatch.setattr(gh, "compare", lambda _: (BASE, HEAD, [], []))
    diff = routes.diff(ctx, p)
    data = {k: diff[k] for k in ("id", "sha", "base_sha")}
    decision = routes.Decision(**data)
    if action == "comment":
        decision = routes.Changes(**data, comment="Fix this")
    submit = routes.request_changes if action == "comment" else routes.approve
    writes = []
    visible = False
    refs = {"main": BASE, "fix": HEAD}
    comments = []
    pr = {"number": 7, "state": "open", "merged": False}
    for side, branch in [("base", "main"), ("head", "fix")]:
        pr[side] = {"ref": branch, "sha": refs[branch], "repo": {"full_name": REPO}}

    def handle(req):
        path = req.url.path.removeprefix("/repos/" + REPO)
        if req.method != "GET":
            writes.append(path)
            body = json.loads(req.content)
            if path == "/git/refs":
                branch = body["ref"].removeprefix("refs/heads/")
                refs[branch] = HEAD
                return httpx.Response(201, json={"ref": body["ref"], "object": {"sha": HEAD}})
            if path == "/pulls":
                pr["head"]["ref"] = body["head"]
            elif path == "/pulls/7/merge":
                pr.update(merged=True, state="closed", merge_commit_sha=MERGED)
            else:
                assert path == "/issues/7/comments"
                comments.append(
                    dict(body, id=42, html_url=f"https://github.com/{REPO}/pull/7#issuecomment-42")
                )
            raise httpx.ReadTimeout("lost")
        if path.startswith("/git/ref/heads/"):
            name = path.removeprefix("/git/ref/heads/")
            return httpx.Response(
                200, json={"ref": "refs/heads/" + name, "object": {"sha": refs[name]}}
            )
        if path == "/pulls/7" and writes and not visible:
            return httpx.Response(503)
        return httpx.Response(
            200,
            json={
                "": {"full_name": REPO},
                "/contents": [],
                "/pulls/7": pr,
                "/pulls": [pr] if visible else [],
                "/issues/7/comments": comments if visible else [],
            }[path],
        )

    monkeypatch.setattr(gh, "token", lambda: "fake")
    monkeypatch.setattr(gh, "transport", httpx.MockTransport(handle))
    with pytest.raises(HTTPException):
        submit(ctx, decision)
    original = writes.copy()
    assert (
        original
        == {
            "create": ["/git/refs", "/pulls"],
            "merge": ["/pulls/7/merge"],
            "comment": ["/issues/7/comments"],
        }[action]
    )
    # Fresh context, expired original claim, same durable database.
    from types import SimpleNamespace

    ctx = SimpleNamespace(settings=ctx.settings)
    with routes.reviews(ctx) as db:
        db.execute("UPDATE reviews SET created=0")
    with pytest.raises(HTTPException):
        submit(ctx, decision)
    assert writes == original
    refreshed = routes.diff(ctx, p.model_copy(update={"base": "release"}) if p.pr else p)
    with pytest.raises(HTTPException) as conflict:
        submit(ctx, decision.model_copy(update={"id": refreshed["id"]}))
    assert conflict.value.status_code == 409
    assert writes == original
    visible = True
    result = submit(ctx, decision)
    assert result["url"].startswith(f"https://github.com/{REPO}/pull/7")
    assert writes == original
    if action == "merge":
        assert result["merged"] == MERGED
        assert connected.list_tasks(ctx.settings)[0]["release"] == "merged"
        assert routes.history(ctx)[-1]["merged"] == MERGED
    assert (
        routes.history(ctx)[-1]["status"]
        == {"create": "opened", "merge": "merged", "comment": "changes requested"}[action]
    )
