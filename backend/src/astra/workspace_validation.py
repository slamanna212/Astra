"""Kind-specific checks for structurally valid present_workspace rows."""

from datetime import date
from math import isfinite
from urllib.parse import urlsplit

_REQUIRED = {
    "plan": ("Step", "Status"),
    "tracker": ("Item", "Status"),
    "decision": ("Question", "Options"),
    "deployment": ("Name", "Namespace", "Health", "Sync", "Restarts"),
    "incident": ("Severity", "Alert", "Detail"),
    "tests": ("Result", "Count"),
    "diagram": ("From", "To"),
    "sources": ("Title", "URL"),
    "review": ("Repo", "Title", "Head", "Base", "Additions", "Deletions", "Files", "URL"),
    "opentodo": ("Title", "Due"),
    "home_assistant": ("Name", "State"),
    "memory": ("Memory",),
}


_CHOICES = {
    "Status": ("done", "in progress", "open"),
    "Health": ("Healthy", "Degraded", "Progressing", "Missing"),
    "Sync": ("Synced", "OutOfSync"),
    "Severity": ("critical", "warning", "info"),
    "Result": ("passed", "failed", "skipped"),
}


def _web_url(value: str) -> bool:
    try:
        url = urlsplit(value)
        return (
            url.scheme in {"http", "https"} and bool(url.hostname)
            and (url.port is None or url.port > 0)
            and not any(c.isspace() for c in value)
        )
    except ValueError:
        return False


def _value_error(name: str, value: str) -> str | None:
    if choices := _CHOICES.get(name):
        if value.lower() not in (choice.lower() for choice in choices):
            return f"use one of: {', '.join(choices)}"
    elif name in {"Count", "Restarts", "Additions", "Deletions", "Files"}:
        if not (value.isascii() and value.isdecimal()):
            return "use a non-negative integer"
    elif name == "URL" and not _web_url(value):
        return "use an absolute http:// or https:// URL"
    elif name == "Options":
        options = value.split("|")
        if len(options) < 2 or not all(option.strip() for option in options):
            return "provide at least two non-empty choices separated by |"
    elif name == "Due":
        try:
            if date.fromisoformat(value).isoformat() == value:
                return None
        except ValueError:
            pass
        return "use a valid date in YYYY-MM-DD format"
    return None


def row_error(kind: str, rows: list[dict[str, str]]) -> str | None:
    if kind in {"chart", "comparison"}:
        label, *metrics = rows[0]
        if not metrics:
            return f"{kind}: add at least one numeric column after the label."
        for index, row in enumerate(rows, 1):
            if not row[label].strip():
                return f"{kind} row {index}, {label}: provide a non-empty label."
            for metric in metrics:
                value = row[metric].strip()
                try:
                    if value.isascii() and "_" not in value and isfinite(float(value)):
                        continue
                except ValueError:
                    pass
                return f"{kind} row {index}, {metric}: use a finite numeric value without units."
        return None

    required = _REQUIRED.get(kind)
    if not required:
        return None
    for index, row in enumerate(rows, 1):
        fields = {key.lower(): value.strip() for key, value in row.items()}
        missing = [name for name in required if not fields.get(name.lower())]
        if missing:
            return f"{kind} row {index}: provide non-empty columns: {', '.join(missing)}."
        for name in required:
            if reason := _value_error(name, fields[name.lower()]):
                return f"{kind} row {index}, {name}: {reason}."
    return None
