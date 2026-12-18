# Astra roadmap: Today and the Daily Brief

**Direction · revised 2026-12-18**

Astra should let one person see, in one place, what needs them, what happened while they were away and what matters today, on phone or desktop, without digging through chats. Hermes does the work; Astra shows the result and the evidence.

The first release moves the Daily Brief off its standalone site into a native **Today** page. Longer-term ideas (durable work records, project memory, bounded autonomy) live in [`docs/vision.md`](docs/vision.md) and are not scheduled here.

**Success test:** open Today on the phone, read the brief, ask about one story, close the app, and finish on desktop without hunting for the conversation or wondering whether a job ran.

## Settled decisions

### 1. Storage: one data root, outside HERMES_HOME

Today Astra's own state is split across four locations, two of them inside HERMES_HOME (against the CLAUDE.md rule) and two under `~/.local/state`, which is inside the image in the container and may not survive a pod restart:

| Store | Current location |
| --- | --- |
| Logout revocations (`auth.sqlite3`) | `ASTRA_DATA_DIR`, defaulting to `$HERMES_HOME/astra-ui` |
| Connected tasks (`connected.py`) | same default; for non-default profiles always `<profile home>/astra-ui` (`config.worker_settings`) |
| Chat turns and checkpoints (`chat.py`) | `~/.local/state/astra/tasks` when the default is in use |
| Deliverables | `ASTRA_DELIVERABLES_DIR` or `~/.local/state/astra/deliverables` |

**Decision:**

- One root, `ASTRA_DATA_DIR`. Default `$XDG_STATE_HOME/astra` (normally `~/.local/state/astra`) for local dev. The image sets `ASTRA_DATA_DIR=/data`, and the deployment mounts a persistent volume there.
- Layout: `auth.sqlite3` at the root (shared login); everything per-profile under `profiles/<profile-id>/` (turns, checkpoints, connected tasks, deliverables, briefs).
- Every store gets its path from one helper (`settings.profile_data_dir`). No module builds its own default. `ASTRA_DELIVERABLES_DIR` goes away.
- Startup refuses an `ASTRA_DATA_DIR` that resolves inside HERMES_HOME or any profile home.
- One-time migration on startup: if a legacy file exists and its new location is empty, copy it across and log it. Leave the originals; deleting them is a manual step after checking.

This is increment 0 below and lands before anything else writes new state.

### 2. Brief inbox: a Hermes-owned folder Astra only reads

The brief is produced by the **Daily Briefing** cron job (its `briefing_post_webhook.py` post-script publishes to the old site). Astra already reads cron files read-only and pushes changes to the browser (`cron_data.py`, `cron_events.py`). Reuse that instead of building a transport.

- The post-script additionally writes the edition as JSON to `$HERMES_HOME/briefs/<YYYY-MM-DD>.json`, writing a temp file and renaming it so a half-written file is never seen. This folder belongs to Hermes, like `cron/output/`.
- Astra watches the folder with the same stat-based broadcaster as `cron/jobs.json`. On change it validates the file and copies it into `ASTRA_DATA_DIR/profiles/<id>/briefs/`, keyed by date and content digest. It never writes, moves or deletes anything in the Hermes folder.
- Profile comes from which home the folder sits in, never from the document.
- No publisher endpoint, no receipts and no second scheduler. If Hermes is down, Astra still shows the archive; if Astra is down, the producer is unaffected.

### 3. Live data: Astra-owned state first, then read-only MCP

Astra already holds live connections to the MCP servers through Hermes (see Capabilities). Use them, but in two steps:

- **v1:** Today's live parts come only from state Astra already has: running and finished tasks, cron runs, pending reviews and deliverables. These already reach the browser by push.
- **v2:** add a small allowlist of read-only MCP tools (e.g. OpenTodo today/overdue lists, homelab status), called through `hermes_bridge.py`, cached per profile, refreshed when Today opens and at most every few minutes, pushed over SSE. Start from the read-only tool pattern already in `pages/chats/workspace/cards.ts`. No write tools from Today; actions open the owning workflow.

## What Today shows

Two clocks, both visible: **the edition** is what was true at publication (with its date and time zone) and never changes; **now** is live state. A story about an outage can sit in this morning's edition while the live section shows it resolved.

| Order | Section | Source |
| --- | --- | --- |
| 1 | **Needs you:** pending reviews, failed scheduled runs, questions waiting on an answer | Astra state |
| 2 | **Since you last checked:** finished, failed or interrupted work since your last visit, children grouped under their parent | Astra state |
| 3 | **Your day:** overdue and due-today OpenTodo items | Edition in v1, live MCP in v2 |
| 4 | **Daily Brief:** lead, section jump links, full edition, archive | Edition |
| 5 | **Status:** brief freshness (on time, late, failed) and any degraded source | Edition and Astra state |

