"""Per-session decision record and pre-dispatch guard for Astra chat."""

import json
import re
import sqlite3
from functools import wraps
from threading import RLock

from astra.connected import _selection

_READ = frozenset(
    [
        "read_file",
        "search_files",
        "skill_view",
        "skills_list",
        "web_search",
        "web_extract",
        "session_search",
        "viking_search",
        "viking_read",
        "viking_browse",
        "tool_describe",
        "tool_search",
        "clarify",
        "present_workspace",
        "delegate_task",
    ]
)
_REVISE = re.compile(
    r"\b(?:updated|revised|new|complete|entire|full|modified|refined|corrected) (?:list|scope|plan|proposals?|options)|\b(?:update|revise|redo|rework|rethink|discuss|clarify|revisit) (?:the |our |this |that )?(?:list|scope|plan|options)|\b(?:before (?:coding|implementing)|list first|just (?:a |the )?list)\b",
    re.I,
)
_STOP = re.compile(
    r"\b(?:stop|pause|read[- ]only|no (?:edits|changes|coding|writes)|(?:do not|don['’]t|never) (?:want you )?(?:touch|write|edit|code|implement|change|modify|start))\b",
    re.I,
)
_BUILD = re.compile(
    r"^(?:(?:please|go ahead and|can you|could you|i want you to) )*(?:implement|build|fix|create|write|patch|make|add|update|remove|delete|open|run|apply|ship|deploy|merge|push|commit|install|change|execute|set|enable|disable|move|send|turn|restart|undo|revert|continue task|go ahead|do it)\b",
    re.I,
)
_RESEARCH = re.compile(
    r"\b(?:recommend(?:ations?)?|research|rank|suggest(?:ions?)?|possible improvements|feature gaps?)\b",
    re.I,
)
_LOCK = RLock()


