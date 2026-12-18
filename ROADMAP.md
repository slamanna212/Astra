# Astra roadmap: from chat to a personal operating system

**Direction · revised 2026-12-18**

Astra should let one person direct work across their projects, infrastructure and daily life without becoming the person responsible for keeping an agent on track. Hermes does the work. Astra shows what changed, what needs a decision and what evidence supports the result. A conversation is one way to start work, not the only way to find it again.

**Success test:** leave halfway through any piece of work, switch devices or models, and finish without reconstructing the conversation or asking whether the agent finished.

The plan has a foundation and five tracks. **Today** and the **Daily Brief** are separate products: Today is where you see the state of your work; the Daily Brief is an edition you read, moving off its standalone site into Astra. Neither depends on the other.

| Track | Goal | Builds on |
| --- | --- | --- |
| 0. Foundation | One place for Astra's own data | Existing stores, scattered today |
| 1. Today | One page answers: what needs me, what happened while I was away, what's due | Tasks, reviews, cron runs; later read-only MCP |
| 2. Daily Brief | The brief is read, archived and followed up in Astra; the standalone site retires | The Daily Briefing cron job |
| 3. Work that survives chat | Every piece of tracked work has one durable record with its state and evidence | Connected tasks, checkpoints, deliverables, reviews |
| 4. Project continuity | A new session, on any model, resumes a project and knows why things were decided | Task `project` field, handoff, OpenViking adapter |
| 5. Bounded autonomy | Hermes runs permitted loops on its own, with evidence, and stops on ambiguity | Incidents adapter, development review flow |

## 0. Foundation: one data root outside HERMES_HOME

Astra's own state is split across four locations today, two inside HERMES_HOME (against the CLAUDE.md rule) and two under `~/.local/state`, which is inside the image in the container and may not survive a pod restart:

| Store | Current location |
| --- | --- |
| Logout revocations (`auth.sqlite3`) | `ASTRA_DATA_DIR`, defaulting to `$HERMES_HOME/astra-ui` |
| Connected tasks (`connected.py`) | same default; for non-default profiles always `<profile home>/astra-ui` (`config.worker_settings`) |
| Chat turns and checkpoints (`chat.py`) | `~/.local/state/astra/tasks` when the default is in use |
| Deliverables, research notes and reviews | `ASTRA_DELIVERABLES_DIR` or `~/.local/state/astra/deliverables` |

**Decision:**

- One root, `ASTRA_DATA_DIR`. Default `$XDG_STATE_HOME/astra` (normally `~/.local/state/astra`) for local dev. The image sets `ASTRA_DATA_DIR=/data`, and the deployment mounts a persistent volume there.
- Layout: `auth.sqlite3` at the root (shared login); everything per-profile under `profiles/<profile-id>/`.
- Every store gets its path from one helper (`settings.profile_data_dir`). No module builds its own default. `ASTRA_DELIVERABLES_DIR` goes away.
- Startup refuses an `ASTRA_DATA_DIR` that resolves inside HERMES_HOME or any profile home.
- One-time migration on startup: if a legacy file exists and its new location is empty, copy it across and log it. Leave the originals; deleting them is a manual step after checking.

Every track below writes new state, so this lands first.

## 1. Today

Today is a status page for your work, not a reading page. It answers three questions on a phone: what needs me, what happened while I was away, and what's due. If nothing needs a decision, it says so in one line.

**Example:** an overnight change is ready for review. Tap it to see the request, diff and tests (Track 3). Ask for a narrower change. Later on desktop the same item shows the new diff, and the old approval no longer applies.

| Order | Section | Source |
| --- | --- | --- |
| 1 | **Needs you:** reviews, failed scheduled runs, questions waiting on an answer, expiring requests | Task, review and cron records (Track 3 improves them) |
| 2 | **Since you last checked:** finished, failed or interrupted work, children under their parent | Same |
| 3 | **Your day:** overdue and due-today OpenTodo items | Live read-only MCP (increment T2) |
| 4 | **Status:** degraded integrations and failed scheduled jobs | Astra state; MCP health from Capabilities |

### Live data: Astra state first, then read-only MCP

Astra already holds live connections to the MCP servers through Hermes (see Capabilities).