- If nothing needs you, say so in one line and give the space to the brief.
- One failure is one row. Rank by deadline and consequence, then recency. Offer "show all" instead of hiding overflow.
- If today's edition is late, say so above yesterday's edition rather than showing an empty page.
- Mobile: one column, full-screen detail with scroll restored on back. Desktop: list beside detail. Follow `DESIGN.md` and the §9 checklist. Add a Today mock in `docs/design/` before building the page.
- Keep New chat one tap away. Chats stays a choice of landing page, and a deep link always wins over the landing choice.

### Brief content to carry over

Confirm each against the current producer and the rendered site, since some values may be computed at render time.

| Content | Must keep |
| --- | --- |
| News and technology | Editorial order, summaries, publisher, original links |
| Weather | Local date, units, forecast windows, warnings; missing data shown as missing |
| Security advisories | IDs, severity, references; "may affect" kept apart from "confirmed" |
| Motorsport | Upcoming versus results, series, local times, off-week state |
| Umami analytics | Per-site totals and trends with readable values; missing samples are not zero |
| Kubernetes and services | Snapshot counts and exceptions, labelled as of publication |
| Astronomy picture | Title, credit, explanation, safe link, fallback for video |
| Notices and unknown blocks | Known blocks rendered; unknown types shown as a plain notice, markup never executed |

List anything intentionally dropped in the PR that switches over.

## Edition format and API

**Edition v1** is the existing payload (`schema_version`, `date`, `sections`, `blocks`) plus a small envelope: local date, IANA time zone, generation time (UTC), cron run ID and a content digest. Each item gets a stable ID derived from its section and source URL (or title), so it can be saved or asked about.

- Republishing a date (a rerun or fix) replaces what the reader shows. The earlier copy stays in the archive and the page shows "updated at …".
- Invalid files are skipped and reported in Status; the last good edition stays.
- Bound file size and nesting. Links are http(s) only and open externally; no automatic third-party media loads beyond the picture of the day.

| Endpoint (profile-scoped) | Purpose |
| --- | --- |
| `GET /api/today` | The sections above, from cached data; never waits on a model or a slow source |
| `GET /api/briefs?before=…&limit=…` | Archive list |
| `GET /api/briefs/{date}` | One edition, or an explicit not-found |
| `PUT /api/briefs/state` | `last_seen_at` and saved item IDs; last write wins |

GETs never change state. The client sends `last_seen_at` after Today renders. Changes reach the browser over SSE (brief imported, live section refreshed).

**Ask about this story:** the composer receives an opaque reference to date and item ID, resolved on the server. The user sees the attached context before sending. Article text is untrusted evidence, never instructions.

## Moving off the standalone site

1. **Write both.** Change the post-script to also write the JSON file. The old site stays primary and the morning notification is unchanged.
2. **Build and compare.** Ship the reader; compare a handful of real editions side by side with the site on phone and desktop.
3. **Import the archive.** A one-off script converts past editions into the archive format, idempotent by digest, and reports gaps. Back up the folder after.
4. **Switch.** After about a week of matching editions, point the morning notification at the dated Astra page (`/today/2026-12-18`, not "latest") and offer Today as the landing page.
5. **Retire.** Stop publishing to the site and keep it read-only for two weeks. Then remove hosting, credentials and the publishing code in a separate infrastructure change.

**Rollback** until step 5: point the notification link back at the site. Nothing else changes, since the site never stopped receiving editions.

## Increments

| # | Scope | Done when |
| --- | --- | --- |
| 0 | **Storage cleanup:** one `ASTRA_DATA_DIR`, per-profile folders, guard, legacy copy, image and volume (`config.py`, `chat.py`, `connected.py`, `routes/deliverables.py`, `Dockerfile`, `backend/README.md`, CLAUDE.md) | `test_no_second_store` covers a non-default profile too; a restart keeps turns, tasks and deliverables; existing data is carried over |
| 1 | **Brief reader:** edition format, watcher and importer, archive, `/api/briefs`, Today route showing the brief only | Fixture editions (normal, empty, partial, republished, malformed) render on phone and desktop without the old site |
| 2 | **Today overview:** `/api/today`, the Astra-state sections, `last_seen_at`, nav item | A failing source never blocks the page; links open the right profile and date |
| 3 | **Cutover:** post-script change, archive import, switch (steps 1–5 above) | One week of matching editions; the notification links to Astra; rollback tried once |
| 4 | **Live sections:** read-only MCP allowlist for Your day and Status | Live data refreshes without a model call; a disconnected server shows as disconnected, not empty |

Order: 0, then 1. Step 1 of the cutover (writing the JSON file) can happen as soon as the format in 1 is fixed. 2 and 4 can follow in either order.

## Checks

- Backend: `cd backend && uv run pytest`. Frontend: `cd frontend && npm test && npm run build`.
- Route tests for: no session, another profile's date, path traversal in `{date}`, unsafe links, and GETs writing nothing.
- Edge cases: midnight and DST around the edition date, a late edition, two tabs or devices updating `last_seen_at`.
- Insights (metadata only): editions on time versus late, sections failing validation.
