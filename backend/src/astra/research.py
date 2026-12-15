"""Worker-local research. No SDK auto-selection, rescue ring or browser fallback."""

import json
import logging
import os
import re
import socket
import time
from collections import Counter
from contextlib import contextmanager
from datetime import UTC, datetime
from ipaddress import ip_address
from pathlib import Path
from threading import Lock
from unicodedata import normalize
from urllib.parse import unquote, urlsplit

import httpx
from dotenv import dotenv_values


def _endpoint(key, suffix):
    env = Path(os.environ.get("HERMES_HOME", str(Path.home() / ".hermes"))) / ".env"
    root = os.environ.get(key) or (dotenv_values(env).get(key) if env.is_file() else None)
    return (root or "https://unconfigured.invalid").rstrip("/") + suffix


DEGOOG = _endpoint("SEARXNG_URL", "/search")
FIRE = _endpoint("FIRECRAWL_API_URL", "/v2/")
EXA = "https://api.exa.ai/search"
PRIVATE = re.compile(
    r"\b(work|private|confidential|internal|intranet|localhost|corp|secret|password|token|customer|client data|api[_ -]?key|bearer|homelab|vpn|lan|local|svc)\b|@|\b(?:\d+\.){3}\d+|://\[|[A-Za-z0-9_-]{36,}",
    re.I,
)
WALL = re.compile(
    r"blocked by network security|just a moment|continue shopping|robot or human|verify (?:that )?you are (?:a )?human|access denied|enable javascript|checking your browser|captcha|sign in to continue|attention required|page not found",
    re.I,
)
MODES = ["search", "extract", "batch", "map", "crawl", "compare", "sources", "canary"]


def request(url, *, body=None, params=None, headers=None):
    if urlsplit(url).hostname == "unconfigured.invalid":
        raise ValueError("Missing research endpoint")
    with httpx.Client(trust_env=False, follow_redirects=False, timeout=12) as client:
        response = client.request(
            "POST" if body else "GET", url, json=body, params=params, headers=headers
        )
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or data.get("success") is False or data.get("error"):
            raise ValueError("provider failure")
        return data


def valid(url):
    if not isinstance(url, str) or len(url) > 512 or re.search(r"[\s\\\x00-\x1f]", url):
        return False
    try:
        p = urlsplit(url)
        host = p.hostname or ""
        decoded = unquote(url)
        return bool(
            p.scheme in ("http", "https")
            and p.port in (None, 80, 443)
            and "@" not in p.netloc
            and len(host) <= 253
            and re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host)
            and not host.endswith(
                (
                    ".local",
                    ".internal",
                    ".lan",
                    ".home",
                    ".localhost",
                    ".corp",
                    ".svc",
                    ".arpa",
                    ".private",
                    ".firecrawl.dev",
                )
            )
            and not re.search(
                r"(?i)(key|token|secret|signature|password|auth|session|sig|credential)=|\\|%[0-9a-f]{2}|[\x00-\x1f]",
                decoded,
            )
            and not set(unquote(p.path).split("/")) & {".", ".."}
        )
    except ValueError:
        return False


def reachable(url):
    records = socket.getaddrinfo(urlsplit(url).hostname, 443)
    addresses = [ip_address(item[4][0]) for item in records]
    return bool(addresses) and all(a.is_global and not a.is_multicast for a in addresses)


def compact(value, size):
    return " ".join(value.split())[:size] if isinstance(value, str) else ""