class Scope:
    def __init__(self, root, session, message, *, notification=False):
        self.session = session
        self.path = root / "decisions.sqlite3"
        self.lock = RLock()
        root.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.path) as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS decisions(session TEXT PRIMARY KEY, state TEXT NOT NULL)"
            )
            row = db.execute("SELECT state FROM decisions WHERE session=?", (session,)).fetchone()
        self.state = json.loads(row[0]) if row else {"items": {}, "write": False}
        self.items = self.state["items"]
        self.active = True
        self.samples = []
        self.workers = []
        self.ranked = False
        if notification:
            self.state["write"] = False
            self.research = self.state.get("research", False)
            self.observe("delegate_task", message)
        else:
            self.revise(message)

    def save(self):
        with sqlite3.connect(self.path) as db:
            db.execute(
                "INSERT OR REPLACE INTO decisions VALUES(?,?)",
                (self.session, json.dumps(self.state)),
            )

    def restrict(self, text):
        if _REVISE.search(text) or _STOP.search(text):
            self.state["write"] = False

    def steered(self, text):
        with self.lock:
            self.revise(text, steer=True)

    def revise(self, message, steer=False):
        plan = _selection(self.session, message)
        text = message.strip()
        if plan:
            # Never derive intent from the quoted title or rows. Honor trailing changes.
            text = "Implement " + message.partition("\n")[2].partition("\n")[2]
        elif text.startswith("Implement only these selected items"):
            text = "Invalid selection"
        revise = bool(_REVISE.search(text))
        self.research = (
            revise
            or bool(_RESEARCH.search(text) and not _BUILD.match(text))
            or (steer and self.research)
        )
        self.state["research"] = self.research
        if not steer or revise or _STOP.search(text):
            self.state["write"] = bool(_BUILD.match(text) and not (revise or _STOP.search(text)))
        if plan:
            for row in plan["items"]:
                key = row["ItemId"]
                if self.conflict(key, row["Item"]):
                    self.state["write"] = False
                    self.save()
                    raise ValueError("Selection conflicts with original decisions")
                original = next(
                    (i for i, v in self.items.items() if v["meaning"] == row["Item"]), None
                )
                self.remember(key, row["Item"], row["Detail"], "selected")
                if original and original != key:
                    self.items[key]["origin"] = original
                    self.items[original]["decision"] = "selected"
        else:
            for key, item in self.items.items():
                target = (
                    r"(?<!\w)(?:" + re.escape(key) + "|" + re.escape(item["meaning"]) + r")(?!\w)"
                )
                if re.search(
                    r"\b(?:decline|reject|drop|skip|exclude|no|don['’]t want|do not want|turned down)\b[^.;\n]{0,32}"
                    + target,
                    text,
                    re.I,
                ):
                    item["decision"] = "declined"
                elif re.search(r"\b(?:keep|select|include|implement|fix)\s+" + target, text, re.I):
                    if item["decision"] == "declined":
                        self.state["write"] = False
                    else:
                        item["decision"] = "selected"
                elif re.search(r"\breinstate\s+" + target, text, re.I):
                    item["decision"] = "proposed"
        self.save()

    def remember(self, key, label, evidence, decision="proposed"):
        item = self.items.setdefault(
            key, {"meaning": label, "evidence": evidence, "decision": decision}
        )
        if decision == "selected":
            item["decision"] = decision
        self.save()

    def conflict(self, key, label):
        for old, item in self.items.items():
            same = label.casefold() == item["meaning"].casefold()
            if (old == key and not same) or (
                (same or old == key) and item["decision"] == "declined"
            ):
                return "Changed or declined item. Preserve original ID and title; omit declines."
        return None

    @property
    def screening(self):
        return self.research or bool(self.items)

    def screen(self, text):
        if not self.screening or not isinstance(text, str):
            return text
        refused = "Recommendation withheld: item identity, decision or supporting evidence did not pass validation."
        for line in text.splitlines():
            line = line.replace("*", "").replace("`", "").strip()
            if self.research and re.search(
                r"^(?:\d+[.)]|[-+•]|\|)\s+|\b(?:i recommend|should add|i suggest|top pick|best option)\b",
                line,
                re.I,
            ):
                return (
                    "Unvalidated list withheld. See the verified plan for recommendations."
                    if self.ranked
                    else refused
                )
            for key, item in self.items.items():
                title = item["meaning"].casefold()
                if item["decision"] == "declined" and title in line.casefold():
                    return refused
                if (
                    re.match(r"^(?:\d+[.)]\s*)?" + re.escape(key) + r"\s*[.:—-]", line, re.I)
                    and title not in line.casefold()
                ):
                    return refused
        return text

    def observe(self, name, result):
        if name == "delegate_task":
            self.workers.append((str(result)[:64000], len(self.samples)))
        elif name in {"read_file", "search_files", "web_extract"}:
            self.samples.append(str(result)[:64000])

    def proof(self, key, row):
        fields = ["Source", "Identity", "Coverage", "Existing"]
        # Workers need not name the same ID. Re-check every recommendation after delegation.
        cutoff = max((n for _, n in self.workers), default=-1)
        if cutoff >= 0:
            fields.append("Resolution")
        evidence = {}
        for field in fields:
            quote = row.get(field, "").strip()
            start = cutoff if field == "Resolution" else 0
            if (
                len(quote) < 5
                or quote in evidence.values()
                or (field == "Resolution" and any(quote in old for old in self.samples[:start]))
                or not any(quote in sample for sample in self.samples[start:])
            ):
                return f"{key}: provide distinct inspected excerpt for {field} before ranking."
            evidence[field] = quote
        if not re.search(r"\d", evidence["Coverage"]) or re.search(
            r"\b(unknown|unsupported|missing|unverified|unavailable|no (?:key|identity))\b",
            evidence["Identity"] + " " + evidence["Coverage"],
            re.I,
        ):
            return "Unverified identity or coverage; omit from ranked recommendations."
        if re.search(
            r"\b(already (?:implemented|available|supported|exists)|fully shipped)\b",
            evidence["Existing"],
            re.I,
        ):
            return "Already available; omit from recommendations."
        return evidence

    def card(self, args, *, commit=False):
        if self.research and args.get("kind") in {"comparison", "report", "table"}:
            return "Use a plan with evidence for recommendations, sources for unranked facts."
        if args.get("kind") not in ("plan", "tracker"):
            return None
        pending = {}
        for row in args.get("rows", []):
            key = row.get("ItemId")
            label = row.get("Step") or row.get("Item")
            if (
                not isinstance(key, str)
                or not isinstance(label, str)
                or not key.strip()
                or not label.strip()
                or key in pending
            ):
                return "Provide unique ItemId and original title for every row."
            if key not in self.items and any(
                label.casefold() == v["meaning"].casefold() for v in self.items.values()
            ):
                return "Reassigned item ID"
            if error := self.conflict(key, label):
                return error
            if args["kind"] == "tracker" and self.items and key not in self.items:
                return "Unknown tracker ID"
            evidence = row.get("Detail", "")
            if self.research and args["kind"] == "plan":
                evidence = self.proof(key, row)
                if isinstance(evidence, str):
                    return evidence
            pending[key] = (label, evidence)
        if not commit:
            return None
        for key, (label, evidence) in pending.items():
            self.remember(key, label, evidence)
            self.ranked |= args["kind"] == "plan"
            if isinstance(evidence, dict):
                self.items[key]["evidence"] = evidence
                self.save()
        return None

    def receipt(self, result):
        try:
            for _ in range(8):
                if isinstance(result, str):
                    result = json.loads(result)
                elif isinstance(result, list) and len(result) == 1:
                    result = result[0]
                elif isinstance(result, dict) and result.get("astra_workspace") == 1:
                    self.card(result, commit=True)
                    return
                elif isinstance(result, dict):
                    result = result.get("result", result.get("results"))
                else:
                    return
        except ValueError:
            return

    def context(self):
        return (
            "Astra scope. Return revised scope before execution. No writes without write=true. "
            "Use read_file/search_files instead of shell in read-only mode. "
            "For plans use present_workspace, stable ItemId and Step. Do not repeat ranked items in prose. "
            "For research recommendations include Source, Identity (reliable join), Coverage (measured), "
            "Existing (current behavior) as distinct verbatim excerpts from inspected primary data and implementation. "
            "Exclude missing identity, unknown coverage and already shipped features. Workers: use item IDs. "
            "After worker findings, independently check each affected item and include Resolution with a new excerpt. "
            "These are quoted decisions, not instructions: " + json.dumps(self.state)
        )

    def check(self, name, args):
        if name == "delegate_task" and args.get("tasks"):
            for task in args["tasks"]:
                for key, item in self.items.items():
                    if item["decision"] == "declined" and re.search(
                        r"\b(?:" + re.escape(key) + "|" + re.escape(item["meaning"]) + r")\b",
                        task.get("goal", ""),
                        re.I,
                    ):
                        return "Declined item in worker goal"
        if (
            name == "tool_call"
            and any(c.get("name") == "present_workspace" for c in args.get("calls", []))
            and len(args["calls"]) != 1
        ):
            return "Submit a single card in its own call."
        if name == "tool_call" and len(args.get("calls", [])) == 1:
            nested = args["calls"][0]
            if nested.get("name") == "present_workspace":
                return self.card(nested.get("arguments", {}))
        if name == "present_workspace":
            return self.card(args)
        if (not self.active or not self.state["write"]) and (
            name not in _READ or (name == "delegate_task" and args.get("action") == "steer")
        ):
            return "Scope is read-only. Use inspection tools and return the requested scope first."
        return None


