from types import SimpleNamespace

import pytest


def test_snapshot():
    from astra.telemetry import Metrics

    m = Metrics()
    m.update({"p95_ms": 4500, "active": 2, "session_id": "sensitive", "success_pct": 75})
    assert b"astra_p95_seconds 4.5" in m.render()
    assert b"astra_active 2.0" in m.render()
    assert b"sensitive" not in m.render()
    m.update({"p95_ms": None})
    assert b"astra_p95_seconds 4.5" not in m.render()


@pytest.mark.anyio
async def test_canary(monkeypatch):
    from astra import telemetry as t

    m = t.Metrics()
    m.record(SimpleNamespace(status="completed", duration_ms=800))
    assert b"astra_turn_duration_seconds_sum 0.8" in m.render()

    def check(args, *, profile):
        assert args == {"mode": "canary"} and profile == "default"
        return {"metrics": {"search_quality": 1, "extract_quality": 0}, "success": False}

    monkeypatch.setattr(t, "research", check)
    await m.probe()
    assert b"astra_search_quality 1.0" in m.render()
    assert b"astra_extract_quality 0.0" in m.render()
    assert b"astra_canary_success 0.0" in m.render()
    monkeypatch.setattr(t, "research", lambda *a, **k: 1 / 0)
    await m.probe()
    assert b"astra_search_quality 1.0" in m.render()
    assert b"astra_canary_success 0.0" in m.render()
    assert b'astra_canary_errors_total 1.0' in m.render()

    monkeypatch.setattr(t, "research", lambda *a, **k: {"success": True, "metrics": {}})
    await m.probe()
    assert b"astra_extract_quality 0.0" in m.render()
    assert b'astra_canary_errors_total 2.0' in m.render()


@pytest.mark.anyio
async def test_disabled(monkeypatch):
    from astra import telemetry as t

    monkeypatch.delenv("ASTRA_METRICS_PORT", raising=False)
    async with t.monitor(SimpleNamespace(), worker=False) as m:
        assert m is None
    monkeypatch.setenv("ASTRA_METRICS_PORT", "9129")
    async with t.monitor(SimpleNamespace(), worker=True) as m:
        assert m is None
