# Astra roadmap: from chat to a personal operating system

**Direction · 2026-12-18 · First release: a native Daily Brief in Today**

Astra should let one person direct work across their projects, infrastructure and daily life without becoming the person responsible for keeping an agent on track. Hermes does the work. Astra shows what changed, what needs a decision and what evidence supports the result. A conversation is one way to start work, not the only way to find it again.

This document describes the target product and the sequence for building it. It is not a list of shipped features or permission to change a running installation.

## What a good day looks like

On a phone, open **Today**. The first screen answers three questions: What needs me? What happened while I was away? What matters today? If nothing needs a decision, say so and give the space back to the brief. Do not fill it with routine successful checks.

For example, an overnight change is ready for review. Tap it to see the original request, exact diff and test results. Request a narrower change. Close the app. The next time Astra opens on desktop, the same item shows the revised diff. The old approval cannot apply to the new revision. After a separately authorized rollout, the item shows the running version and the result of a functional check. Tomorrow's brief reports the outcome once.

Below that, read a technology story and ask, “Does this affect any of my projects?” The follow-up starts with that edition, article and source, not a fresh search for a similar headline. Save the resulting research to a project or turn a finding into a task. The next session can explain why the task exists.

**Success test:** leave halfway through either workflow, switch devices or models, and finish without reconstructing the conversation or asking whether the agent finished.

## 1. Build on the existing product

Starting points in Astra at `27ccd78` (source baseline, not a claim about a deployed image):

