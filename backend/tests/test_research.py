import json
from unittest.mock import Mock

import pytest

from astra import research as r

Q = {"query": "python documentation"}
U = "https://docs.python.org/3/"


@pytest.mark.parametrize(
    "profile,args,n",
    [
        ("work", {"public": True, "deep": True}, 0),
        ("default", {"private": True}, 0),
        ("default", {}, 1),
        ("default", {"public": True}, 2),
    ],
)
def test_policy(monkeypatch, profile, args, n):
    monkeypatch.setenv("EXA_API_KEY", "test")
    call = Mock(return_value={"results": []})
    monkeypatch.setattr(r, "request", call)
    r.research(Q | args, profile=profile)
    assert call.call_count == n
    if n:
        assert call.call_args_list[0].args[0] == r.DEGOOG


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(r, "FIRE", "http://fire.test.svc.cluster.local/v2/")
    monkeypatch.setattr(r, "DEGOOG", "http://search.test.svc.cluster.local/api/search")
    monkeypatch.setenv("EXA_API_KEY", "test")
    monkeypatch.setattr(r, "reachable", lambda url: True)
    call = Mock(return_value={"results": []})
    monkeypatch.setattr(r, "request", call)
    return call


def invoke(**args):
    return r.research(args, profile="default")


@pytest.mark.parametrize(
    "args",
    [
        {"query": "PRIVATE_record"},
        {"query": "user@example.com"},
        {"profile": "default"},
        {"query": "my internal wiki"},
        {"private": True},
        {"public": False},
        {"query": "%77ork plans"},
        {"limit": True},
        {"deep": "yes"},
    ],
)
def test_fail_closed(api, args):
    assert not invoke(**(Q | {"public": True, "deep": True} | args))["success"]
    api.assert_not_called()


def hit(url):
    return {
        "title": "Python documentation",
        "url": url,
        "content": "Python documentation reference. " * 20,
    }


def test_search_quality(api):
    api.return_value = {
        "results": [hit(U), hit(U + "#part"), hit(U + "other"), hit("http://localhost")]
    }
    result = invoke(**Q, public=True)
    assert result["success"] and api.call_count == 1
    assert len(result["data"]["web"]) == 2
    assert len(result["data"]["web"][0]["description"]) <= 320
    result = invoke(**Q, public=True, deep=True)
    assert api.call_args.args == (r.EXA,)
    assert result["sources"][0]["provider"] == "degoog"


def test_weak(api):
    api.side_effect = [{"results": [dict(hit(U), title="Access Denied")]}, {"results": [hit(U)]}]
    result = invoke(**Q, public=True)
    assert result["data"]["web"][0]["provider"] == "exa"
    assert result["metrics"]["weak"] == 1


def page(url=U, text="Python documentation reference. " * 80):
    return {"metadata": {"sourceURL": url, "title": "Python", "statusCode": 200}, "markdown": text}


@pytest.mark.parametrize(
    "url",
    [
        "http://localhost",
        "http://127.0.0.1",
        "http://x.internal",
        "https://a@x.com",
        "https://x.net/?%74oken=x",
        "https://x.org/../a",
        "http://x.org:9000",
        "file:///etc/hosts",
    ],
)
def test_validate_whole_batch(api, url):
    assert not invoke(mode="batch", urls=[U, url])["success"]
    api.assert_not_called()


def test_dns(monkeypatch):
    monkeypatch.setattr(
        r.socket,
        "getaddrinfo",
        lambda *a: [(None,) * 4 + ((ip, 443),) for ip in ("8.8.8.8", "10.0.0.1")],
    )
    assert not r.reachable(U)


@pytest.mark.parametrize("mode", ["batch", "compare", "sources", "extract"])
def test_bulk(api, mode):
    urls = [U, U + "faq"]
    api.side_effect = [
        {"id": "job", "url": "https://elsewhere.org"},
        {
            "status": "completed",
            "data": [page(x) for x in urls] + [page(), page("https://wrong.org")],
        },
    ]
    out = invoke(mode=mode, urls=urls)
    assert out["success"] and len(out["sources"]) == 2
    assert api.call_args_list[0].args == (r.FIRE + "batch/scrape",)
    assert api.call_args.args == (r.FIRE + "batch/scrape/job",)
    assert len(out["results"][0].get("content", "")) <= 1200
    if mode == "sources":
        assert "content" not in out["results"][0]
    if mode == "compare":
        assert len(out["comparison"]) == 2


def test_map_crawl(api):
    api.return_value = {"links": [hit(U), U + "faq", "https://evil.org"]}
    assert len(invoke(mode="map", url=U)["results"]) == 2
    api.reset_mock()
    assert not invoke(mode="crawl", url="https://docs.python.org/")["success"]
    api.assert_not_called()
    api.side_effect = [
        {"id": "abc"},
        {
            "status": "completed",
            "data": [
                page(),
                page("https://docs.python.org/30"),
                page(U + "%2e%2e/foo"),
                page("https://evil.org/3/"),
            ],
        },
    ]
    out = invoke(mode="crawl", url=U, limit=3)
    assert len(out["results"]) == 1
    body = api.call_args_list[0].kwargs["body"]
    assert body["limit"] == 3 and body["includePaths"] and not body["allowExternalLinks"]


