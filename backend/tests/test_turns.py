import asyncio
import threading

import pytest

from astra.chat import ChatManager
from astra.config import Settings


@pytest.fixture
def base_settings(tmp_path, password_hash):
    (tmp_path / "home").mkdir()
    return Settings.from_env({"HERMES_HOME": str(tmp_path / "home"), "ASTRA_DATA_DIR": str(tmp_path / "tasks"), "ASTRA_PASSWORD_HASH": password_hash, "ASTRA_SESSION_SECRET": "a" * 64, "ASTRA_COOKIE_SECURE": "false"})


@pytest.mark.anyio
async def test_queued_cancel_and_reconnect(base_settings, monkeypatch):
    manager = ChatManager(base_settings, max_workers=1)
    gate = threading.Event()
    manager._executor.submit(gate.wait, 3)
    built = []
    monkeypatch.setattr(manager, '_build_agent', lambda t: built.append(t))
    try:
        await manager.start('q', 'secret', model=None, provider=None)
        turn = manager._turns['q']
        assert (await manager.tasks()).active[0].status == 'queued'
        assert await manager.stop('q')
        assert turn.future.cancelled()
        await asyncio.wait_for(turn.pump, 1)
        sub, running = await manager.subscribe('q', after_seq=1)
        assert not running
        frame = sub.get_nowait()
        assert frame.name == 'cancel' and frame.turn_id == turn.turn_id
        assert not built
        fresh = ChatManager(base_settings)
        history = (await fresh.tasks()).history
        assert history[0].turn_id == turn.turn_id
        assert history[0].duration_ms >= 0 and history[0].status == 'cancelled'
        assert 'secret' not in str(history)
        await fresh.close()
    finally:
        gate.set()
        await manager.close()


@pytest.mark.anyio
async def test_regen_is_session_local(base_settings):
    manager = ChatManager(base_settings)
    gate = threading.Event()
    def prepare():
        gate.wait(2)
        raise ValueError('failed rewind')
    regen = asyncio.create_task(manager.start_after_prepare('r', prepare, model=None, provider=None))
    try:
        await asyncio.sleep(0)
        assert await asyncio.wait_for(manager.is_running('r'), .5)
        assert not await manager.is_running('other')
    finally:
        gate.set()
        with pytest.raises(ValueError):
            await regen
        assert not await manager.is_running('r')
        await manager.close()



def test_tasks_route(authed):
    assert authed.get('/api/tasks').json() == {'active': [], 'history': []}


def test_idle_eviction(base_settings):
    from astra.chat import CachedAgent, Turn
    manager = ChatManager(base_settings, max_cached_agents=1)
    for key in ('busy', 'idle'):
        manager._agents[key] = CachedAgent(key, '', None, None)
    manager._turns['busy'] = Turn('busy', 'test', None, None)
    assert [item.session_id for item in manager._trim_idle()] == ['idle']
    assert list(manager._agents) == ['busy']


@pytest.mark.anyio
async def test_sequence_and_single_terminal(base_settings):
    from astra.chat import Turn
    manager = ChatManager(base_settings)
    turn = Turn('s', 'hidden', None, None)
    await asyncio.gather(*(asyncio.to_thread(manager._emit, turn, 'delta', {}) for _ in range(100)))
    manager._emit(turn, 'done', {})
    manager._emit(turn, 'error', {})
    frames = manager._drain_events(turn)
    assert [f.seq for f in frames] == list(range(1, 102))
    assert all(f.turn_id == turn.turn_id for f in frames)
    assert frames[-1].status == 'completed'
    await manager.close()


@pytest.mark.anyio
async def test_step_counts_follow_tool_events(base_settings):
    from astra.chat import Turn
    manager = ChatManager(base_settings)
    turn = Turn('s', 'hidden', None, None)
    for event, name, error in [
        ('tool.started', 'terminal', False), ('tool.started', 'read_file', False),
        ('tool.completed', 'terminal', False), ('tool.completed', 'read_file', True),
        ('tool.started', 'web_fetch', False),
    ]:
        manager._emit(turn, 'tool', {'event': event, 'name': name, 'is_error': error})
    task = turn.snapshot()
    assert task.steps.model_dump() == {'done': 1, 'failed': 1, 'running': 1, 'total': 3}
    assert task.step == 'web_fetch'
    manager._emit(turn, 'done', {})
    assert turn.snapshot().step is None
    await manager.close()


def test_stored_rows_without_steps_still_load(tmp_path):
    from astra.turn_store import Task
    old = '{"turn_id":"t","session_id":"s","operation":"chat","status":"completed","started_at":1,"ended_at":2,"duration_ms":1000,"seq":3}'
    task = Task.model_validate_json(old)
    assert task.steps.total == 0 and task.step is None and task.title is None
