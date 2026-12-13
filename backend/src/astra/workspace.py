"""Display-only tool. The tool result itself is the history record, including in Work."""

import json

KINDS = ["plan", "tracker", "decision", "comparison", "chart", "diagram", "table", "report", "project", "checkpoint", "incident", "deployment", "review", "sources"]


def present(args, *, worker=False):
    kinds = KINDS if worker else [*KINDS, "memory"]
    error = json.dumps(
        {
            "error": "Use a short title and 1-60 uniform rows of plain text under 4000 characters total."
        }
    )
    if (
        not isinstance(args, dict)
        or set(args) != {"title", "kind", "rows"}
        or args["kind"] not in kinds
    ):
        return error
    rows = args["rows"]
    if not isinstance(args["title"], str) or not 0 < len(args["title"].strip()) <= 120:
        return error
    if not isinstance(rows, list) or not 1 <= len(rows) <= 60:
        return error
    for row in rows:
        if not isinstance(row, dict) or not 1 <= len(row) <= 12 or row.keys() != rows[0].keys():
            return error
        if not all(
            isinstance(k, str) and k.strip() and len(k) <= 60 and isinstance(v, str)
            for k, v in row.items()
        ):
            return error
    result = json.dumps({"astra_workspace": 1, **args}, ensure_ascii=False, separators=(",", ":"))
    return result if len(result) <= 4000 else error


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
            "description": "Show an interactive Astra card instead of long Markdown. Display ONLY, no actions or approval. Use plan for selectable scope, tracker with Status, decision with Question and Options separated by |, chart with label then numeric text, diagram with From and To. Include evidence URLs/revisions for claims. Never include secrets. Under 4000 characters JSON.",
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": ["kind", "title", "rows"],
                "properties": {
                    "kind": {"type": "string", "enum": KINDS if worker else [*KINDS, "memory"]},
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
