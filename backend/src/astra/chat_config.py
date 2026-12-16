"""Chat-relevant reads of a profile's Hermes ``config.yaml``, plus the profile-name helper.

Shared by the chat engine, the chat routes and the capability pages. Parsing never raises: a
missing or malformed config reads as empty, and Hermes applies its own defaults.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml


def profile_name(home: Path) -> str:
    """Hermes profile name for a home directory (``""`` = the base/default profile).

    ``HERMES_HOME`` is the base home for the default profile and ``<base>/profiles/<name>`` for a
    named one (see ``astra.profiles``); the name is only used for session-context binding.
    """
    try:
        parts = Path(home).resolve().parts
    except OSError:
        return ""
    if len(parts) >= 2 and parts[-2] == "profiles":
        return parts[-1]
    return ""


def load_chat_config(path: Path) -> dict[str, Any]:
    try:
        parsed = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def config_model_aliases(config: dict[str, Any]) -> dict[str, tuple[str | None, str]]:
    """Config model aliases as ``{alias: (provider, model)}``, using Hermes' own rules.

    Mirrors ``hermes_cli.model_switch._load_direct_aliases``: top-level ``model_aliases`` dict
    entries win; ``model.aliases`` entries are dicts (``model``/``provider``) or strings, where a
    string's ``provider/`` prefix names the provider (``openrouter/deepseek/deepseek-v4.1-flash``)
    and a bare string inherits ``model.provider``. Hermes only expands these inside its ``/model``
    command, never in ``AIAgent``, so Astra must resolve them before building an agent.
    """
    model_section = config.get("model") if isinstance(config.get("model"), dict) else {}
    current = (
        model_section.get("provider") if isinstance(model_section.get("provider"), str) else ""
    )
    current = current.strip()
    aliases: dict[str, tuple[str | None, str]] = {}

    def text(value: object) -> str:
        return value.strip() if isinstance(value, str) else ""

    top = config.get("model_aliases")
    if isinstance(top, dict):
        for name, entry in top.items():
            key = text(name).lower()
            if key and isinstance(entry, dict) and text(entry.get("model")):
                aliases[key] = (text(entry.get("provider")) or "custom", text(entry.get("model")))
    simple = model_section.get("aliases")
    if isinstance(simple, dict):
        for name, value in simple.items():
            key = text(name).lower()
            if not key or key in aliases:
                continue
            if isinstance(value, dict):
                if text(value.get("model")):
                    aliases[key] = (
                        text(value.get("provider")) or current or "custom",
                        text(value.get("model")),
                    )
            elif text(value):
                provider, model = (
                    text(value).split("/", 1) if "/" in text(value) else (current, text(value))
                )
                aliases[key] = (provider.strip() or current or None, model.strip())
    return aliases


def interim_messages_enabled(config: dict[str, Any]) -> bool:
    """Hermes' ``display.interim_assistant_messages`` gate (default on), also applied to history."""
    display = config.get("display")
    value = display.get("interim_assistant_messages", True) if isinstance(display, dict) else True
    if isinstance(value, str):
        return value.strip().lower() not in {"0", "false", "no", "off"}
    return value is not False


def webui_toolsets(config: dict[str, Any]) -> list[str] | None:
    """Honor a configured webui scope; None retains Hermes' normal default tool selection."""
    raw = config.get("platform_toolsets")
    if not isinstance(raw, dict):
        return None
    value = raw.get("webui")
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        return None
    return value
