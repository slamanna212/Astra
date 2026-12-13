"""Process-local Astra turn leases for Hermes browser-use, not a remote code API."""

import asyncio
import functools
import hashlib
import importlib.util
import json
import re
import sys
import threading
import time
from collections import deque
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from uuid import uuid4

_lock = threading.RLock()
_active = {}
_history = deque(maxlen=100)


def _runtime():
    from tools import browser_use_cli

    return browser_use_cli


def _cleanup(key):
    from tools.browser_tool import cleanup_browser

    cleanup_browser(key)


@functools.lru_cache(maxsize=2)
def _module(file):
    from hermes_constants import get_default_hermes_root

    path = Path(get_default_hermes_root()) / "plugins/hermes-browser-stream" / file
    spec = importlib.util.spec_from_file_location("astra_stream_" + path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _plugin():
    with suppress(Exception):
        plugin = sys.modules.get("cadu_browser_integration")
        if not plugin:
            plugin = sys.modules.setdefault("cadu_browser_integration", _module("integration.py"))
        if plugin.install():
            return plugin
    return None


@dataclass
class Lease:
    home: Path
    session: str
    turn: str
    id: str = field(default_factory=lambda: uuid4().hex)
    steps: int = 0
    state: str = "ready"
    started: float = 0
    names: dict = field(default_factory=dict)
    current: str = ""
    busy: threading.Lock = field(default_factory=threading.Lock)
    viewing: threading.Lock = field(default_factory=threading.Lock)
    ended: bool = False
    events: deque = field(default_factory=lambda: deque(maxlen=12))

    def snapshot(self):
        return {
            "id": self.id,
            "turn_id": self.turn,
            "session_id": self.session,
            "state": self.state,
            "steps": self.steps,
            "started": self.started,
            "active": not self.ended,
            "events": list(self.events),
        }

    def close(self, name):
        try:
            _cleanup(self.names[name])
        except Exception:
            self.state = "cleanup failed"
        else:
            del self.names[name]


def list_activity(home):
    with _lock:
        return [v.snapshot() for v in _active.values() if v.home == home and v.steps] + [
            row for path, row in reversed(_history) if path == home
        ]


def lookup(home, identifier):
    with _lock:
        return next((v for v in _active.values() if v.home == home and v.id == identifier), None)


def classify(raw):
    try:
        result = json.loads(raw) if isinstance(raw, str) else raw
        text = str(result.get("error") or result.get("stderr") or result.get("output") or "")[
            :16000
        ].lower()
        if not result.get("success"):
            if re.search(r"timed out|timeout|deadline", text):
                return "timeout"
            if re.search(
                r"disconnected|target closed|stale tab|no such target|browser closed", text
            ):
                return "disconnected"
            return "failed"
        if re.search(
            r"captcha|two.factor|one.time code|approve on|verification code|passkey", text
        ):
            return "handoff"
        if re.search(r"sign.in|log.in|login|password", text):
            return "login required"
        return "ready"
    except (ValueError, AttributeError):
        return "failed"


def _step(lease, runtime, original, code, session, timeout_s, task_id, local):
    if not lease.busy.acquire(False):
        return json.dumps({"error": "Another browser step is running. Wait for it to finish."})
    try:
        if lease.ended:
            return json.dumps({"error": "Browser task ended."})
        if not isinstance(session, str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{0,64}", session):
            return json.dumps({"error": "Invalid browser session."})
        try:
            timeout = min(45, max(5, int(timeout_s)))
        except (TypeError, ValueError, OverflowError):
            timeout = 30
        name = lease.id[:20] + "-" + hashlib.sha256(session.encode()).hexdigest()[:16]
        if len(lease.names) >= 6 and name not in lease.names:
            return json.dumps({"error": "Browser task session limit reached."})
        lease.names[name] = runtime._backend_cache_key(task_id, name)
        lease.current = name
        lease.steps += 1
        lease.started = time.time()
        lease.state = "running"
        plugin = _plugin()
        fields = {"tool_name": "browser_exec", "task_id": task_id, "session_id": lease.session}
        if plugin:
            with suppress(Exception):
                plugin.before_tool(**fields, args={})
        try:
            raw = original(code=code, session=name, timeout_s=timeout, task_id=task_id, local=local)
            lease.state = classify(raw)
        except Exception:
            lease.state = "failed"
            raw = json.dumps({"error": "Browser step failed. Inspect the page before continuing."})
        finally:
            if plugin:
                with suppress(Exception):
                    plugin.after_tool(**fields)
        with _lock:
            lease.events.append(
                {
                    "step": lease.steps,
                    "state": lease.state,
                    "ms": max(0, int((time.time() - lease.started) * 1000)),
                }
            )
        if lease.state in ("timeout", "disconnected"):
            lease.current = ""
            lease.close(name)
            return json.dumps(
                {
                    "error": "Browser interrupted. Check whether the action succeeded before retrying. Start a new tab; never replay a submission automatically."
                }
            )
        return raw
    finally:
        lease.busy.release()


def _install(runtime):
    original = runtime.browser_exec
    if getattr(original, "_astra_scoped", False):
        return

    @functools.wraps(original)
    def scoped(code, session="", timeout_s=300, task_id=None, local=False):
        with _lock:
            lease = _active.get(task_id)
        if lease is None:
            return original(
                code=code, session=session, timeout_s=timeout_s, task_id=task_id, local=local
            )
        return _step(lease, runtime, original, code, session, timeout_s, task_id, local)

    scoped._astra_scoped = True
    runtime.browser_exec = scoped


@contextmanager
def browser_turn(home, turn):
    """Wrap run_conversation in the profile worker; its task_id is the session ID."""
    try:
        runtime = _runtime()
    except ImportError:
        yield
        return
    lease = Lease(home, turn.session_id, turn.turn_id)
    with _lock:
        _install(runtime)
        if lease.session in _active:
            raise RuntimeError("Duplicate browser task")
        _active[lease.session] = lease
    try:
        yield
    finally:
        with _lock:
            lease.ended = True
            _active.pop(lease.session, None)
        with lease.busy:
            for name in list(lease.names):
                lease.close(name)
        if lease.steps:
            with _lock:
                _history.append((home, lease.snapshot()))


_PRIVATE = re.compile(
    r"password|passcode|secret|credential|authorization|token|cookie|bearer|api.?key|"
    r"private.?key|otp|://|localhost|127\.0\.0\.1|devtools|[\w-]{24,}|\d{6,}",
    re.I,
)


def safe_rows(rows):
    return [
        row
        for row in rows[:50]
        if row
        and len(row) <= 12
        and all(
            isinstance(cell, str) and len(cell) <= 160 and not _PRIVATE.search(cell) for cell in row
        )
    ]


# A fixed read-only isolated-world projection. No scripts, selectors or target IDs
# from HTTP. Never capture pixels, inputs, URLs or arbitrary page text for preview.
_VIEW = r"""(() => {
  if (document.visibilityState !== 'visible') return null;
  if (document.querySelector('input[type=password], [autocomplete=one-time-code], [autocomplete^=cc-]') ||
      /password|verification code|captcha|passkey|api key|secret|token|credential/i.test(document.body.innerText.slice(0,50000)))
    return {blocked:true};
  const boxes=[], rows=[];
  for (const e of document.querySelectorAll('h1,h2,h3,p,button,img,table,a,li,video')) {
    const r=e.getBoundingClientRect();
    if (r.bottom<0 || r.top>innerHeight || !r.width || !r.height) continue;
    boxes.push([r.x/innerWidth,r.y/innerHeight,r.width/innerWidth,r.height/innerHeight,
                e.matches('button,a') ? 1 : e.matches('img,video,table') ? 2 : 0]);
    if (boxes.length===180) break;
  }
  if (TABLE) for (const tr of document.querySelectorAll('table tr')) {
    if (!tr.checkVisibility({visibilityProperty:true,opacityProperty:true}) ||
        tr.querySelector('input,select,textarea,[contenteditable]') || tr.cells.length>12) continue;
    rows.push(Array.from(tr.cells,c=>c.checkVisibility() ? c.innerText.trim().slice(0,160) : ''));
    if (rows.length===50) break;
  }
  return {boxes,rows};
})()"""


def _endpoint(lease):
    plugin = sys.modules.get("cadu_browser_integration")
    if not plugin or not lease.current or lease.ended:
        return None
    root, profile = plugin._scope()
    expected = root if profile == "default" else root / "profiles" / profile
    if expected.resolve() != lease.home.resolve():
        return None
    with plugin._lock:
        matches = [
            r
            for r in plugin._records.values()
            if r["profile"] == profile
            and r["task_id"] == r["session_id"] == lease.session
            and r["name"] == lease.current
            and r.get("status") != "ended"
        ]
        if len(matches) == 1:
            return matches[0]["endpoint"]
    return None


async def observe(lease, table):
    if not lease.viewing.acquire(False):
        return None
    try:
        async with asyncio.timeout(5):
            endpoint = _endpoint(lease)
            if not endpoint or lease.state in ("login required", "handoff"):
                return None
            client = _module("dashboard/broker.py").CDP()
            try:
                await client.connect(endpoint)
                targets = (await client.call("Target.getTargets"))["targetInfos"]
                for target in targets[:16]:
                    if target["type"] != "page" or not target["url"].startswith(
                        ("http://", "https://")
                    ):
                        continue
                    attached = await client.call(
                        "Target.attachToTarget", {"targetId": target["targetId"], "flatten": True}
                    )
                    sid = attached["sessionId"]
                    tree = await client.call("Page.getFrameTree", {}, sid)
                    world = await client.call(
                        "Page.createIsolatedWorld",
                        {"frameId": tree["frameTree"]["frame"]["id"]},
                        sid,
                    )
                    result = await client.call(
                        "Runtime.evaluate",
                        {
                            "expression": _VIEW.replace("TABLE", "true" if table else "false"),
                            "contextId": world["executionContextId"],
                            "returnByValue": True,
                            "timeout": 800,
                        },
                        sid,
                    )
                    data = result["result"].get("value")
                    if not data:
                        continue
                    if data.get("blocked") or _endpoint(lease) != endpoint:
                        return None
                    if table:
                        return {"rows": safe_rows(data["rows"])}
                    return {"boxes": [[float(x) for x in box] for box in data["boxes"][:180]]}
            finally:
                await asyncio.wait_for(client.close(), 1.5)
    except Exception:
        return None
    finally:
        lease.viewing.release()
    return None