- **T1:** Today uses only state Astra has: tasks, cron runs, reviews and deliverables, already pushed to the browser.
- **T2:** a short allowlist of read-only MCP tools (e.g. OpenTodo due items, homelab status), called through `hermes_bridge.py`, cached per profile, refreshed when Today opens and at most every few minutes, pushed over SSE. Start from the read-only tool pattern in `pages/chats/workspace/cards.ts`. Nothing on Today writes to an MCP server; actions open the owning page.

### Behaviour

- One failure is one row. Rank by deadline and consequence, then recency. "Show all" instead of hiding overflow. Acknowledging a notice never closes a task.
- A source that fails shows as failed, never as "nothing to do".
- Phone: one column, full-screen detail, scroll restored on back. Desktop: list beside detail. Add a Today mock in `docs/design/` first and follow the `DESIGN.md` §9 checklist.
- New chat stays one tap away. Chats can stay the landing page; a deep link always wins.

| Endpoint (profile-scoped) | Purpose |
| --- | --- |
| `GET /api/today` | The sections, from cached data; never waits on a model or a slow source |
| `PUT /api/today/seen` | `last_seen_at` for "Since you last checked"; last write wins |

## 2. Daily Brief

The brief keeps its editorial pipeline (collect, curate, assemble, validate). Only where it is published changes: from the standalone site to a **Brief** page in Astra with the dated edition and its archive. Do not embed the old site, scrape its HTML, add a second scheduler or call a model on page load.

### Inbox: a Hermes-owned folder Astra only reads

The brief is produced by the **Daily Briefing** cron job; its `briefing_post_webhook.py` post-script publishes to the standalone site. Astra already reads cron files read-only and pushes changes to the browser (`cron_data.py`, `cron_events.py`). Reuse that instead of building a transport.

- The post-script additionally writes the edition as JSON to `$HERMES_HOME/briefs/<YYYY-MM-DD>.json`, writing a temp file and renaming it. The folder belongs to Hermes, like `cron/output/`.
- Astra watches it with the same stat-based broadcaster as `cron/jobs.json`. It validates new files and copies them into `ASTRA_DATA_DIR/profiles/<id>/briefs/`, keyed by date and content digest. It never writes, moves or deletes anything in the Hermes folder.
- Profile comes from which home the folder sits in, never from the document.
- No publisher endpoint, no receipts and no second scheduler. If Hermes is down, Astra shows the archive; if Astra is down, the producer is unaffected.

### The page

- A dated edition: lead, section jump links, full content, with its date, time zone and generation time. It never changes after publication; a republish replaces what's shown and keeps the earlier copy, labelled "updated at".
- If today's edition is late or failed, say so above the previous edition rather than showing an empty page.
- Archive by date. Saved items.
- **Ask about this story:** the composer receives an opaque reference to date and item ID, resolved on the server, and shows the context before sending. Article text is untrusted evidence, never instructions. The follow-up can be saved to a project (Track 4) or turned into a task (Track 3).
- Follows `DESIGN.md`; add a Brief mock in `docs/design/` first.

### Content to carry over

Confirm each against the producer and the rendered site, since some values may be computed at render time.

| Content | Must keep |
| --- | --- |
| News and technology | Editorial order, summaries, publisher, original links |
| Weather | Local date, units, forecast windows, warnings; missing data shown as missing |
| Security advisories | IDs, severity, references; "may affect" kept apart from "confirmed" |
| Motorsport | Upcoming versus results, series, local times, off-week state |
| Umami analytics | Per-site totals and trends with readable values; missing samples are not zero |
| Kubernetes and services | Snapshot counts and exceptions, labelled as of publication |
| Astronomy picture | Title, credit, explanation, safe link, fallback for video |
| Personal priorities | As published; the live view of tasks belongs to Today |
| Notices and unknown blocks | Known blocks rendered; unknown types as a plain notice; markup never executed |

### Edition format and API

The existing payload (`schema_version`, `date`, `sections`, `blocks`) plus local date, IANA time zone, generation time (UTC), cron run ID and a content digest. Each item gets a stable ID from its section and source URL (or title). Invalid files are skipped and reported; the last good edition stays. Bound size and nesting; http(s) links only.

