import json

import pytest


from astra.workspace import present


EXAMPLES = {
    "plan": {"Step": "Prepare", "Status": "open"},
    "tracker": {"Item": "Check", "Status": "in progress", "ItemId": "abc:1"},
    "decision": {"Question": "When?", "Options": "Now|Later"},
    "deployment": {"Name": "api", "Namespace": "dev", "Health": "Healthy", "Sync": "Synced", "Restarts": "0"},
    "incident": {"Severity": "warning", "Alert": "Load", "Detail": "High"},
    "tests": {"Result": "passed", "Count": "2"},
    "diagram": {"From": "api", "To": "db"},
    "sources": {"Title": "Docs", "URL": "https://example.org"},
    "review": {
        "Repo": "org/api", "Title": "Fix", "Head": "fix", "Base": "main",
        "Additions": "1", "Deletions": "0", "Files": "1", "URL": "https://example.org/pr/1",
    },
    "opentodo": {"Title": "File", "Due": "2024-02-29"},
    "home_assistant": {"Name": "Lamp", "State": "off"},
    "memory": {"Memory": "Prefers tea"},
}


def card(kind, *rows):
    return json.loads(present({"kind": kind, "title": "Example", "rows": list(rows)}))


@pytest.mark.parametrize("kind,row", EXAMPLES.items())
def test_required_columns(kind, row):
    assert card(kind, row)["rows"] == [row]
    for field in row.keys() - {"ItemId"}:
        missing = {**row, "Extra": "ok"}
        del missing[field]
        for result in (card(kind, missing), card(kind, row, {**row, field: "  "})):
            assert "error" in result and kind in result["error"] and field in result["error"]


@pytest.mark.parametrize("kind", ["table", "report", "checkpoint", "project"])
def test_flexible_columns(kind):
    row = {"Status": "custom", "Count": "unknown", "Notes": ""}
    assert card(kind, row)["rows"] == [row]


@pytest.mark.parametrize("kind,field,value,hint", [
    ("plan", "Status", "later", "open"),
    ("tracker", "Status", "blocked", "in progress"),
    ("deployment", "Health", "ok", "Healthy"),
    ("deployment", "Sync", "no", "Synced"),
    ("deployment", "Restarts", "-1", "integer"),
    ("tests", "Result", "ok", "passed"),
    ("tests", "Count", "1.2", "integer"),
    ("incident", "Severity", "high", "critical"),
    ("review", "Additions", "many", "integer"),
    ("review", "Deletions", "-2", "integer"),
    ("review", "Files", "3.5", "integer"),
    ("review", "URL", "https://", "https"),
    ("sources", "URL", "javascript:alert(1)", "https"),
    ("sources", "URL", "https://[", "https"),
    ("sources", "URL", "https://example.org:bad", "https"),
    ("decision", "Options", "Yes| ", "|"),
    ("decision", "Options", "Yes,No", "|"),
    ("opentodo", "Due", "2025-02-29", "YYYY-MM-DD"),
    ("opentodo", "Due", "20250302", "YYYY-MM-DD"),
])
def test_value_error_names_row_column_and_fix(kind, field, value, hint):
    row = EXAMPLES[kind]
    result = card(kind, row, {**row, field: value})
    assert "error" in result
    assert all(part in result["error"] for part in (kind, "row 2", field, hint))


@pytest.mark.parametrize("kind", ["chart", "comparison"])
def test_metrics_follow_first_row_column_order(kind):
    row = {"Name": "A", "Price": "-1.2", "Time": "0"}
    other = {"Time": "1e3", "Name": "B", "Price": "2"}
    assert card(kind, row, other)["rows"] == [row, other]
    assert "numeric" in card(kind, {"Name": "A"})["error"]
    assert "Name" in card(kind, {**row, "Name": " "})["error"]
    for bad in ("fast", "", "nan", "1e999", "1_000"):
        error = card(kind, row, {**other, "Time": bad})["error"]
        assert all(part in error for part in (kind, "row 2", "Time", "numeric"))


def test_mismatched_columns_identify_missing_field():
    error = card("plan", EXAMPLES["plan"], {"Step": "Finish"})["error"]
    assert "plan row 2" in error and "Status" in error


def test_workspace_is_render_only():
    from astra.workspace import present

    data = {"kind": "plan", "title": "Astra", "rows": [{"Step": "Check kube", "Status": "open", "Risk": "Low"}]}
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
            tools["handler"]({"kind": "memory", "title": "Memory", "rows": [{"Memory": "ok"}]})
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
