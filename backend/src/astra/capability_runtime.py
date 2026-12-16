"""One process, one default home. Never forward native status/errors or tool schemas."""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime
from pathlib import Path

from astra.chat_config import load_chat_config, webui_toolsets


def identifier(value):
    if (
        isinstance(value, str)
        and re.fullmatch(r"[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.:-]+)*", value)
        and len(value) <= 160
        and not value.startswith(("sk-", "ghp_", "github_pat_"))
    ):
        return value
    return None


class Registry:
    def __init__(self, home: Path):
        self.home = home
        self.success = {}
        self.started = False
        self.warning = None

    def _check_home(self):
        if (
            self.home.parent.name == "profiles"
            or Path(os.environ["HERMES_HOME"]).resolve() != self.home.resolve()
        ):
            raise RuntimeError("Wrong profile")

    def refresh(self):
        self._check_home()
        from tools import tool_search
        from tools.mcp_tool_discovery import get_mcp_status, reconcile_mcp_servers_with_config

        if tool_search.load_config().enabled == "off":
            self.close()
            self.warning = "Tool search is off. MCP registration requires deferred tools."
            return
        self.started = True
        reconcile_mcp_servers_with_config()
        self.warning = None
        for row in get_mcp_status():
            if row["connected"]:
                self.success[row["name"]] = datetime.now(UTC).isoformat()

    def close(self):
        if self.started:
            from tools.mcp_tool_lifecycle import shutdown_mcp_servers

            shutdown_mcp_servers(timeout=5)
            self.started = False

    def snapshot(self):
        config = load_chat_config(self.home / "config.yaml")
        servers = config.get("mcp_servers") or {}
        if not isinstance(servers, dict):
            servers = {}
        statuses = {}
        registered = {}
        available = set()
        tools = None
        warning = self.warning
        try:
            self._check_home()
            from model_tools import get_tool_definitions
            from tools.mcp_tool_discovery import get_mcp_status
            from tools.registry import registry
            from tools.tool_search import BRIDGE_TOOL_NAMES, scoped_deferrable_names

            statuses = {s["name"]: s for s in get_mcp_status()}
            for name in servers:
                registered[name] = set(registry.get_tool_names_for_toolset(f"mcp-{name}"))
            scope = webui_toolsets(config)
            defs = get_tool_definitions(enabled_toolsets=scope, quiet_mode=True)
            tools = sorted(n for d in defs if (n := identifier(d["function"]["name"])))
            if set(BRIDGE_TOOL_NAMES).issubset(tools):
                raw = get_tool_definitions(
                    enabled_toolsets=scope, quiet_mode=True, skip_tool_search_assembly=True
                )
                available = scoped_deferrable_names(raw)
        except Exception:
            warning = "Worker tool inventory unavailable."
        rows = []
        for name in servers:
            state = statuses.get(name, {}).get("status")
            reachable = True if state == "connected" else False if state == "failed" else None
            names = registered.get(name, set())
            rows.append(
                {
                    "name": identifier(name) or "Hidden name",
                    "configured": True,
                    "status": state or "unknown",
                    "reachable": reachable,
                    "registered": bool(names) if name in registered else None,
                    "count": len(names),
                    "available": bool(names & available) if tools is not None else None,
                    "last_success": self.success.get(name),
                }
            )
        return {"servers": rows, "tools": tools, "warning": warning}