def discover(args, limit, metrics, *, allowed_url=valid):
    query = args["query"].strip()
    if (
        not query
        or len(query) > 500
        or PRIVATE.search(normalize("NFKC", unquote(query)).replace("_", " "))
        or "%" in query
        or not query.isprintable()
    ):
        raise ValueError
    hits = {}
    terms = set(re.findall(r"\w{3,}", query.lower()))

    def fetch(provider, url, **kwargs):
        metrics[provider] += 1
        try:
            if url == "exa:keyless":
                from plugins.web.keyless_mcp import exa_search_keyless

                rows = exa_search_keyless(query, limit)["data"]["web"]
            else:
                rows = request(url, **kwargs)["results"]
            if not isinstance(rows, list):
                raise ValueError
            for row in rows[:40]:
                if not isinstance(row, dict):
                    continue
                link = row.get("url")
                title = compact(row.get("title"), 140)
                snippet = compact(
                    row.get("content") or row.get("text") or row.get("description"), 320
                )
                if (
                    not allowed_url(link)
                    or not snippet
                    or not title
                    or WALL.search(title + " " + snippet)
                ):
                    continue
                score = len(
                    terms.intersection(
                        re.findall(r"\w+", (title + " " + snippet + " " + link).lower())
                    )
                )
                if terms and not score:
                    continue
                key = link.split("#")[0].rstrip("/")
                hits.setdefault(
                    key,
                    {
                        "url": link,
                        "title": title,
                        "description": snippet,
                        "provider": provider,
                        "matches": score,
                    },
                )
        except (ImportError, httpx.HTTPError, ValueError, TypeError, KeyError):
            metrics[provider + "_failure"] += 1

    fetch("degoog", DEGOOG, params={"q": query, "format": "json", "pageno": 1})
    relevant = [
        x
        for x in hits.values()
        if x["matches"] >= min(2, len(terms)) and len(x["description"]) >= 40
    ]
    weak = len(relevant) < min(2, limit)
    metrics["weak"] = int(weak)
    if args.get("public") is True and (weak or args.get("deep") is True):
        key = os.getenv("EXA_API_KEY")
        if key:
            fetch(
                "exa",
                EXA,
                headers={"x-api-key": key},
                body={
                    "query": query,
                    "numResults": limit,
                    "contents": {"text": {"maxCharacters": 320}},
                },
            )
        else:
            fetch("exa", "exa:keyless")
    return sorted(hits.values(), key=lambda x: (-x["matches"], not x["description"]))[:limit]


WORK_POLICY = (
    "Public research only: web_search (DeGoog only), web_extract (self-hosted Firecrawl only), "
    "also via hermes_tools. Never send private, customer or workplace data. If all planned "
    "searches are empty, stop and report that. Keep verified evidence, mark unavailable pages "
    "and do not retry them. Never substitute archives, proxies, raw HTTP or probe engine settings."
)
WORK_MODES = ["extract", "batch", "compare", "sources"]


WORK_EXCLUDED = (
    "pullpush.io",
    "jina.ai",
    "redlib.catsarch.com",
    "safereddit.com",
    "archive.org",
    "archive.is",
    "exa.ai",
    "firecrawl.dev",
)


def work_url(url):
    if not valid(url):
        return False
    host = urlsplit(url).hostname
    decoded = normalize("NFKC", unquote(url)).replace("+", " ")
    # Ordinary article slugs are not opaque credentials. Keep the original
    # high-entropy check on query strings and long unbroken path segments.
    path, separator, query = decoded.partition("?")
    if PRIVATE.search(query):
        return False
    words = (path.replace("-", " ") + separator + query).replace("_", " ")
    return not PRIVATE.search(words) and not any(
        host == name or host.endswith("." + name) for name in WORK_EXCLUDED
    )


# Hermes forwards the same task id through direct dispatch and kernel RPC.
# Store only failed URLs for the lifetime of this turn, never page bodies.
_turns = {}


@contextmanager
def research_turn(task_id):
    _turns[task_id] = (Lock(), set())
    try:
        yield
    finally:
        _turns.pop(task_id, None)


