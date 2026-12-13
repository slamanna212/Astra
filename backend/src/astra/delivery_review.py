"""GitHub compare and PR creation via Voyager. Never follow repository redirects."""

import re
import subprocess
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

transport = None


class Proposal(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    repo: str = Field(pattern=r"^slamanna212/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$")
    base: str
    head: str
    title: str = Field(min_length=1, max_length=200)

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


def compare(p):
    with github(p) as client:
        base = ref(client, p.base)
        head = ref(client, p.head)
        with client.stream(
            "GET", f"compare/{base}...{head}", headers={"Accept": "application/vnd.github.diff"}
        ) as result:
            result.raise_for_status()
            data = bytearray()
            for chunk in result.iter_bytes():
                data.extend(chunk)
                if len(data) > 1024 * 1024:
                    raise HTTPException(413, "Diff exceeds 1 MiB")
            if not data.startswith(b"diff --git "):
                raise HTTPException(409, "No reviewable diff")
            return base, head, data.decode()


def create_pr(p, base, head):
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
            raise HTTPException(409, "Branches changed. Review the new diff.")
        # GitHub requires a branch, not a SHA. Never open against the moving source.
        branch = "astra/review-" + uuid4().hex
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