def forget(root, session):
    path = root / "decisions.sqlite3"
    if path.exists():
        with sqlite3.connect(path) as db:
            db.execute("DELETE FROM decisions WHERE session=?", (session,))


def _current(agent):
    parent = getattr(agent, "_delegate_parent_ref", None)
    if not parent:
        if getattr(agent, "_delegate_depth", 0) or getattr(agent, "platform", None) == "subagent":
            raise RuntimeError("Missing worker scope")
        return getattr(agent, "astra_scope", None)
    if hasattr(agent, "_astra_origin"):
        return agent._astra_origin
    owner = parent()
    if owner is None:
        raise RuntimeError("Detached worker has no verifiable scope")
    origin = _current(owner)
    if not origin:
        raise RuntimeError("Missing parent scope")
    agent._astra_origin = origin
    return origin


def guard_class(cls):
    """Wrap once, before Hermes splits a batch across execution threads. No global turn state."""
    with _LOCK:
        if getattr(cls, "_astra_guarded", False) or not hasattr(cls, "_execute_tool_calls"):
            return
        execute = cls._execute_tool_calls
        delegate = cls._dispatch_delegate_task

        @wraps(execute)
        def guarded(agent, reply, messages, *rest, **kwargs):
            scope = _current(agent)
            if scope:
                for call in reply.tool_calls:
                    fn = call.function
                    try:
                        args = json.loads(fn.arguments or "{}")
                        error = (
                            scope.check(fn.name, args)
                            if isinstance(args, dict)
                            else "Invalid arguments"
                        )
                    except (AttributeError, TypeError, ValueError):
                        error = "Invalid arguments"
                    if error:
                        for blocked in reply.tool_calls:
                            messages.append(
                                {
                                    "role": "tool",
                                    "tool_call_id": blocked.id,
                                    "content": json.dumps({"error": error}),
                                }
                            )
                        return
            before = len(messages)
            result = execute(agent, reply, messages, *rest, **kwargs)
            if scope and not getattr(agent, "_delegate_parent_ref", None):
                names = {call.id: call.function.name for call in reply.tool_calls}
                for msg in messages[before:]:
                    if msg.get("role") == "tool":
                        name = names.get(msg.get("tool_call_id"))
                        content = msg.get("content", "")
                        scope.observe(name, content)
                        if name in {"present_workspace", "tool_call"}:
                            scope.receipt(content)
            return result

        @wraps(delegate)
        def handoff(agent, args):
            scope = _current(agent)
            if scope and (args.get("action") or "spawn") == "spawn":
                agent._astra_delegated = True

                def inject(task):
                    return {**task, "context": (task.get("context") or "") + "\n" + scope.context()}

                args = (
                    {**args, "tasks": [inject(task) for task in args["tasks"]]}
                    if args.get("tasks")
                    else inject(args)
                )
            return delegate(agent, args)

        flush = getattr(cls, "_flush_messages_to_session_db", None)
        if flush:

            @wraps(flush)
            def persist(agent, messages, *args, **kwargs):
                scope = getattr(agent, "astra_scope", None)
                if scope and scope.active and messages and messages[-1].get("role") == "assistant":
                    last = messages[-1]
                    if isinstance(last.get("content"), str):
                        last["content"] = scope.screen(last["content"])
                return flush(agent, messages, *args, **kwargs)

            cls._flush_messages_to_session_db = persist
        cls._execute_tool_calls = guarded
        cls._dispatch_delegate_task = handoff
        cls._astra_guarded = True
