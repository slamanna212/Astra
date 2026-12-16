"""DeGoog search_health_monitor.py adapter. Never execute scripts or trust client proof."""

import json
import re
import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import ConfigDict, Field

from astra import connected
from astra.deps import Ctx
from astra.research import _endpoint
from astra.wire import WireModel

router = APIRouter(prefix="/api/incidents", tags=["incidents"])
_transport = None
API = _endpoint("SEARXNG_URL", "/api/")

QUERY = "kubernetes deployments rolling update"
KEY = "degoog-search"
CONSUMER = "consumer:/api/search?format=json"
EXTENSIONS = {"check:/api/extensions", "skew:requires-newer-degoog"}
CHECKS = EXTENSIONS | {CONSUMER, "search:api", "canary:kubernetes.io"}


def _alerts(home):
    path = home / ".cache/search_health_state.json"
    try:
        with path.open("rb") as source:
            state = json.loads(source.read(131072))
    except (OSError, ValueError, RecursionError):
        return {}
    alerts = {}
    if not isinstance(state, dict) or len(state) > 256:
        return alerts
    for key, row in state.items():
        if key not in CHECKS and not re.fullmatch(r"engine:[a-zA-Z0-9_.-]{1,100}", key):
            continue
        if not isinstance(row, dict) or row.get("muted"):
            continue
        # Recovered rows preserve last_alert. Recovery alone isn't functional proof.
        at = row.get("last_alert")
        if type(at) is int and 0 < at < 10**10 and (
            row.get("status") == "ok" or (row.get("status") == "bad" and row.get("alerted") is True)
        ):
            alerts[key] = at
    return alerts


def ingest(settings):
    home = settings.hermes_home.resolve()
    if home.parent.name == "profiles":
        return None
    alerts = _alerts(home)
    with connected._read(settings) as db:
        task = connected._get(db, KEY) if db else None
    if not alerts or (task and not _fresh(task, alerts)):
        return task
    with connected._write(settings) as db:
        task = connected._get(db, KEY)
        if not task:
            task = connected._new(None, "DeGoog search", "incident")
            task.update(id=KEY, sessions=[], incident={
                "query": QUERY, "alerts": {}, "count": 0, "diagnosis": "", "revision": "", "checks": [], "proof": None,
            })
        fresh = _fresh(task, alerts)
        if not fresh:
            return task
        data = task["incident"]
        if task["status"] == "done":
            data.update(checks=[], diagnosis="", revision="", proof=None)
        data["alerts"].update(fresh)
        data["checks"] = sorted(set(data["checks"]) | fresh.keys())
        data["count"] += len(fresh)
        task["status"] = "open"
        return connected._save(db, task)


def _fresh(task, alerts):
    old = task["incident"]["alerts"]
    return {k: at for k, at in alerts.items() if at > old.get(k, 0)}


class Edit(WireModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    updated: float
    diagnosis: str = Field(min_length=1, max_length=500)
    revision: str = Field(default="", max_length=128)
    verify: bool = False


def _relevant(payload):
    for row in payload["results"][:10]:
        url = urlsplit(row["url"])
        host = url.hostname or ""
        if url.scheme in ("https", "http") and (
            host == "kubernetes.io" or host.endswith(".kubernetes.io")
        ):
            return True
    return False


def _verify(checks):
    try:
        with httpx.Client(base_url=API, trust_env=False, timeout=45, transport=_transport) as client:
            data = client.post("search", json={"query": QUERY}).raise_for_status().json()
            if not _relevant(data):
                return False
            working = {
                "engine:" + (t.get("id") or t["name"])
                for t in data.get("engineTimings", [])
                if t.get("status") == "ok" and type(t.get("resultCount")) is int
                and t["resultCount"] > 0
            }
            if any(k.startswith("engine:") and k not in working for k in checks):
                return False
            if CONSUMER in checks:
                response = client.get("search", params={"q": QUERY, "format": "json"})
                if not _relevant(response.raise_for_status().json()):
                    return False
            if EXTENSIONS.intersection(checks):
                ext = client.get("extensions").raise_for_status().json()
                groups = ("engines", "plugins", "themes", "transports", "autocomplete", "favicon")
                if not ext.get("engines") or any(
                    item.get("requiresNewerVersion") for g in groups for item in ext.get(g, [])
                ):
                    return False
            return True
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError, RecursionError):
        return False


@router.get("")
def inbox(ctx: Ctx):
    return ingest(ctx.settings)


@router.post("")
def edit(ctx: Ctx, body: Edit):
    settings = ctx.settings
    task = ingest(settings)
    if not task:
        raise HTTPException(404, "Incident not found")
    if task["updated"] != body.updated or task["status"] == "done":
        raise HTTPException(409, "Reload incident")
    if body.verify and not body.revision:
        raise HTTPException(422, "Fix revision required")
    diagnosis = connected._safe(body.diagnosis)
    revision = connected._safe(body.revision)
    proof = None
    if body.verify:
        proof = {"success": _verify(task["incident"]["checks"]), "at": time.time()}
        ingest(settings)  # a newer alert invalidates an in-flight check
    with connected._write(settings) as db:
        current = connected._get(db, KEY)
        if not current or current["updated"] != body.updated:
            raise HTTPException(409, "Reload incident")
        current["incident"].update(diagnosis=diagnosis, revision=revision, proof=proof)
        current["status"] = "done" if proof and proof["success"] else "open"
        return connected._save(db, current)