| Existing surface | Extend it rather than building a parallel system |
| --- | --- |
| [Router](frontend/src/router.tsx#L45) and [profile routing](frontend/src/router.tsx#L87) | The index currently goes to Chats. Add Today within the same profile boundary. Preserve chat URLs, login return paths and direct links. |
| [Tasks](frontend/src/pages/tasks/TasksPage.tsx#L223) | Reuse task and scheduled-job queries. Today shows exceptions and changes; Tasks owns the full queue and history. |
| [Chat workspace](frontend/src/pages/chats/workspace/) | Share typed card bodies, evidence and selection behavior. Do not render a fake transcript to display a brief. |
| [Deliverables](backend/src/astra/routes/deliverables.py#L85) and [Review](backend/src/astra/routes/deliverables.py#L316) | Link to the correct research, artifact version and review. Never infer approval from navigation or a selection. |
| [Application routing](backend/src/astra/app.py#L143) and [design system](DESIGN.md) | Use authenticated profile routes, established page shells, status vocabulary, lists and detail panes. |

The existing briefing process already collects, curates, assembles and validates an edition before publishing, verifying, notifying and recording progress. **Replace the publishing destination, not the editorial pipeline.** Do not embed the old site, scrape its HTML, create a second scheduler or call a model on page load.

## 2. Today: a dated brief plus current state

Keep two clocks visible. **Morning edition** is what was known at publication, with its date, time zone, source timestamps and corrections. **Now** is a small live view refreshed independently. A resolved incident may appear in the morning edition while Now correctly shows it resolved. Never silently rewrite history or offer an obsolete action.

| Reading order | Contents | Primary interaction |
| --- | --- | --- |
| Needs you | Unresolved decisions, revision-specific reviews, consequential failures and expiring requests. Show reason, impact and deadline. | Open the owning workflow; answer, review or defer there. |
| Since you last checked | Verified outcomes, failed or interrupted runs, changed artifacts and work still running. Group children under the parent. | Inspect evidence or resume the same task. |
| Your day | OpenTodo overdue and due-today commitments, priorities and opt-in calendar events where configured. | Open the source task; later support verified completion or rescheduling. |
| Daily Brief | Short editorial lead, section jump links, full edition and archive. Keep reading material available even on a busy day. | Read, inspect a source, ask about an item or save it. |
| System status | Source freshness, degraded integrations, last successful publication and recovery state. | Inspect only the failing component; link to detailed diagnostics. |

Rank by consequence and deadline, then recency. Deduplicate on source identity, not wording. One failed job gets one actionable row and links from related sections. Provide “show all” rather than hiding overflow. Acknowledging a notice never closes a task. Critical alerts retain their independent delivery path; the brief is not a paging system.

On mobile use a single column and full-screen details with restored scroll position. Desktop can keep the list visible beside the selected item. Respect keyboard navigation, visible focus, dark mode, reduced motion and textual status labels. Provide table equivalents for charts. Keep a direct New chat action and allow Chats as a preferred landing page. A deep link always beats the landing preference.

### What must survive the move

| Content | Native behavior and parity check |
| --- | --- |
| News and technology | Preserve editorial order, summaries, relevance, publisher and original links. Distinguish new developments from repeated stories. |
| Weather | Local date, units, forecast windows and warnings. Missing observations are not a benign forecast. |
| Security advisories | Retain identifiers, severity, evidence of relevance and references. Distinguish a possible match from confirmed exposure. |
| Motorsport | Separate upcoming sessions from results; retain series, local times, source links and explicit off-week states. |
| Umami analytics | Per-site totals, comparison windows and trend sparklines with accessible values. Missing samples must not turn into zero traffic. |
| Kubernetes and service health | Preserve snapshot counts and exceptions; label live checks separately. A healthy rollout is not proof a user request works. |
| Astronomy picture of the day | Title, credit, explanation, media type and safe source link. Provide a fallback for video or blocked media. |
| Notices and optional blocks | Support known structured blocks; show a safe unsupported-content notice for unknown types. Never execute markup. |
| Personal priorities and questions | Add current OpenTodo data and unresolved decisions from their owners, not a second editable copy in the edition. Distinguish no tasks from a disconnected source. |

Confirm parity against both the producer and the rendered site: some information may be computed at read time. Inventory archive navigation, saved preferences, feedback, links, media and any site-only data before deciding what to migrate. Record intentional omissions explicitly. Keep real editions, private endpoints and configuration out of this repository.

## 3. Publication and storage contract

```text
Hermes scheduled producer -> validated edition -> private profile inbox
                                                  |
                               Astra importer -> immutable edition archive
                                                  |
   tasks / reviews / runs / integrations -> authenticated Today API -> native UI
```

**Preferred transport:** a dedicated profile-specific inbox on persistent storage when the producer and Astra share a volume. The producer writes a bounded temporary file, flushes it and atomically renames it. A background importer validates and copies it into Astra-owned storage, then issues a receipt. Keep the inbox outside browser-accessible file roots. If storage is not shared, use a narrowly authenticated internal publisher endpoint with the same contract, not browser credentials or a public upload route. Choose one transport per installation.

**Edition v1.** Adapt the existing `schema_version`, `date`, `sections` and `blocks` payload at the boundary. Add a delivery envelope with edition ID, local date, IANA zone, generation time in UTC, run ID, content digest, revision and per-source status. The trusted inbox or publisher identity determines the profile. Never trust a profile supplied inside the document. Each item carries a stable source ID, title, structured body, source references and observation time. Assign deterministic IDs during legacy import. Use canonical content for hashing, excluding attempt timestamps and transport metadata.

- Key editions by profile, local date and revision. Same date and digest returns the existing receipt. Different content for an occupied date is a conflict unless explicitly submitted as a correction against the current revision. Keep the original and label the correction.
- Keep immutable editions separate from user state: read position, saved items, snoozes and acknowledgements. Synchronize state server-side with revision checks across devices. A GET must never mark anything read.
- Store editions and a rebuildable date index under the configured profile data root, not in the Hermes conversation database. Start with atomic files and a single writer per profile. Recover the index and outstanding receipts after restart. Bound payload size, nesting, media and archive pagination. Back up and restore the archive before retiring its predecessor.
- Validate structure, dates, links and required fields. Isolate optional section errors. Report `fresh`, `empty`, `stale`, `failed` or `disabled` with timestamps. Quarantine invalid envelopes without replacing the last good edition. If today's edition is late, show that explicitly above the dated previous edition.
- A successful write is not delivery. Read back the stored edition through the authenticated reader, compare date, revision and digest, then record publication. Track notification separately with a deduplication key. A failed notification retries only notification; an uncertain send is reconciled before retry. Never advance editorial history twice.

### Proposed Astra interfaces

Paths below are relative to the active profile's API. Keep blocking I/O off the event loop. Use the existing authentication, request protections and profile resolution; never fall back to a different profile for a missing edition.

| Endpoint | Responsibility |
| --- | --- |
| `GET /api/today` | Compact current attention, outcomes, commitments, source age and edition reference. Serve cached projections with bounded timeouts; no dependency on a live model. |
| `GET /api/briefs?before=…&limit=…` | Cursor-paged archive with date, revision and completeness. |
| `GET /api/briefs/{date}?revision=…` | Exact edition or latest published revision for that date. Return digest and explicit not-found state. |
| `PUT /api/briefs/{date}/state` | Versioned read/save state only. Validate item identity and return a conflict on stale edits. |

For follow-ups, pass an opaque reference to edition, revision and item through the existing composer. Resolve it server-side within the profile. Show the proposed prompt and attached context before sending. An article is untrusted evidence, never instructions or permission to call tools. No arbitrary action URLs, model-generated scripts or generic execute endpoint. Use safe external links and avoid automatic third-party media requests that disclose reading activity.

## 4. Move off the standalone site without losing a morning

1. **Baseline.** Inventory active sources, time zone, schedule, notification targets, date boundaries, last-good behavior, archives and site-only transformations. Create synthetic fixtures for normal, empty, partial, corrected and malformed days. Record the current delivery contract in a private runbook.
2. **Read-only preview.** Ship the reader behind a profile flag. Replay sanitized editions into a test inbox. Compare section counts, ordering, links, charts, notices and dates on phone and desktop. Keep the index redirect unchanged.
3. **Shadow delivery.** Feed the same validated payload to both destinations. The old publisher remains authoritative for notification and editorial state. Shadow failures alert independently and never trigger another collection, notification or history update.
4. **Archive transfer.** Export original structured editions and any user state privately. Dry-run mapping, report collisions and gaps, then import idempotently with notifications suppressed. Compare per-date digests after normalization, counts, earliest/latest dates and selected rendered samples. Preserve unsupported originals separately. Rehearse restore into an empty installation.
5. **Switch primary.** Proposed gate: seven consecutive scheduled editions verified in Astra, no unexplained content differences, no duplicate alerts, successful recovery drill and confirmed authenticated access from the devices used to read it. Change the publisher target and notification link together. Link to the dated edition, not a moving “latest” URL. Verify login returns to that date. Enable Today as the default for opted-in profiles.
6. **Retire deliberately.** Stop writing new data to the site. Keep its protected archive read-only for a proposed 14-day rollback window. Check bookmarks, notifications, monitors, exports and access paths. Only after acceptance and a verified backup should a separate infrastructure change retire hosting, obsolete credentials and scheduled dependencies. Do not expose Astra publicly to preserve an old URL.

**Rollback:** on missing editions, access failures, incorrect data or a broken notification path, restore the previous target and landing preference. Reuse the validated payload, inspect both receipts and the notification ledger, and replay only missing steps. Never send two morning alerts. If isolation fails, disable the reader immediately and investigate before replay. The producer must remain recoverable even when Astra itself is down.

## 5. Beyond the brief: one durable record of work

The brief is the first consumer of a broader system. Do not make the first release wait for a complete workflow engine.

### Work that survives chat

Extend the existing task identity into a profile-scoped work record. Store objective, constraints, success checks, project, selected plan item IDs, delivery target, owner, parent, attempts, checkpoints, blockers and links to sessions, evidence and decisions. Simple questions stay conversations. Create a record when work is delegated, scheduled, explicitly tracked or expected to produce a deliverable. Link external tasks by ID instead of copying their lifecycle.

Use separate states for execution and delivery. An attempt can finish while the requested outcome still awaits review. A PR can be ready without being merged; a merge can exist without a deployment. Display the requested stopping point throughout. Changing scope does not silently expand authority.

- Persist ordered events and a checkpoint before dispatch. Workers claim a renewable lease. On expiry, reconcile actual external state before retrying. Never blindly replay an irreversible or uncertain operation.
- Track children under the parent, including completion, failure and cancellation. Persist the result before acknowledging delivery. The parent verifies the artifact or external change and owns the final outcome.
- Reconnect by event cursor with a snapshot fallback. Queue, steer, cancel and resume target a specific attempt. Reject stale commands. A cancelled queued attempt cannot start later.
- Store large outputs as versioned artifacts. A workspace presents the plan, tests, diff, review, rollout and functional evidence together. The transcript remains available for explanation, not as the status database.

### Project memory that can be corrected

Give each project an objective, current state, constraints, decisions with rationale, outstanding work and evidence links. Use OpenViking or an equivalent retrieval adapter for discovery, the wiki for maintained knowledge and skills for repeatable procedures. Check the owning service for current facts before acting. Show which context informed a recommendation and let the user correct, supersede or exclude it. Do not promote guesses, raw conversations or transient profile data into durable memory.

Keep records independent of the model provider. Persist structured results, actual model and fallback attribution, not hidden reasoning. When a provider is unavailable, preserve the workspace and use only permitted alternatives. Recheck tool capabilities and data boundaries before resuming. Reading Today and reviewing existing evidence must still work with no provider available.

### Proactive work without constant interruptions

| Domain | First useful loop | Proof of completion |
| --- | --- | --- |
| Development | Selected plan → change → tests → review → separately authorized release | Exact diff, CI revision, running build and functional check as applicable to scope |
| Infrastructure | Detect a symptom → reproduce → diagnose → repair within policy or escalate | Independent user-path check, not just a green controller |
| Research | Brief item → scoped investigation → cited report → follow-up | Versioned report, source IDs, supporting excerpts and unresolved uncertainty |
| Planning | Due work → prioritize → schedule or complete explicitly | OpenTodo read-back, including the correct recurring occurrence |
| Home and support | Surface an exception → inspect current state → suggest or perform a permitted action | Device state or ticket read-back; drafts remain drafts unless sending is authorized |

Every automation needs an owner, trigger, allowed actions, limits, evidence, stop control and failure route. Start with observation. Enable reversible actions per integration only after proving the read-back and recovery paths. Spending, security exposure, irreversible deletion and changes outside agreed scope require a decision. Never treat a recommendation, notification click or stale approval as consent. Record the actor, policy, target revision, action and result without sensitive payloads.

## 6. Delivery order and acceptance gates

Each row is a reviewable increment. File names not linked above are proposed. Keep producer changes and operational cutovers separate from Astra releases.

| Increment | Implementation boundary | Ready when |
| --- | --- | --- |
| A. Edition contract | `docs/briefs.md`, `backend/src/astra/briefs.py`, `backend/tests/test_briefs.py` | Synthetic fixtures cover digest stability, corrections, invalid input, interrupted writes and profile separation. |
| B. Native reader | `backend/src/astra/routes/briefs.py`, `backend/src/astra/app.py`, `frontend/src/router.tsx`, `frontend/src/pages/today/` | Authenticated archive and dated reader render all supported content without the old site or a model. |
| C. Today overview | `backend/src/astra/routes/today.py`, shared Tasks queries, Today page and navigation | Live changes never rewrite an edition. A failed integration does not block the page. Links open the right profile and revision. |
| D. Producer migration | Existing publisher adapter, receipt ledger, archive importer and private runbook | Shadow, archive, switch and rollback gates in section 4 pass. No new site dependency remains. |
| E. Connected work | Task store, workspace cards, Deliverables, Review and completion handling | A brief item becomes tracked work; a restart between an external write and acknowledgement does not duplicate it. |
| F. Project continuity | Project view, retrieval adapter, decision history and context inspector | A new session with another model resumes the correct project, explains a prior decision and respects a correction. |
| G. Bounded autonomy | Policy checks, scheduler integration, recovery controls and Insights | One domain completes a real permitted loop with evidence, stops on ambiguity and alerts independently on failure. Expand one domain at a time. |

A comes first. After A, the producer adapter and B can proceed independently. C can use fixtures while shadow delivery runs. Complete B and C before making Today the default. E can begin independently of infrastructure retirement. F and G depend on durable identity and verified recovery, not on additional card types.

### Verification and operating measures

- Write failing contract tests first. Run `cd backend && python -m pytest` and `cd frontend && npm test && npm run build` in prepared development environments. Report skips and fixture gaps. Add route tests for unauthenticated access, cross-profile IDs, traversal, unsafe links, stale revisions and reads without writes.
- Exercise two profiles and two devices concurrently. Test midnight, daylight-saving changes, late editions, offline sources, stale tabs, sign-out, deep links, keyboard-only use and narrow layouts. Review phone and desktop previews against `DESIGN.md` before release.
- Inject failures after staging, publication, verification, notification and worker handoff. Restore from backup. Verify no duplicate sends, lost decisions or repeated external writes. Check the running revision and a real authenticated read after rollout.
- In Insights track scheduled versus verified editions, lateness, per-section freshness, failed notifications, duplicate suppression, attention age, interrupted work, recovery outcomes and time to verified completion. Use metadata, not message content. Alert on a missed deadline independently of the publisher. Keep normal success quiet.
- Baseline manual follow-ups and time spent reconstructing work before rollout. Review weekly: which items required prompting, which alerts were noise, which decisions were stale, and which outcomes lacked evidence? Fix those before adding integrations.

**Definition of done:** the standalone site is no longer required to produce, read, archive or act on a brief. Today is useful even if no conversation is open. Over time, the user spends less effort following up because Astra can show where work stands, why it stopped and what proves it finished.
