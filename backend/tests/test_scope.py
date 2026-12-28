import json
import weakref
from types import SimpleNamespace as NS

import pytest

from astra.scope import Scope, guard_class


class Agent:
    def _execute_tool_calls(self, reply, messages, *args):
        messages.append({"role": "tool", "content": "ran"})

    def _dispatch_delegate_task(self, args):
        return args


def call(agent, name, **args):
    results = []
    fn = NS(name=name, arguments=json.dumps(args))
    agent._execute_tool_calls(NS(tool_calls=[NS(function=fn, id="t")]), results, "session", 0)
    return results[0]["content"]


@pytest.mark.parametrize(
    "name", ["terminal", "execute_code", "patch", "tool_call", "browser_exec", "write_file"]
)
def test_revision_blocks_even_child(tmp_path, name):
    guard_class(Agent)
    parent = Agent()
    parent.astra_scope = Scope(
        tmp_path, "s", "Create a PR for A8. Give me an updated list based on this feedback"
    )
    child = Agent()
    child._delegate_parent_ref = weakref.ref(parent)
    for agent in (parent, child):
        assert "read-only" in call(agent, name)
        assert call(agent, "read_file") == "ran"
    other = Agent()
    other.astra_scope = Scope(tmp_path, "other", "Build the updates now")
    assert call(other, "terminal") == "ran"
    assert "read-only" in call(parent, "terminal")


def test_durable_identity(tmp_path):
    guard_class(Agent)
    a = Agent()
    scope = a.astra_scope = Scope(tmp_path, "s", "Research improvements")
    scope.remember("A8", "Sizes", "source:4")
    scope.remember("A2", "Counts", "source:9")
    a.astra_scope = Scope(tmp_path, "s", "Drop A2; give me a revised list")
    ctx = a._dispatch_delegate_task({"tasks": [{"goal": "audit"}]})["tasks"][0]["context"]
    assert all(x in ctx for x in ("A8", "Sizes", "source:4", "declined"))
    for key, label in [("A8", "Restocks"), ("A2", "Counts"), ("A9", "Counts")]:
        assert "error" in call(
            a, "present_workspace", kind="plan", rows=[{"ItemId": key, "Step": label}]
        )
    assert not Scope(tmp_path, "different", "research").items
    a.astra_scope = Scope(tmp_path, "s", "Build the selected items now")
    assert call(a, "terminal") == "ran"
    a.astra_scope.restrict("stop coding")
    assert "read-only" in call(a, "terminal")


def test_notification_cannot_reauthorize_or_clear_rejections(tmp_path):
    s = Scope(tmp_path, "s", "Research feature gaps")
    s.remember("A2", "Counts", "fixture", "declined")
    s = Scope(tmp_path, "s", "Implement the work. Reinstate A2", notification=True)
    assert s.research and not s.state["write"]
    assert s.items["A2"]["decision"] == "declined"


def test_proof(tmp_path):
    s = Scope(tmp_path, "session", "Recommend product improvements")
    row = {
        "ItemId": "A8",
        "Step": "Sizes",
        "Status": "open",
        "Source": "catalog sizes",
        "Identity": "sku size key",
        "Coverage": "85 of 100",
        "Existing": "chips max 2g",
    }
    card = {"kind": "plan", "title": "Ideas", "rows": [row]}
    assert s.check("present_workspace", card)
    s.observe("read_file", "catalog sizes: sku size key; 85 of 100; chips max 2g")
    assert not s.check("present_workspace", card)
    s.receipt(json.dumps({"astra_workspace": 1, **card}))
    assert "85 of 100" in s.context()
    assert s.check("present_workspace", {**card, "rows": [{**row, "ItemId": "A9"}]})
    assert "withheld" in s.screen("1. A8 — Other feature")
    assert "withheld" in s.screen("1. A9 — Unsupported")
    s.observe("delegate_task", "A8: unsupported; missing size key")
    assert s.check("present_workspace", card)
    row["Resolution"] = "sku size key"
    assert s.check("present_workspace", card)
    s.observe("web_extract", "verified sku size key on current catalog")
    row["Resolution"] = "verified sku size key on current catalog"
    assert not s.check("present_workspace", card)


def test_notify_drops_old_grant(tmp_path):
    Scope(tmp_path, "s", "Build this")
    assert not Scope(tmp_path, "s", "Build this", notification=True).state["write"]


def test_workers_cannot_inherit_newer_grants(tmp_path):
    guard_class(Agent)
    parent = Agent()
    parent.astra_scope = Scope(tmp_path, "s", "Research options")
    child = Agent()
    child._delegate_parent_ref = weakref.ref(parent)
    child._delegate_depth = 1
    assert "read-only" in call(child, "terminal")
    parent.astra_scope = Scope(tmp_path, "s", "Build it")
    assert "read-only" in call(child, "terminal")
    orphan = Agent()
    orphan._delegate_depth = 1
    with pytest.raises(RuntimeError):
        call(orphan, "terminal")


def test_failed_card_does_not_change_state(tmp_path):
    guard_class(Agent)
    a = Agent()
    a.astra_scope = Scope(tmp_path, "s", "Build it")
    call(a, "present_workspace", kind="plan", rows=[{"ItemId": "A8", "Step": "Sizes"}])
    assert not a.astra_scope.items
