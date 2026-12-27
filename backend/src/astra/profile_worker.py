"""One authenticated-by-transport profile per interpreter; no TCP listener."""

from __future__ import annotations

import json
import os
import socket
import sys
from pathlib import Path

import uvicorn
from dotenv import dotenv_values

from astra.config import worker_settings


def private_agent(base):
    """Keep the native SessionDB, but suppress memory providers and skill learning."""

    class WorkAgent(base):
        def __init__(self, **kwargs):
            kwargs.update(
                skip_memory=True,
                skip_background_review=True,
                disabled_toolsets=["memory", "skills", "openviking"],
            )
            super().__init__(**kwargs)

        def commit_memory_session(self, *args, **kwargs):
            return None

    return WorkAgent


def main():
    fd, raw = sys.argv[1:]
    home = Path(os.environ["HERMES_HOME"])
    options = json.loads(raw)
    options["hermes_src"] = Path(options["hermes_src"]) if options["hermes_src"] else None
    options["workspace_dir"] = Path(options["workspace_dir"])
    options["data_dir"] = Path(options["data_dir"])
    settings = worker_settings(home, **options)
    env = home / ".env"
    if env.is_file() and not env.is_symlink():
        for key, value in dotenv_values(env).items():
            if value and not key.startswith(("ASTRA_", "OPENVIKING_", "PYTHON")):
                os.environ.setdefault(key, value)

    from astra import chat
    from astra.app import create_app

    if home.name == "work":
        settings.workspace_dir.mkdir(exist_ok=True)
        native = chat.agent_class
        chat.agent_class = lambda: private_agent(native())
    app = create_app(settings, worker=True)
    config = uvicorn.Config(
        app, access_log=False, proxy_headers=False, ws="none", log_level="warning"
    )
    with socket.socket(fileno=int(fd)) as listener:
        uvicorn.Server(config).run(sockets=[listener])


if __name__ == "__main__":
    main()
