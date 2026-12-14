import json

import pytest


def test_workspace_is_render_only():
    from astra.workspace import present

    data = {"kind": "plan", "title": "Astra", "rows": [{"Step": "Check kube", "Risk": "Low"}]}
    result = json.loads(present(data))
    assert result == {"astra_workspace": 1, **data}
    for bad in [
        {"action": "push"},
        {"kind": "script"},
        {"rows": [{"a": []}]},
        {"rows": [{"foo": "x" * 5000}]},
        {"rows": []},
        {"rows": [{"a": "1"}, {"b": "2"}]},
    ]:
        assert "error" in json.loads(present({**data, **bad}))


@pytest.mark.parametrize("worker", [True, False])
def test_register(worker):
    from astra.workspace import install_workspace

    tools = {}

    class Registry:
        def register(self, **kwargs):
            tools.update(kwargs)

    install_workspace(worker=worker, registry=Registry())
    assert tools["name"] == "present_workspace"
    assert ("memory" in tools["schema"]["parameters"]["properties"]["kind"]["enum"]) != worker
    assert (
        "error"
        in json.loads(
            tools["handler"]({"kind": "memory", "title": "Memory", "rows": [{"a": "ok"}]})
        )
    ) == worker


def test_kinds_match_the_frontend():
    """The card list the model is offered must be exactly the list the UI draws."""
    import re
    from pathlib import Path

    from astra.workspace import GUIDE, MEMORY_GUIDE

    cards = Path(__file__).resolve().parents[2] / "frontend/src/pages/chats/workspace/cards.ts"
    block = re.search(r"WORKSPACE_KINDS = \[(.*?)\] as const", cards.read_text(), re.S)
    assert block, "WORKSPACE_KINDS not found in cards.ts"
    assert re.findall(r"'([a-z_]+)'", block.group(1)) == [*GUIDE, *MEMORY_GUIDE]


def test_description_names_every_kind_and_its_columns():
    from astra.workspace import GUIDE, describe

    text = describe(worker=False)
    for kind in [*GUIDE, "memory"]:
        assert f"- {kind}:" in text
    assert "Health (Healthy | Degraded | Progressing | Missing)" in text
    assert "- memory:" not in describe(worker=True)


def test_errors_say_what_to_fix():
    from astra.workspace import present

    assert "Use one of" in json.loads(present({"kind": "nope", "title": "T", "rows": [{"a": "b"}]}))["error"]
    assert "same column names" in json.loads(present({"kind": "plan", "title": "T", "rows": [{"a": "1"}, {"b": "2"}]}))["error"]
