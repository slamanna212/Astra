"""Display-only tool. The tool result itself is the history record, including in Work."""

import json

from .workspace_validation import row_error

CARD_POLICY = (
    "In Astra, use tool_describe then tool_call for present_workspace without waiting to be asked: "
    "plan for proposed steps, tracker or table for multi-item status, comparison or chart for "
    "measured numbers only (never invent scores). Keep simple answers in prose. Don't repeat rows in Markdown. "
    "For submitted selections, call present_workspace (kind=tracker) to update progress with "
    "Item, Status, ItemId copied exactly from user-selected rows. Display only; never infer release authority. "
    "Follow the user's repository delivery preferences for typed requests, selections and handoffs alike. "
    "When a PR is expected, local code is not completion: verify the PR on GitHub, record its URL "
    "(PR) and full head SHA (SHA) on the relevant tracker rows, load the matching Astra Review diff "
    "and show a review card. Report blockers explicitly. Never infer merge or deployment from PR creation."
)

# Every kind and the columns its card reads. The frontend keeps the same list in
# frontend/src/pages/chats/workspace/cards.ts (WORKSPACE_KINDS); tests/test_workspace.py fails if
# the two drift. "memory" is added for the default bot only.
GUIDE = {
    "plan": "proposed steps the user can pick. Step, Status (done | in progress | open), optional Detail",
    "tracker": "progress on work in flight. Item, Status (done | in progress | open), optional Detail; include exact ItemId for submitted selections. For development attach per-item Diff, Tests, Blockers, External, PR URL (column PR), full commit SHA (column SHA) when evidenced",
    "decision": "questions the user must answer before you go on. Question, Options (choices separated by |)",
    "deployment": "apps or services and their health. Name, Namespace, Health (Healthy | Degraded | Progressing | Missing), Sync (Synced | OutOfSync), Restarts",
    "incident": "alerts or problems. Severity (critical | warning | info), Alert, Detail, optional Since",
    "tests": "test-run totals. Result (passed | failed | skipped), Count",
    "chart": "numbers to compare. first column is the label, then one or more numeric columns (each is a switchable metric)",
    "comparison": "options compared on measured criteria only. first column is the option, then one numeric column per criterion",
    "diagram": "connections. From, To",
    "sources": "evidence you used. Title, URL, optional Provider, Stage",
    "review": "a pull request for the user to review. Repo, Title, Head, Base, Additions, Deletions, Files, optional Summary (points separated by |), URL",
    "opentodo": "tasks with due dates. Title, Due (YYYY-MM-DD), optional Priority, Status",
    "home_assistant": "device states. Name, State, optional Unit, Entity",
    "table": "anything else, as a sortable table. any columns",
    "report": "findings to read and challenge. any columns; opens as a document",
    "project": "a project overview. any columns; opens as a document",
    "checkpoint": "where work stopped and what to reconcile. any columns; opens as a document",
}
MEMORY_GUIDE = {"memory": "what you remember about the user. Memory, optional Source"}
KINDS = list(GUIDE)


def describe(worker: bool) -> str:
    guide = GUIDE if worker else {**GUIDE, **MEMORY_GUIDE}
    kinds = "\n".join(f"- {kind}: {text}." for kind, text in guide.items())
    return (
        "Show structured results as an interactive Astra card instead of a long Markdown list or table. "
        "Use it whenever you report the status of several things, propose steps, need the user to choose, "
        "or show numbers. Display only: it performs no action and approves nothing; follow-ups the user "
        "picks come back to you as a drafted message. Rows: 1-60, every row with the same column names, "
        "plain-text values (write numbers as text), under 4000 characters of JSON in total. Use the column "
        "names below exactly so the card can lay them out. Include evidence URLs or revisions for claims. "
        "Never include secrets.\nKinds and their columns:\n" + kinds
    )


def _error(reason: str) -> str:
    return json.dumps({"error": reason})


def present(args, *, worker=False):
    """Validate a card and return it as the tool result, or an error that says what to fix."""
    kinds = KINDS if worker else [*KINDS, "memory"]
    if not isinstance(args, dict) or set(args) != {"title", "kind", "rows"}:
        return _error("Send exactly three fields: kind, title and rows.")
    if args["kind"] not in kinds:
        return _error(f"Unknown kind {str(args['kind'])[:40]!r}. Use one of: {', '.join(kinds)}.")
    if not isinstance(args["title"], str) or not 0 < len(args["title"].strip()) <= 120:
        return _error("Use a title of 1-120 characters.")
    rows = args["rows"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 60:
        return _error("Send 1-60 rows.")
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict) or not 1 <= len(row) <= 12:
            return _error("Each row must be an object with 1-12 columns.")
        if row.keys() != rows[0].keys():
            return _error(
                f"{args['kind']} row {index}: use the same column names as the first row: "
                f"{', '.join(rows[0])}."
            )
        if not all(
            isinstance(k, str) and k.strip() and len(k) <= 60 and isinstance(v, str)
            for k, v in row.items()
        ):
            return _error("Column names must be short text and every value must be a string (write numbers as text).")
    if reason := row_error(args["kind"], rows):
        return _error(reason)
    result = json.dumps({"astra_workspace": 1, **args}, ensure_ascii=False, separators=(",", ":"))
    if len(result) > 4000:
        return _error(f"The card is {len(result)} characters; keep it under 4000 (fewer rows or shorter values).")
    return result


def install_workspace(*, worker, registry=None):
    if registry is None:
        from model_tools import registry
    name = "present_workspace"
    registry.register(
        name=name,
        toolset="terminal",
        check_fn=lambda: True,
        override=True,
        handler=lambda args, **kw: present(args, worker=worker),
        schema={
            "name": name,
            "description": describe(worker),
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": ["kind", "title", "rows"],
                "properties": {
                    "kind": {
                        "type": "string",
                        "enum": KINDS if worker else [*KINDS, "memory"],
                        "description": "Which card to show; see the column list for each kind.",
                    },
                    "title": {"type": "string"},
                    "rows": {
                        "type": "array",
                        "items": {"type": "object", "additionalProperties": {"type": "string"}},
                        "description": "Rows with identical column names and string values.",
                    },
                },
            },
        },
    )
