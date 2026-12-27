"""Gateway-side handles. Only authenticated profile requests reach this transport."""

from __future__ import annotations

import asyncio
import json
import os
import socket
import subprocess
import sys
import tempfile
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

import anyio
import httpx
from fastapi import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from astra.config import Settings


class ProfileWorker:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._http: httpx.AsyncClient | None = None
        self.directory = tempfile.TemporaryDirectory(prefix="astra-")
        self.socket_path = Path(self.directory.name) / "api"
        home = str(settings.hermes_home)
        # Never copy environ: it can contain the default bot's provider and login secrets.
        env = {
            "PATH": os.defpath,
            "HOME": home,
            "HERMES_HOME": home,
            "PYTHONPATH": str(Path(__file__).resolve().parent.parent),
            "PYTHONNOUSERSITE": "1",
            "HERMES_WRITE_SAFE_ROOT": home,
            "TERMINAL_CWD": str(settings.workspace_dir),
        }
        options = json.dumps(
            {
                "hermes_src": str(settings.hermes_src or ""),
                "workspace_dir": str(settings.workspace_dir),
                "upload_max_bytes": settings.upload_max_bytes,
                "cron_poll_interval_s": settings.cron_poll_interval_s,
                "data_dir": str(settings.data_dir),
                "profile_id": settings.profile_id,
            }
        )
        # Queue connections during startup without polling or retrying mutations.
        with socket.socket(socket.AF_UNIX) as listener:
            listener.bind(str(self.socket_path))
            self.socket_path.chmod(0o600)
            listener.listen()
            fd = listener.fileno()
            self.process = subprocess.Popen(
                [sys.executable, "-P", "-m", "astra.profile_worker", str(fd), options],
                pass_fds=(fd,),
                env=env,
                cwd=home,
                stdin=subprocess.DEVNULL,
            )

    @asynccontextmanager
    async def client(self) -> AsyncIterator[httpx.AsyncClient]:
        """The worker's pooled client: every proxied request reuses its socket connections.

        Created on first use on the serving event loop and closed by ``aclose``; leaving the
        ``async with`` does not close it.
        """
        if self._http is None or self._http.is_closed:
            self._http = httpx.AsyncClient(
                transport=httpx.AsyncHTTPTransport(uds=str(self.socket_path)),
                base_url="http://worker",
                trust_env=False,
                timeout=httpx.Timeout(60, read=None),
            )
        yield self._http

    async def aclose(self) -> None:
        http, self._http = self._http, None
        if http is not None:
            await http.aclose()

    @property
    def chat(self):
        return self

    async def active_turns(self):
        async with self.client() as client:
            response = await client.get("/api/chat/active", timeout=10)
            return response.raise_for_status().json()["turns"]

    async def is_running(self, session_id):
        return any(turn["session_id"] == session_id for turn in await self.active_turns())

    async def start_completion_turn(self, session_id, message, **options):
        # CompletionConsumer polls the owning DB until the notice is durable.
        async def deliver():
            async with self.client() as client:
                response = await client.post(
                    "/completion", json=dict(session_id=session_id, message=message, **options)
                )
                response.raise_for_status()

        return asyncio.create_task(deliver())

    async def commit_idle(self):
        async with self.client() as client:
            (await client.post("/idle", timeout=10)).raise_for_status()

    def close(self):
        self.process.terminate()
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.directory.cleanup()


class ProfileProxy:
    def __init__(self, app: ASGIApp, *, contexts):
        self.app = app
        self.contexts = contexts

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        name = scope.get("astra_profile")
        if not name or name == "default":
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1008})
        try:
            worker = await asyncio.to_thread(self.contexts.get, name)
        except HTTPException as exc:
            return await JSONResponse({"detail": exc.detail}, exc.status_code)(scope, receive, send)
        request = Request(scope, receive)
        headers = {
            k: v
            for k, v in request.headers.items()
            if k
            in {
                "accept",
                "content-type",
                "content-length",
                "last-event-id",
                "range",
                "if-none-match",
                "if-modified-since",
                "if-range",
                "if-match",
            }
        }
        url = httpx.URL("http://worker" + quote(scope["path"]), query=scope["query_string"])
        async with worker.client() as client:
            upstream = client.build_request(
                request.method, url, headers=headers, content=request.stream()
            )
            try:
                response = await client.send(upstream, stream=True)
            except httpx.HTTPError:
                return await JSONResponse({"detail": "Profile unavailable"}, 503)(
                    scope, receive, send
                )
            try:
                result = StreamingResponse(
                    response.aiter_raw(),
                    status_code=response.status_code,
                    headers={
                        k: v
                        for k, v in response.headers.items()
                        if k
                        not in {"connection", "transfer-encoding", "server", "date", "set-cookie"}
                    },
                )
                await result(scope, receive, send)
            finally:
                with anyio.CancelScope(shield=True):
                    await response.aclose()
