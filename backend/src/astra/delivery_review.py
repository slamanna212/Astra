"""GitHub compare and PR creation via Voyager. Never follow repository redirects."""

import json
import re
import subprocess
from contextlib import contextmanager
from pathlib import Path

import httpx
from fastapi import HTTPException
from pydantic import ConfigDict, Field, field_validator

from astra.wire import WireModel

transport = None


class Proposal(WireModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    intended: list[str] = Field(default_factory=list, max_length=299)
    deletions: list[str] = Field(default_factory=list, max_length=299)

    @field_validator("intended", "deletions")
    @classmethod
    def paths(cls, paths):
        for path in paths:
            if (
                len(path) > 1024
                or re.search(r"[\x00-\x1f]", path)
                or any(part in ("", ".", "..") for part in path.split("/"))
            ):
                raise ValueError("Expected repository-relative paths")
        return sorted(set(paths))

    repo: str = Field(pattern=r"^slamanna212/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$")
    task: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,159}$")
    base: str
    head: str
    title: str = Field(min_length=1, max_length=200)
    # An already-open PR: review it in place. Approving merges it instead of opening another.
    pr: int | None = Field(default=None, ge=1, le=10_000_000)

    @field_validator("head", "base")
    @classmethod
    def branch(cls, value):
        if (
            len(value) > 200
            or ".." in value
            or any(
                not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9._-]*", part)
                or part.endswith((".lock", "."))
                for part in value.split("/")
            )
        ):
            raise ValueError("Invalid branch name")
        return value


def token():
    helper = Path("/workspace/github-voyager/voyager-token.sh")
    try:
        result = subprocess.run(
            ["/bin/bash", str(helper), "153007715"], capture_output=True, timeout=15, check=True
        )
        value = result.stdout.decode("ascii").strip()
        if re.fullmatch("[A-Za-z0-9_.-]+", value):
            return value
    except (OSError, subprocess.SubprocessError, UnicodeError):
        pass
    raise HTTPException(503, "Voyager unavailable")


@contextmanager
def github(p: Proposal):
    try:
        with httpx.Client(
            base_url=f"https://api.github.com/repos/{p.repo}/",
            headers={"Authorization": f"Bearer {token()}"},
            follow_redirects=False,
            trust_env=False,
            timeout=20,
            transport=transport,
        ) as client:
            if (
                client.get(f"https://api.github.com/repos/{p.repo}")
                .raise_for_status()
                .json()["full_name"]
                != p.repo
            ):
                raise HTTPException(403, "Repository mismatch")
            client.get("contents").raise_for_status()
            yield client
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            502, f"GitHub returned {exc.response.status_code}. Check repository and branch access."
        ) from None
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        raise HTTPException(
            502, "GitHub response unavailable or invalid. Verify repository before retrying."
        ) from None


def ref(client, branch):
    obj = client.get("git/ref/heads/" + branch).raise_for_status().json()
    sha = obj["object"]["sha"]
    if obj["ref"] != "refs/heads/" + branch or not re.fullmatch("[a-f0-9]{40}", sha):
        raise HTTPException(409, "Branch cannot be verified")
    return sha