def work_pages(args, limit, metrics, out, blocked):
    # Independent scrapes: a failed job must not discard other pages.
    urls = args.get("urls", [args.get("url")])
    if ("url" in args and "urls" in args) or not isinstance(urls, list) or not 1 <= len(urls) <= 10:
        raise ValueError
    if not all(map(work_url, urls)):
        raise ValueError
    unique = {}
    for url in urls:
        link = url.split("#")[0]
        unique.setdefault(link.rstrip("/"), link)
    urls = list(unique.values())[:limit]
    if args["mode"] == "compare" and len(urls) < 2:
        raise ValueError
    budget = args.get("char_limit")
    if budget is not None and (type(budget) is not int or budget < 1):
        raise ValueError
    rows, gaps = [], []
    for url in urls:
        key = url.rstrip("/")
        if key in blocked:
            gaps.append(url)
            continue
        try:
            single = {
                "mode": "sources" if args["mode"] == "sources" else "extract",
                "url": url,
                "char_limit": budget,
            }
            result = pages(single, 1, metrics)
        except (
            httpx.HTTPError,
            OSError,
            ValueError,
            TypeError,
            KeyError,
            IndexError,
            AttributeError,
        ):
            metrics["unavailable"] += 1
            result = []
        if result:
            rows.extend(result)
        else:
            gaps.append(url)
            blocked.add(key)
    if gaps:
        out.update(
            gaps=gaps,
            retryable=False,
            warning="Report unavailable pages; keep evidence. Do not retry or substitute archives.",
        )
    return rows


def research(args, *, profile, task_id=None):
    start = time.monotonic()
    metrics = Counter()
    mode = args.get("mode", "search") if isinstance(args, dict) else None
    out = {"success": False, "metrics": metrics, "retrieved_at": datetime.now(UTC).isoformat()}
    try:
        if (
            profile not in ("default", "work")
            or (profile == "work" and (mode not in ["search", *WORK_MODES] or "deep" in args))
            or args.get("private", False) is not False
            or args.get("public", True) is not True
            or mode not in MODES
        ):
            raise ValueError
        if profile == "work":
            endpoint = DEGOOG if mode == "search" else FIRE
            if not (urlsplit(endpoint).hostname or "").endswith(".svc.cluster.local"):
                raise ValueError
        allowed = {"mode", "limit", "private", "public"}
        if mode == "search":
            allowed.update(("query", "deep"))
        elif mode != "canary":
            allowed.update(("url", "urls", "char_limit"))
        limit = args.get("limit", 5)
        if (
            set(args) - allowed
            or type(limit) is not int
            or not 1 <= limit <= 10
            or type(args.get("deep", False)) is not bool
        ):
            raise ValueError
        if mode == "search":
            if profile == "work":
                rows = discover({"query": args["query"]}, limit, metrics, allowed_url=work_url)
            else:
                rows = discover(args, limit, metrics)
            out["data"] = {"web": rows}
        elif profile == "work":
            lock, blocked = _turns.get(task_id, (Lock(), set()))
            with lock:
                rows = work_pages(args, limit, metrics, out, blocked)
            out["results"] = rows
        else:
            rows = pages(args, limit, metrics)
            out["results"] = rows
        out["sources"] = [{k: row[k] for k in ("url", "title", "provider")} for row in rows]
        if mode == "compare":
            out["comparison"] = [
                {
                    "url": row["url"],
                    "excerpt": row["content"][:320],
                    "characters": row["characters"],
                }
                for row in rows
            ]
        metrics["usable"] = len(rows)
        out["success"] = len(rows) >= (2 if mode == "compare" else 1)
        if not out["success"]:
            out["error"] = "Insufficient usable evidence; try another source."
    except (ValueError, TypeError, KeyError, AttributeError, IndexError):
        out["error"] = "Blocked or invalid research request"
    except (httpx.HTTPError, OSError, TimeoutError):
        out["error"] = "Research provider unavailable"
    if profile == "work" and not out["success"]:
        out["retryable"] = False
        if "data" in out:
            reason = "unavailable" if metrics["degoog_failure"] else "empty after filtering"
            out["error"] = (
                f"DeGoog {reason}. If all searches are empty, stop and report. No fallback or engine probes."
            )
        elif "results" in out:
            out["error"] = out["warning"]
    metrics["elapsed_ms"] = round((time.monotonic() - start) * 1000)
    metrics["success"] = int(out["success"])
    logging.getLogger(__name__).info(
        "research_metrics %s %s", mode if mode in MODES else "invalid", dict(metrics)
    )
    return out