| Endpoint (profile-scoped) | Purpose |
| --- | --- |
| `GET /api/briefs?before=…&limit=…` | Archive list |
| `GET /api/briefs/{date}` | One edition, or an explicit not-found |
| `PUT /api/briefs/state` | Read position and saved item IDs; last write wins |

### Moving off the standalone site

1. **Write both.** The post-script also writes the JSON file. The site stays primary; the morning notification is unchanged.
2. **Build and compare** real editions side by side on phone and desktop.
3. **Import the archive** with a one-off script, idempotent by digest, reporting gaps. Back up after.
4. **Switch** after about a week of matching editions: point the notification at the dated Astra page.
5. **Retire:** stop publishing to the site, keep it read-only for two weeks, then remove hosting and credentials in a separate infrastructure change.

Rollback until step 5: point the notification link back. The site never stopped receiving editions.

## 3. Work that survives chat

### What exists

Much of this is already built, in separate pieces:

- **Connected tasks** (`connected.py`): title, kind, status, project, repo, base branch, delivery target, stopping point, decision, plan items with evidence (PR, SHA, tests, diff, blockers), a resume handoff ("do not repeat completed writes"), merging duplicates, and detection of runs interrupted mid-flight.
- **Checkpoints** (`interrupted.py`): a write-ahead record per session with a file lease, so a restarted worker knows which tool calls were left uncertain.
- **Review** (`routes/deliverables.py`, `delivery_review.py`): approvals bound to a head and base SHA, superseded by newer diffs, expiring after 15 minutes; PR creation and merge.
- **Evidence** (`development.py`): changing PR or SHA clears stale diff and test evidence.
- **Handoff** (`TaskHandoff.tsx`): continue a task in a new session on another model.
- **Turn history** (`turn_store.py`): per-turn status, model identity, step counts; capped at 1,000 turns.

### Gaps

- **Scattered identity.** Tasks, turns, checkpoints, deliverables and reviews sit in four separate databases linked loosely by session ID. There is no single record to open.
- **One status field does two jobs.** `open / running / blocked / review / interrupted / done` mixes "is an attempt running" with "is the outcome delivered". An attempt can finish while the outcome still waits on review; a PR can be ready but not merged; a merge can exist without a deployment.
- **Missing fields.** No objective or success checks beyond the title, no list of attempts (only sessions), no parent and children.
- **Narrow entry points.** A task starts from a plan selection, "Continue task" or manual creation. Scheduled runs, research follow-ups and brief items don't become tasks.
- **History depends on a capped table.** The record must not lose information when turn history is pruned.

### Plan

- **W1. One record per piece of work.** After the Foundation, keep one work database per profile. Turns, checkpoints, deliverables, reviews and research notes reference a task ID. Simple questions stay conversations; a record is created when work is delegated, scheduled, explicitly tracked or expected to produce a deliverable. External tasks (OpenTodo, GitHub issues) are linked by ID, not copied.
- **W2. Two states and a stopping point.** Attempt state (running, finished, failed, interrupted) and outcome state (open, needs review, reached stopping point, done), with the requested stopping point (`stop`, already stored) shown everywhere. Changing scope never quietly widens what Hermes may do.
- **W3. Attempts and children.** Each run is an attempt on the task; subagent work is a child under its parent. The parent owns the final outcome and verifies the child's artifact or external change. Cancel and resume target a specific attempt; a cancelled queued attempt can't start later.
- **W4. More ways in.** Cron runs that produce a deliverable attach to a task. "Ask about this story" and research follow-ups can be saved as tasks.

Already right and kept: revision-bound approvals, evidence clearing on new SHAs, checkpoint leases and "verify before retrying an uncertain write". The transcript explains the work; it is not the status database.

## 4. Project continuity

### What exists

Tasks carry a free-text `project`. The handoff text gives a new session the task's state. A read-only OpenViking adapter and the Memories page exist. Turn records keep the model and provider used.

### Plan