def parse_lines(file):
    lines = []
    old = new = left = right = added = removed = 0
    for text in (file.get("patch") or "").rstrip("\n").split("\n"):
        line = {"text": text}
        hunk = re.match(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", text)
        if hunk and left == right == 0:
            old, left, new, right = (int(n or 1) for n in hunk.groups())
        elif text and text[0] in " +-":
            if text[0] != "+":
                if left <= 0 or old <= 0:
                    return []
                line["old"] = old
                old += 1
                left -= 1
                removed += text[0] == "-"
            if text[0] != "-":
                if right <= 0 or new <= 0:
                    return []
                line["new"] = new
                new += 1
                right -= 1
                added += text[0] == "+"
        elif text != r"\ No newline at end of file":
            return []
        lines.append(line)
    if (
        left
        or right
        or not added + removed
        or (added, removed) != (file["additions"], file["deletions"])
    ):
        return []
    return lines


def pull(client, p, base=None, head=None):
    """The open PR for this exact branch pair, or a 409 explaining why it can't be used."""
    obj = client.get(f"pulls/{p.pr}").raise_for_status().json()
    if obj["state"] != "open" or obj.get("merged"):
        raise HTTPException(409, f"PR #{p.pr} is {'merged' if obj.get('merged') else obj['state']}")
    if (
        obj["head"]["ref"] != p.head
        or obj["base"]["ref"] != p.base
        or obj["head"]["repo"]["full_name"] != p.repo
        or obj["base"]["repo"]["full_name"] != p.repo
        or (head and obj["head"]["sha"] != head)
        or (base and obj["base"]["sha"] != base)
    ):
        raise HTTPException(
            409, f"PR #{p.pr} doesn't match {p.head} → {p.base} at the reviewed commit"
        )
    return obj


def inspect_diff(p, base, data):
    blockers = []
    # An open PR may sit behind a moving base; GitHub refuses the merge if that conflicts.
    if not p.pr and (
        data["base_commit"]["sha"] != base
        or data["merge_base_commit"]["sha"] != base
        or data["status"] != "ahead"
        or data.get("behind_by", 0)
    ):
        blockers.append("Stale base: update the head branch and review again")
    # GitHub compare caps the file list at 300, even with commit pagination.
    if not 0 < len(data["files"]) < 300:
        raise HTTPException(409, "Empty or potentially incomplete comparison")
    files = []
    actual = set()
    deleted = set()
    for file in data["files"]:
        path = file["filename"]
        status = file["status"]
        actual.add(path)
        previous = None
        if status == "removed":
            deleted.add(path)
        elif status == "renamed":
            previous = file["previous_filename"]
            actual.add(previous)
        elif status not in ("added", "modified"):
            blockers.append("Unknown change: " + path)
        lines = parse_lines(file)
        if not lines:
            blockers.append("Incomplete or unavailable patch: " + path)
        files.append({"path": path, "status": status, "previous": previous, "lines": lines})
    if p.pr and not p.intended and not p.deletions:
        # The open PR is the declared scope; nothing to cross-check it against.
        return files, blockers
    intended = set(p.intended)
    blockers.extend("Unexpected: " + x for x in sorted(actual - intended))
    blockers.extend("Missing: " + x for x in sorted(intended - actual))
    blockers.extend("Unexpected deletion: " + x for x in sorted(deleted - set(p.deletions)))
    blockers.extend("Missing deletion: " + x for x in sorted(set(p.deletions) - deleted))
    return files, blockers


def compare(p):
    with github(p) as client:
        base = ref(client, p.base)
        head = ref(client, p.head)
        if p.pr:
            pull(client, p, head=head)
        with client.stream(
            "GET", f"compare/{base}...{head}", headers={"Accept": "application/vnd.github+json"}
        ) as result:
            result.raise_for_status()
            data = bytearray()
            for chunk in result.iter_bytes():
                data.extend(chunk)
                if len(data) > 1024 * 1024:
                    raise HTTPException(413, "Diff exceeds 1 MiB")
            files, blockers = inspect_diff(p, base, json.loads(data))
            return base, head, files, blockers


class NoWrite(HTTPException):
    """Review is stale, but no remote mutation was attempted."""


def create_pr(p, base, head, review_id):
    with github(p) as client:
        existing = (
            client.get(
                "pulls", params={"state": "all", "head": "slamanna212:" + p.head, "base": p.base}
            )
            .raise_for_status()
            .json()
        )
        if existing:
            raise HTTPException(409, "PR already exists for this branch pair")
        if ref(client, p.base) != base or ref(client, p.head) != head:
            raise NoWrite(409, "Branches changed. Review the new diff.")
        # GitHub requires a branch, not a SHA. Never open against the moving source.
        branch = "astra/review-" + review_id
        name = "refs/heads/" + branch
        pinned = client.post("git/refs", json={"ref": name, "sha": head}).raise_for_status().json()
        if (
            pinned["ref"] != name
            or pinned["object"]["sha"] != head
            or ref(client, p.base) != base
            or ref(client, p.head) != head
            or ref(client, branch) != head
        ):
            raise HTTPException(409, "Branch changed; PR not opened. Check " + branch)
        pull = (
            client.post(
                "pulls",
                json={
                    "title": p.title,
                    "head": branch,
                    "base": p.base,
                    "body": f"Reviewed commit: {head}",
                },
            )
            .raise_for_status()
            .json()
        )
        for side, sha, branch_name in [("head", head, branch), ("base", base, p.base)]:
            obj = pull[side]
            if obj["sha"] != sha or obj["ref"] != branch_name or obj["repo"]["full_name"] != p.repo:
                raise HTTPException(
                    409, "PR returned unexpected refs. Inspect GitHub before proceeding."
                )
        return f"https://github.com/{p.repo}/pull/{int(pull['number'])}"


def comment(p, body, base, head):
    """Post review notes on the open PR. Returns the comment URL."""
    with github(p) as client:
        pull(client, p, base, head)
        made = client.post(f"issues/{p.pr}/comments", json={"body": body}).raise_for_status().json()
        return str(made["html_url"])


def merge_pr(p, base, head):
    """Merge the reviewed open PR at exactly the reviewed head. Never merges a newer commit."""
    with github(p) as client:
        if ref(client, p.head) != head:
            raise HTTPException(409, "The PR has new commits. Review the new diff.")
        obj = pull(client, p, base, head)
        if obj.get("mergeable") is False:
            raise HTTPException(
                409, f"PR #{p.pr} has conflicts with {p.base}. Update the branch first."
            )
        repo = client.get(f"https://api.github.com/repos/{p.repo}").raise_for_status().json()
        method = next(
            (
                m
                for m, key in (
                    ("merge", "allow_merge_commit"),
                    ("squash", "allow_squash_merge"),
                    ("rebase", "allow_rebase_merge"),
                )
                if repo.get(key, m == "merge")
            ),
            "merge",
        )
        result = client.put(f"pulls/{p.pr}/merge", json={"sha": head, "merge_method": method})
        if result.status_code in (405, 409):
            message = result.json().get("message", "GitHub refused the merge")
            raise HTTPException(409, f"Not merged: {message}")
        result.raise_for_status()
        if not result.json().get("merged"):
            raise HTTPException(409, "GitHub didn't confirm the merge. Check the PR.")
        return f"https://github.com/{p.repo}/pull/{p.pr}", _merge_sha(result.json()["sha"])


def _merge_sha(value):
    if not re.fullmatch("[a-f0-9]{40}", value):
        raise HTTPException(409, "Unverified merge commit")
    return value


def reconcile(p, base, head, review_id, body=None):
    """Positive evidence only. An absent result may still be in flight."""
    uncertain = HTTPException(409, "Cannot verify previous write. Check GitHub; no write retried.")
    with github(p) as client:
        url = f"https://github.com/{p.repo}/pull/"
        branch = p.head
        if p.pr:
            obj = client.get(f"pulls/{p.pr}").raise_for_status().json()
            if obj["number"] != p.pr:
                raise uncertain
        else:
            branch = "astra/review-" + review_id
            response = client.get(
                "pulls", params={"state": "all", "head": "slamanna212:" + branch, "base": p.base}
            ).raise_for_status()
            rows = response.json()
            if len(rows) != 1 or "next" in response.links:
                raise uncertain
            obj = rows[0]
        for side, name, sha in (("head", branch, head), ("base", p.base, base)):
            ref_data = obj[side]
            if (
                ref_data["repo"]["full_name"] != p.repo
                or ref_data["ref"] != name
                or ref_data["sha"] != sha
            ):
                raise uncertain
        number = obj["number"]
        if type(number) is not int or number < 1:
            raise uncertain
        url += str(number)
        if body is not None:
            response = client.get(
                f"issues/{p.pr}/comments", params={"per_page": 100}
            ).raise_for_status()
            matches = [row for row in response.json() if row["body"] == body]
            if len(matches) != 1 or "next" in response.links:
                raise uncertain
            expected = f"{url}#issuecomment-{int(matches[0]['id'])}"
            if matches[0]["html_url"] != expected:
                raise uncertain
            return {"url": expected}
        if obj.get("merged") is True and obj["state"] == "closed":
            return {"url": url, "merged": _merge_sha(obj["merge_commit_sha"])}
        if p.pr or obj["state"] != "open":
            raise uncertain
        return {"url": url}