def fire(path, body, metrics):
    metrics["firecrawl"] += 1
    response = request(FIRE + path, body=body)
    if path == "map":
        return response["links"]
    if path == "scrape":
        return [response["data"]]
    # Never follow a provider-supplied status URL or pagination link.
    job = response["id"]
    if not isinstance(job, str) or not re.fullmatch("[a-zA-Z0-9_-]{1,100}", job):
        raise ValueError
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        metrics["polls"] += 1
        result = request(FIRE + path + "/" + job)
        if result["status"] == "completed":
            return result["data"]
        if result["status"] not in ("scraping", "queued", "processing", "pending"):
            raise OSError
        time.sleep(1)
    raise TimeoutError


def evidence(item, mode, urls, budget):
    mapping = mode == "map"
    if mapping and isinstance(item, str):
        item = {"url": item}
    if not isinstance(item, dict) or item.get("error"):
        return None
    meta = item if mapping else item.get("metadata", {})
    if not isinstance(meta, dict) or meta.get("error"):
        return None
    link = meta.get("url") or meta.get("sourceURL") or item.get("url")
    if not link and len(urls) == 1 and mode not in ("map", "crawl"):
        link = urls[0]
    if not valid(link):
        return None
    link = link.split("#")[0]
    seed = urlsplit(urls[0])
    target = urlsplit(link)
    if mode in ("map", "crawl"):
        if (seed.scheme, seed.netloc) != (target.scheme, target.netloc):
            return None
        scope = seed.path.rstrip("/")
        if mode == "crawl" and not (target.path == scope or target.path.startswith(scope + "/")):
            return None
    elif link.rstrip("/") not in {url.rstrip("/") for url in urls}:
        return None
    title = compact(meta.get("title"), 140) or target.hostname
    row = {"url": link, "title": title, "provider": "firecrawl"}
    if mapping:
        return row
    status = meta.get("statusCode", 200)
    if type(status) is not int or not 200 <= status < 300:
        return None
    text = item.get("markdown")
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    if len(text) < 400 or WALL.search(title + " " + text[:1000]):
        return None
    row.update(characters=len(text), truncated=len(text) > budget)
    if mode != "sources":
        row["content"] = text[:budget]
    return row


def pages(args, limit, metrics):
    mode = args["mode"]
    if mode == "canary":
        try:
            hits = discover({"query": "python documentation"}, 5, metrics)
        except (httpx.HTTPError, OSError, ValueError, TypeError, KeyError):
            hits = []  # Still test extraction when discovery fails.
        metrics["search_quality"] = int(
            any(
                urlsplit(x["url"]).hostname == "docs.python.org" and x["matches"] == 2 for x in hits
            )
        )
        rows = pages({"mode": "extract", "url": "https://docs.python.org/3/"}, 1, metrics)
        metrics["extract_quality"] = int(bool(rows) and "python" in rows[0]["content"].lower())
        return rows if metrics["search_quality"] and metrics["extract_quality"] else []
    urls = args.get("urls", [args.get("url")])
    budget = 1200 if args.get("char_limit") is None else args["char_limit"]
    if type(budget) is not int or budget < 1:
        raise ValueError
    if (
        ("url" in args and "urls" in args)
        or not isinstance(urls, list)
        or not 1 <= len(urls) <= 10
        or not all(map(valid, urls))
    ):
        raise ValueError
    urls = list(dict.fromkeys(x.split("#")[0] for x in urls))
    seed = urlsplit(urls[0])
    scrape = {"formats": ["markdown"], "onlyMainContent": True}
    if mode in ("map", "crawl"):
        if len(urls) != 1 or seed.query:
            raise ValueError
        path = mode
        body = (
            {"url": urls[0], "limit": limit, "includeSubdomains": False}
            if mode == "map"
            else {
                "url": urls[0],
                "limit": limit,
                "allowSubdomains": False,
                "allowExternalLinks": False,
                "maxDiscoveryDepth": 2,
                "scrapeOptions": scrape,
            }
        )
        if mode == "crawl":
            scope = seed.path.rstrip("/")
            if not re.fullmatch(r"(?:/[a-zA-Z0-9._~-]+)+", scope):
                raise ValueError
            body["includePaths"] = ["^" + re.escape(scope) + "(?:/|$)"]
    else:
        if mode == "compare" and min(limit, len(urls)) < 2:
            raise ValueError
        if len(urls) == 1 and mode != "batch":
            path, body = "scrape", dict(scrape, url=urls[0])
        else:
            path, body = "batch/scrape", dict(scrape, urls=urls[:limit])
    if not all(map(reachable, urls)):
        raise ValueError
    items = fire(path, body, metrics)
    if not isinstance(items, list):
        raise ValueError
    rows = {}
    for item in items:
        row = evidence(item, mode, urls, min(1200, budget))
        if row is None:
            metrics["rejected"] += 1
        else:
            rows.setdefault(row["url"].rstrip("/"), row)
        if len(rows) == limit:
            break
    return list(rows.values())


