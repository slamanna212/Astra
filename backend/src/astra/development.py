"""Explicit tracker evidence only; never infer attribution from neighboring tool calls."""

import re

from astra import hermes_bridge

SHA = re.compile(r"[a-fA-F0-9]{40}")


def merge_evidence(item: dict, row: dict) -> None:
    if not item.get("ItemId") or row.get("ItemId") != item["ItemId"]:
        return
    fields = {}
    for key in ("Diff", "Tests", "Blockers", "External", "PR", "SHA"):
        value = row.get(key)
        if isinstance(value, str):
            fields[key] = (
                (hermes_bridge.redact_sensitive_text(value.strip()) or "[redacted]")[:1000]
                if value.strip()
                else ""
            )
    if "SHA" in fields:
        fields["SHA"] = fields["SHA"].lower() if SHA.fullmatch(fields["SHA"]) else ""
    if any(k in fields and fields[k] != item.get(k, "") for k in ("PR", "SHA")):
        for key in ("Diff", "Tests", "SHA", "CI", "Attention"):
            item.pop(key, None)
    elif "SHA" not in fields and ("Diff" in fields or "Tests" in fields):
        item.pop("SHA", None)
    item.update(fields)
