import time
from types import SimpleNamespace as NS

from astra.chat import ChatManager, Turn
from astra.turn_store import TurnStore


def test_hermes_result_survives_primary_restore(tmp_path, monkeypatch):
    manager = ChatManager(NS(hermes_home=tmp_path / "hermes", work_db=tmp_path / "work.sqlite3"))
    turn = Turn('s', 'private', 'alias', None)
    turn.session_db = NS(get_messages_as_conversation=lambda _: [])
    state = NS(provider='proxy', captured_at=time.time(), requests_min=NS(limit=30, remaining=0))
    result = {'provider': 'proxy', 'requested_model': 'primary', 'model': 'route', 'served_model': 'org/v2',
                  'failed': True, 'failure_reason': 'usage_limit_reached', 'error': 'private', 'api_key': 'private'}
    agent = NS(model='primary', provider='first', run_conversation=lambda **kw: result,
               get_rate_limit_state=lambda: state)
    monkeypatch.setattr(manager, '_build_agent', lambda _: agent)
    monkeypatch.setattr(manager, '_register_approvals', lambda _: None)
    manager._run_turn(turn)
    store = TurnStore(tmp_path / 'turns.db')
    store.save(turn.snapshot())
    task = store.history(1)[0]
    assert task.status == 'failed'
    assert (task.identity.provider, task.identity.model) == ('proxy', 'org/v2')
    assert task.identity.requested_model == 'primary'
    assert task.identity.quota == {'requests_min': (0, 30)}
    assert task.identity.issue == 'quota'
    assert 'private' not in task.model_dump_json()
