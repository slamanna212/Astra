import json

import pytest


def test_workspace_is_render_only():
    from astra.workspace import present

    data = {"kind": "plan", "title": "Astra", "rows": [{"Step": "Check kube", "Risk": "Low"}]}
    result = json.loads(present(data))
    assert result == {"astra_workspace": 1, **data}
    for bad in [
        {"action": "push"},
        {"kind": "script"},
        {"rows": [{"a": []}]},
        {"rows": [{"foo": "x" * 5000}]},
        {"rows": []},
        {"rows": [{"a": "1"}, {"b": "2"}]},
    ]:
        assert "error" in json.loads(present({**data, **bad}))


@pytest.mark.parametrize("worker", [True, False])
def test_register(worker):
    from astra.workspace import install_workspace

    tools = {}

    class Registry:
        def register(self, **kwargs):
            tools.update(kwargs)

    install_workspace(worker=worker, registry=Registry())
    assert tools["name"] == "present_workspace"
    assert ("memory" in tools["schema"]["parameters"]["properties"]["kind"]["enum"]) != worker
    assert (
        "error"
        in json.loads(
            tools["handler"]({"kind": "memory", "title": "Memory", "rows": [{"a": "ok"}]})
        )
    ) == worker