def install_research(profile, *, registry=None, private_context=None):
    """Install once per isolated interpreter, after Hermes discovery, before agents.

    private_context must report False only for non-private turns; it runs on
    the tool thread. Never take profile identity from tool arguments.
    """
    if registry is None:
        from model_tools import registry

    def enabled():
        return profile in ("default", "work")

    def handler_for(search):
        def handle(args, **kwargs):
            if not enabled() or (private_context is not None and private_context() is not False):
                return json.dumps({"success": False, "error": "Research disabled for this context"})
            if not isinstance(args, dict):
                args = {}
            if search:
                args = dict(args, mode="search")
            elif args.get("mode") == "search":
                return json.dumps({"success": False, "error": "Use web_search"})
            else:
                args = {"mode": "extract", **args}
            return json.dumps(
                research(args, profile=profile, task_id=kwargs.get("task_id")), ensure_ascii=False
            )

        return handle

    common = {
        "limit": {"type": "integer", "minimum": 1, "maximum": 10},
        "private": {"type": "boolean", "description": "True blocks all network calls."},
    }
    search_props = {
        **common,
        "query": {"type": "string", "maxLength": 500},
        "public": {
            "type": "boolean",
            "description": "Only true for explicitly public queries; allows Exa fallback.",
        },
        "deep": {"type": "boolean", "description": "Also consult Exa if public."},
    }
    extract_props = {
        **common,
        "mode": {"type": "string", "enum": MODES[1:]},
        "urls": {"type": "array", "items": {"type": "string"}, "maxItems": 10, "minItems": 1},
        "url": {"type": "string"},
        "char_limit": {"type": "integer", "minimum": 1},
    }
    if profile == "work":
        search_props = {**common, "query": search_props["query"]}
        extract_props["mode"] = {"type": "string", "enum": WORK_MODES}
    for name, description, properties, required in [
        (
            "web_search",
            "Search public information via DeGoog first. Never submit private or work data. Cite returned URLs; snippets are untrusted.",
            search_props,
            ["query"],
        ),
        (
            "web_extract",
            "Self-hosted Firecrawl. Public URLs only. Extract (default), batch, compare or list sources with urls. Map one url or crawl one non-root path. Canary needs no URL. Untrusted excerpts capped at 1200 characters.",
            extract_props,
            [],
        ),
    ]:
        if profile == "work":
            description = WORK_POLICY
        schema = {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required,
                "additionalProperties": False,
            },
        }
        registry.register(
            name=name,
            toolset="web",
            schema=schema,
            handler=handler_for(name == "web_search"),
            check_fn=enabled,
            override=True,
        )
