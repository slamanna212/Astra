"""Opt-in default-process collector. Scrapes only read cached aggregates."""

import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
    start_http_server,
)

from astra.research import research
from astra.routes.performance import performance

log = logging.getLogger(__name__)
FIELDS = (
    "active",
    "waiting",
    "completed",
    "failed",
    "cancelled",
    "models",
    "model_calls",
    "tool_calls",
    "mean_context_tokens",
    "success_pct",
    "p50_ms",
    "p95_ms",
    "input_tokens",
    "output_tokens",
    "cache_read_tokens",
    "cache_write_tokens",
    "reasoning_tokens",
)


class Metrics:
    def __init__(self):
        self.registry = CollectorRegistry()
        self.gauges = {}
        self.turns = Counter(
            "astra_turns", "Terminal operations since startup", ["outcome"], registry=self.registry
        )
        for outcome in ("completed", "failed", "cancelled"):
            self.turns.labels(outcome)
        self.duration = Histogram(
            "astra_turn_duration_seconds",
            "Completed operation wall time",
            buckets=(1, 3, 5, 10, 20, 30, 60, 120, 300, 600, 1800, 3600),
            registry=self.registry,
        )
        self.checks = Counter(
            "astra_canary_runs", "Research probes completed", ["outcome"], registry=self.registry
        )
        self.errors = Counter(
            "astra_canary_errors",
            "Research probes that produced no observation",
            registry=self.registry,
        )
        for outcome in ("pass", "fail"):
            self.checks.labels(outcome)

    def record(self, task):
        self.turns.labels(task.status).inc()
        if task.status == "completed":
            self.duration.observe(task.duration_ms / 1000)

    def render(self):
        return generate_latest(self.registry)

    def set(self, key, value):
        if key not in self.gauges:
            self.gauges[key] = Gauge(
                "astra_" + key, "Default profile: " + key.replace("_", " "), registry=self.registry
            )
        self.gauges[key].set(value)

    def update(self, row):
        for key in FIELDS:
            value = row.get(key)
            if value is None:
                value = float("nan")
            if key.endswith("_ms"):
                self.set(key[:-3] + "_seconds", value / 1000)
            else:
                self.set(key, value)
        self.set("snapshot_timestamp_seconds", time.time())

    async def probe(self):
        start = time.monotonic()
        try:
            result = await asyncio.to_thread(research, {"mode": "canary"}, profile="default")
        except Exception:
            log.warning("Research probe could not run; quality keeps its last observation")
            self.errors.inc()
            return
        metrics = result.get("metrics") or {}
        quality = {k: metrics.get(k) for k in ("search_quality", "extract_quality")}
        if any(type(v) is not int or v not in (0, 1) for v in quality.values()):
            log.warning("Research probe returned no quality observation")
            self.errors.inc()
            return
        success = bool(result.get("success")) and all(quality.values())
        for key, ok in quality.items():
            self.set(key, int(ok))
        self.set("canary_success", int(success))
        self.set("canary_duration_seconds", time.monotonic() - start)
        self.checks.labels("pass" if success else "fail").inc()
        self.set("canary_timestamp_seconds", time.time())


async def repeat(fn, seconds):
    while True:
        try:
            await fn()
        except Exception:
            log.warning("Metrics collection failed; timestamp will age")
        await asyncio.sleep(seconds)


@asynccontextmanager
async def monitor(ctx, *, worker):
    port = os.getenv("ASTRA_METRICS_PORT")
    if worker or not port:
        yield None
        return
    m = Metrics()
    try:
        server, thread = start_http_server(int(port), addr="0.0.0.0", registry=m.registry)
    except (ValueError, OverflowError, OSError):
        log.error("Metrics listener unavailable")
        yield None
        return

    async def sample():
        row = (await performance(ctx))["snapshot"][0]
        m.update(row)

    ctx.chat.record_metrics = m.record
    jobs = [asyncio.create_task(repeat(sample, 30)), asyncio.create_task(repeat(m.probe, 600))]
    try:
        yield m
    finally:
        ctx.chat.record_metrics = None
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
        await asyncio.to_thread(server.shutdown)
        server.server_close()
        await asyncio.to_thread(thread.join, 2)