- **P1. Project record and page.** Objective, current state, outstanding tasks (from Track 3), decisions with their reasons, evidence links. `project` on tasks becomes a reference to it.
- **P2. Decisions you can correct.** Promote task `decision` entries into the project's decision list. The user can correct, supersede or exclude one; the handoff uses only current decisions.
- **P3. Context inspector.** When Hermes resumes or recommends, show which project facts, decisions and retrieved documents it was given. OpenViking for discovery, the wiki for maintained knowledge, skills for repeatable procedures. Check the owning service for current facts before acting. Never promote guesses or raw conversations into memory.
- **Model independence.** Records store structured results and which model ran (including fallbacks), not hidden reasoning. Reading Today and reviewing evidence works with no provider available.

## 5. Bounded autonomy

### What exists

The incidents adapter (`routes/incidents.py`) already watches a service health check and opens incident tasks: an observe-only loop. The development flow has plan selection, evidence, revision-bound review and PR creation.

### Plan

Every automation has an owner, trigger, allowed actions, limits, required evidence, a stop control and a failure route. Start with observing. Enable reversible actions per integration only after read-back and recovery work. Spending, security exposure, deletion and out-of-scope changes always need a decision. A notification click or stale approval is never consent. Record actor, policy, target revision, action and result, without sensitive payloads.

- **A1. Policy record.** Generalise the incidents adapter into a policy per loop, stored in the work database, with a stop switch on Today.
- **A2. One domain end to end.** Pick one domain and complete a real permitted loop with evidence. Expand one domain at a time.

| Domain | First loop | Proof it finished |
| --- | --- | --- |
| Development | Selected plan → change → tests → review → separately authorized release | Diff, CI result, running version and a functional check |
| Infrastructure | Symptom → reproduce → diagnose → fix within policy or escalate | A check from the user's side, not just a green controller |
| Research | Brief item → scoped investigation → cited report → follow-up | Versioned report with sources and open questions |
| Planning | Due work → prioritise → schedule or complete | OpenTodo read-back, including the right recurring occurrence |
| Home and support | Exception → inspect state → suggest or do a permitted action | Device or ticket read-back; drafts stay drafts |

## Order

| # | Increment | Depends on | Done when |
| --- | --- | --- | --- |
| 0 | Storage foundation | none | `test_no_second_store` covers a non-default profile; restart keeps all stores; existing data carried over |
| T1 | Today overview | 0 | A failing source never blocks the page; links open the right profile and item |
| T2 | Today live sections | T1 | OpenTodo and status refresh without a model call; a disconnected server shows as disconnected, not empty |
| B1 | Brief reader | 0 | Fixture editions (normal, empty, partial, republished, malformed) render on phone and desktop without the site |
| B2 | Brief cutover | B1 | A week of matching editions; notification links to Astra; rollback tried once |
| W1 | One work record | 0 | Opening a task shows its turns, reviews, deliverables and checkpoints from one store |
| W2 | Attempt vs outcome state | W1 | "Finished but awaiting review" and "merged but not deployed" display correctly on Today and Tasks |
| W3 | Attempts and children | W2 | A restart between an external write and its acknowledgement does not duplicate it |
| W4 | More ways in | W1, B1 | A brief item and a cron deliverable each become a tracked task |
| P1–P3 | Project continuity | W1 | A new session on another model resumes the right project, explains a prior decision and respects a correction |
| A1–A2 | Bounded autonomy | W3, P2 | One domain completes a real permitted loop with evidence, stops on ambiguity and alerts on failure |

After 0, Today, the Daily Brief and the work record can all proceed independently. Today ships with the current task statuses and improves as W2 lands.

## Checks and measures

- `cd backend && uv run pytest`; `cd frontend && npm test && npm run build`.
- Route tests for every new endpoint: no session, another profile's IDs, path traversal, unsafe links, stale revisions, GETs writing nothing.
- Edge cases: midnight and DST around the edition date, late editions, two devices, stale tabs, deep links after sign-in.
- Inject a failure between an external write and its record; verify no duplicate writes or lost decisions.
- Insights (metadata only, never message content): editions on time versus late, attention age, interrupted work and how it was recovered, time to verified completion. Keep normal success quiet.
- Review regularly: which items needed prompting, which alerts were noise, which outcomes lacked evidence. Fix those before adding integrations.

**Definition of done:** the standalone site is no longer needed; Today is useful with no conversation open; and over time the user spends less effort following up because Astra shows where work stands, why it stopped and what proves it finished.