@pytest.mark.parametrize("text", ["Robot or human? " * 100, "tiny", "Access denied " * 100])
def test_wall(api, text):
    api.return_value = {"data": page(text=text)}
    out = invoke(mode="extract", urls=[U])
    assert not out["success"] and out["metrics"]["rejected"] == 1


def test_canary(api):
    api.side_effect = [{"results": [hit(U)]}, {"data": page()}]
    assert invoke(mode="canary")["success"]
    assert [x.args[0] for x in api.call_args_list] == [r.DEGOOG, r.FIRE + "scrape"]
    api.side_effect = [{"results": [hit("https://wrong.org/")]}, {"data": page()}]
    assert not invoke(mode="canary")["success"]


@pytest.mark.parametrize("profile", ["other", "default"])
def test_registry(api, profile):
    reg = Mock()
    r.install_research(profile, registry=reg)
    entries = {c.kwargs["name"]: c.kwargs for c in reg.register.call_args_list}
    assert set(entries) == {"web_search", "web_extract"}
    for entry in entries.values():
        assert entry["toolset"] == "web" and entry["check_fn"]() == (profile == "default")
    search = entries["web_search"]["handler"]
    extract = entries["web_extract"]["handler"]
    api.return_value = {"results": [hit(U)], "data": page()}
    assert json.loads(search(dict(Q, deep=True, public=True), profile="default"))["success"] == (
        profile == "default"
    )
    assert json.loads(extract({"urls": [U]}))["success"] == (profile == "default")
    if profile == "other":
        api.assert_not_called()
    else:
        assert [x.args[0] for x in api.call_args_list] == [r.DEGOOG, r.EXA, r.FIRE + "scrape"]


def test_turn_gaps(api):
    reg = Mock()
    r.install_research("work", registry=reg)
    extract = reg.register.call_args_list[-1].kwargs["handler"]
    api.return_value = {"data": page(text="tiny")}
    with r.research_turn("a"), r.research_turn("b"):
        for task in ("a", "a", "b"):
            assert json.loads(extract({"url": U}, task_id=task))["gaps"] == [U]
        assert api.call_count == 2
    with r.research_turn("a"):
        extract({"url": U}, task_id="a")
    assert api.call_count == 3


def test_work_cloud_rejected(api, monkeypatch):
    monkeypatch.setattr(r, "FIRE", "https://api.firecrawl.dev/v2/")
    assert not r.research({"mode": "extract", "url": U}, profile="work")["success"]
    api.assert_not_called()


def test_public_article_slug():
    assert r.work_url(U + "how-to-troubleshoot-a-connection-failure-with-python")


def test_work_query_checks_opaque_values_and_keywords():
    assert not r.work_url(U + "?q=public_customer_notes")
    assert not r.work_url(U + "?id=" + "aB12_cd34" * 4)


def test_work_filters_before_limit(api):
    api.return_value = {"results": [hit("https://archive.org/python"), hit(U)]}
    out = r.research(dict(Q, limit=1), profile="work")
    assert [row["url"] for row in out["sources"]] == [U]


def test_work_compare_requires_distinct_pages(api):
    urls = [U + "#a", U.rstrip("/") + "#b"]
    assert not r.research({"mode": "compare", "urls": urls}, profile="work")["success"]
    api.assert_not_called()


def test_work_empty(api):
    out = r.research(dict(Q, public=True), profile="work")
    assert not out["success"] and out["retryable"] is False
    assert "stop" in out["error"].lower() and "empty" in out["error"].lower()
    api.assert_called_once()


def test_work_gap(api):
    bad = U + "faq"
    api.side_effect = [{"data": page()}, {"data": page(bad, "blocked by network security " * 30)}]
    out = r.research({"mode": "batch", "urls": [U, bad, bad + "#a"]}, profile="work")
    assert out["success"] and [s["url"] for s in out["sources"]] == [U]
    assert out["gaps"] == [bad] and out["retryable"] is False
    assert api.call_count == 2


@pytest.mark.parametrize(
    "url",
    [
        U + "?customer=abc",
        "https://api.pullpush.io/a",
        "https://r.jina.ai/a",
        "https://example.internal/",
    ],
)
def test_work_rejects(api, url):
    assert not r.research({"mode": "extract", "url": url}, profile="work")["success"]
    api.assert_not_called()


def test_work_registry(api):
    reg = Mock()
    r.install_research("work", registry=reg)
    entries = {c.kwargs["name"]: c.kwargs for c in reg.register.call_args_list}
    search = entries["web_search"]
    assert search["check_fn"]() and "deep" not in search["schema"]["parameters"]["properties"]
    api.return_value = {"results": [hit(U)], "data": page()}
    assert json.loads(search["handler"](Q, profile="default"))["success"]
    extract = entries["web_extract"]["handler"]
    for args in ({"url": U}, {"urls": [U], "char_limit": None}):
        assert json.loads(extract(args))["success"]
    assert [c.args[0] for c in api.call_args_list] == [
        r.DEGOOG,
        r.FIRE + "scrape",
        r.FIRE + "scrape",
    ]


@pytest.mark.parametrize("profile", ["work", "default"])
def test_private_context(api, profile):
    reg = Mock()
    r.install_research(profile, registry=reg, private_context=lambda: True)
    for call in reg.register.call_args_list:
        assert not json.loads(call.kwargs["handler"](dict(Q, public=True)))["success"]
    api.assert_not_called()
