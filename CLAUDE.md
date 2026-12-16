# Astra

Web UI + backend replacing `nesquena/hermes-webui` for a single-user Hermes Agent deployment.
**This file and `DESIGN.md` are authoritative.** (The former `BUILD-SPEC.md` is retired; its standing rules are folded into *Rules* below.)

## Layout
- `backend/` — Python 3.12, FastAPI, managed with `uv`. Package name `astra` (`backend/src/astra/`). Entrypoint `astra.main:app`, port **9090**.
- `frontend/` — React + TypeScript + Vite + Mantine, TanStack Query/Virtual, React Router. **npm**. Vite dev server proxies `/api` → `http://127.0.0.1:9090`.
- `deploy/` — Dockerfile + k8s manifests (local only; nothing is applied to the cluster or pushed to HomelabArgoCD).
- `.github/workflows/` — build + push image to `ghcr.io/slamanna212/astra`.

## Local dev data (gitignored, never commit anything from `exampledata/`)
- `exampledata/hermes-home/` — sanitized real `HERMES_HOME` (config.yaml, cron/jobs.json + output/, skills/, memories/, SOUL.md, logs/) plus a copy of the real `state.db`. Use as `HERMES_HOME` in dev.
- `exampledata/hermes-ui-handoff/hermes-agent-src/` — Hermes v0.21.0 source. Put on `PYTHONPATH` in dev (`ASTRA_HERMES_SRC`); in the container it is already in the image.
- `exampledata/hermes-ui-handoff/fixture/state.db` — synthetic DB for fast tests (86 sessions, one 4,413-msg conversation). `real/state.db` = pristine real snapshot.
- `exampledata/hermes-ui-handoff/contract/hermes-api-contract.json` — introspected signatures. Trust over guesses.
- `exampledata/hermes-ui-handoff/audit/*.md` — audits referenced by the spec.
- `exampledata/hermes-webui/` — legacy UI source at deployed tag `exp-v0.52.264`. Legacy line receipts (`/app/api/...`) map to `exampledata/hermes-webui/api/...`. Reuse guard logic (MIT, keep notice); never its storage model.

## Rules
- Never hardcode a HERMES_HOME path; derive everything from config (`HERMES_HOME` env).
- Astra creates no store of its own inside HERMES_HOME. UI-owned state (logout revocations, checkpoints, task metadata) lives only in `ASTRA_DATA_DIR`.
- Read endpoints never mutate Hermes state. Call Hermes only through the side-effect-audited helpers in `astra/hermes_bridge.py`, and pass only the kwargs a live signature accepts.
- Push, don't poll: changes reach the browser over SSE. Polling is only for cheap in-memory state (e.g. `/chat/active`), one shared query per key.
- Blocking work (SQLite, Hermes, subprocesses) never runs on the event loop.
- Charts and aggregates never scan conversation content.
- Surfaces stay scoped: Files covers the workspace root only, Skills covers `$HERMES_HOME/skills` only, and Logs covers the allowlisted Hermes logs only.
- Never print/log/return secrets. `config.yaml` contains live tokens (e.g. MCP server env) — never send config.yaml raw to the browser or logs.
- Browser-facing SQLite reads: `file:...?mode=ro` URI. Never `immutable=1`. Writes only via `hermes_state.SessionDB`.
- Introspect columns/signatures; don't assume.
- Do not make real outbound calls to model providers, OpenViking, or MCP servers without explicit user approval.
- Git: commits go straight to `main`, authored by the user only. **No `Co-Authored-By` / Claude trailers.** Subagents do not commit; the orchestrator commits after verification.
- **UI: `DESIGN.md` (repo root) is the binding design language** for every frontend change: shell, colour/status map, type, `components/ui/` kit, chat, rich cards, motion, and the §9 checklist. Visual reference mocks live in `docs/design/`. Build pages from `frontend/src/components/ui/`; status colours only from `frontend/src/lib/status.ts`.
