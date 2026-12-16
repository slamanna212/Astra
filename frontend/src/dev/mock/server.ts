/** Answers `/api/...` requests from the preview fixtures. Unknown routes return 404 so gaps show. */
import type { ProfileSummary } from '../../api/profiles';
import type { SessionDetail } from '../../api/types';
import {
  BOTS, CHILD_SESSIONS, CRON_JOBS, MESSAGES, HOUR, NOW, SESSIONS, SKILLS, TASK_HISTORY, insights, logLines, skillDetail,
} from './fixtures';
import { activeTurns, resolvePrompt, send, steer, stop } from './stream';

export interface MockRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface MockResponse {
  status: number;
  body?: unknown;
}

const ok = (body: unknown): MockResponse => ({ status: 200, body });
const none: MockResponse = { status: 204 };
const missing = (what: string): MockResponse => ({ status: 404, body: { detail: `${what} is not in the preview data` } });
const DAY = 86400;
const iso = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString();

function summary(profile: ProfileSummary): ProfileSummary {
  const live = activeTurns().length > 0;
  return { ...profile, running: profile.is_default && live };
}

function sessionsList(query: URLSearchParams): SessionDetail[] {
  const status = query.get('status') ?? 'active';
  const sources = query.getAll('source').flatMap((value) => value.split(','));
  return SESSIONS
    // Like the backend: delegates are left out unless the subagent type is explicitly selected (then flat).
    .filter((s) => s.parent_session_id === null || sources.includes('subagent'))
    .filter((s) => (status === 'archived' ? s.archived : status === 'all' ? true : !s.archived && !s.hidden))
    .filter((s) => !sources.length || (s.source !== null && sources.includes(s.source)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.last_activity_at ?? 0) - (a.last_activity_at ?? 0));
}

function titleOf(sessionId: string) {
  return SESSIONS.find((s) => s.id === sessionId)?.title ?? null;
}

function tasks() {
  const active = activeTurns().map((turn, index) => {
    // Pair tool.started/completed by name, like the backend's Turn.count_tool.
    const steps = { done: 0, failed: 0, running: 0, total: 0 };
    const open: string[] = [];
    for (const entry of turn.log) {
      const data = entry.data as { event?: string; name?: string; is_error?: boolean };
      if (entry.type !== 'tool' || !data.event) continue;
      if (data.event === 'tool.started') { steps.total += 1; steps.running += 1; open.push(data.name ?? 'tool'); }
      if (data.event === 'tool.completed') {
        const at = open.indexOf(data.name ?? 'tool');
        if (at >= 0) { open.splice(at, 1); steps.running -= 1; }
        if (data.is_error) steps.failed += 1; else steps.done += 1;
      }
    }
    return {
      turn_id: `live-${turn.sessionId}`, session_id: turn.sessionId, operation: 'chat', status: turn.waiting ? 'waiting' : 'running',
      started_at: turn.started, duration_ms: Date.now() - turn.started * 1000, seq: index + 1, title: titleOf(turn.sessionId),
      steps, step: open.at(-1) ?? null,
      identity: { provider: 'openai-codex', model: 'gpt-5.2', quota: { '5h': [72, 100] as [number, number] } },
    };
  });
  // A browser run that is always mid-way, so the Browser filter and row have something to show.
  const browser = {
    turn_id: 'live-browser', session_id: 'live-turn', operation: 'chat', status: 'running', started_at: NOW - 64,
    duration_ms: Date.now() - (NOW - 64) * 1000, seq: 99, title: 'Checking Grafana performance dashboard',
    steps: { done: 6, failed: 0, running: 1, total: 7 }, step: 'browser_click', identity: null,
  };
  return { active: [...active, browser], history: TASK_HISTORY.map((task) => ({ ...task, title: titleOf(task.session_id) })) };
}

const server = (name: string, description: string, count: number, extra: object = {}) => ({
  name, description, status: 'ok', configured: true, reachable: true, registered: true, count, available: true, last_success: iso(600), ...extra,
});

const CAPABILITIES = {
  warning: null,
  servers: [
    server('homelab-mcp', 'Kubernetes, Argo CD, workloads, storage, alerts', 38),
    server('home-assistant', 'Entities, automations, controls', 27),
    server('opentodo', 'Tasks and projects', 14),
    server('openviking', 'Long-term knowledge and memory', 9, { available: null }),
    server('cloudflare-api', 'Cloudflare management', 52),
    server('orbit', 'Clients and tickets', 0, { status: 'degraded', reachable: false, registered: null, available: null, last_success: null }),
    server('cloudflare-docs', 'Cloudflare developer docs', 4),
    server('kcwed', 'Wedding site admin', 6),
    server('discord-sender', 'Post to Discord channels', 2),
  ],
  tools: ['terminal', 'read_file', 'write_file', 'web_search', 'web_extract', 'delegate_task', 'present_workspace', 'clarify', 'kubectl_get', 'tool_search'],
  context: {
    profile: 'default', workspace: '/workspace', memory: ['MEMORY.md (present)', 'USER.md (present)', 'openviking (configured)'], skills: SKILLS.map((s) => s.name), model: 'Codex · gpt-5.2', compression: true,
    sessions: [
      { id: 'live-turn', title: 'Homelab restarts overnight', model: 'gpt-5.2', tools: ['terminal', 'kubectl_get', 'read_file'], compressions: 2, threshold: 160_000, context_tokens: 124_000, context_length: 200_000 },
      { id: 'rich-cards', title: 'Cluster review and decisions', model: 'gpt-5.2', tools: ['terminal'], compressions: 0, threshold: 160_000, context_tokens: 48_000, context_length: 200_000 },
    ],
  },
};

const BROWSER = [
  { id: 'b1', session_id: 'live-turn', session_title: 'Homelab restarts overnight', turn_id: 'a91f03c2e4', state: 'running', active: true, steps: 7, started: NOW - 64, current: 'click · Disk I/O panel', events: [
    { step: 1, state: 'ready', label: 'navigate · grafana.lan', ms: 823 }, { step: 2, state: 'ready', label: 'wait · dashboard loaded', ms: 1204 },
    { step: 3, state: 'ready', label: 'select · last 6 hours', ms: 342 }, { step: 4, state: 'ready', label: 'read', ms: 611 },
    { step: 5, state: 'ready', label: 'scroll', ms: 208 }, { step: 6, state: 'ready', label: 'read', ms: 930 },
  ] },
  { id: 'b3', session_id: 'orbit-triage', session_title: 'kcwed admin', turn_id: 'c03e9d1a77', state: 'login required', active: true, steps: 2, started: NOW - 200, current: null, events: [
    { step: 1, state: 'ready', label: 'navigate · admin.kcwed.com', ms: 1400 }, { step: 2, state: 'login required', label: 'read', ms: 500 },
  ] },
  { id: 'b2', session_id: 'failed-turn', session_title: 'Rotate the Cloudflare token', turn_id: 'turn-cf', state: 'timeout', active: false, steps: 4, started: NOW - 6 * DAY, current: null, events: [
    { step: 1, state: 'ready', label: 'navigate · dash.cloudflare.com', ms: 1100 }, { step: 2, state: 'ready', label: 'click · API Tokens', ms: 300 },
    { step: 3, state: 'ready', label: 'type', ms: 700 }, { step: 4, state: 'timeout', label: 'click · Roll', ms: 30000 },
  ] },
];

const sqlTime = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString().slice(0, 19).replace('T', ' ');

const AUDIT_V1 = '# Astra architecture audit\n\nRevision 1\n\n## 1. Profile isolation\n\nProfiles swap environment variables inside one process.\n\n## 2. Turn tracking\n\n- Turns are tracked in memory\n';
const AUDIT_V2 = '# Astra architecture audit\n\nRevision 2\n\n## 1. Profile isolation\n\nNon-default profiles run in an isolated worker.\n\n## 2. Turn tracking\n\n- Explicit turn IDs for cancellation and completion\n- Task history persisted outside the browser\n';
const AUDIT_V3 = "# Astra architecture audit\n\nRevision 3 · revised after review\n\n### 1. Profile isolation\n\nNon-default profiles now run in an isolated worker over a private Unix socket. That's a stronger boundary than swapping global environment variables in one process. It's process isolation, not a separate Kubernetes security boundary.\n\n### 2. Turn tracking\n\n- Explicit turn IDs for cancellation and completion\n- Task history persisted outside the browser\n- Waiting states surfaced to Task center\n\n```\nUser request → Astra turn tracking → Hermes Agent\n├─ execution state · cancellation · live activity\n```\n";

const REVISION_TEXT: Record<string, string> = {
  a3: AUDIT_V3, a2: AUDIT_V2, a1: AUDIT_V1,
  k2: '# Kubernetes migration plan\n\n1. Move Longhorn volumes\n2. Cut over ingress\n3. Retire the old node pool\n',
  k1: '# Kubernetes migration plan\n\n1. Move Longhorn volumes\n2. Cut over ingress\n',
  g1: '{"dashboard":"grafana","p95_ms":412,"panels":[{"name":"CPU","ok":true},{"name":"Disk I/O","ok":false}]}',
  l1: '# Longhorn rebuild notes\n\nReplica rebuilds throttle at 5 concurrent per node.\n',
};

const REVISIONS = [
  { id: 'a3', path: 'reports/astra-architecture-audit.md', session: 'subagents', session_title: 'Parallel security audit', created: sqlTime(2 * HOUR), version: 3, size: 41_200 },
  { id: 'a2', path: 'reports/astra-architecture-audit.md', session: 'subagents', session_title: 'Parallel security audit', created: sqlTime(5 * HOUR), version: 2, size: 38_900 },
  { id: 'a1', path: 'reports/astra-architecture-audit.md', session: 'subagents', session_title: 'Parallel security audit', created: sqlTime(DAY), version: 1, size: 21_000 },
  { id: 'k2', path: 'plans/k8s-migration-plan.md', session: 'rich-cards', session_title: 'Cluster review and decisions', created: sqlTime(DAY + 3 * HOUR), version: 2, size: 6_400 },
  { id: 'k1', path: 'plans/k8s-migration-plan.md', session: 'rich-cards', session_title: 'Cluster review and decisions', created: sqlTime(2 * DAY), version: 1, size: 5_100 },
  { id: 'g1', path: 'reports/grafana-performance.json', session: 'subagents', session_title: 'Parallel security audit', created: sqlTime(2 * HOUR + 300), version: 1, size: 2_300 },
  { id: 'l1', path: 'notes/longhorn-rebuild-notes.md', session: 'research', session_title: 'Longhorn replica rebuild research', created: sqlTime(3 * HOUR), version: 1, size: 1_800 },
];

const REVIEWS = [
  { id: 'rv1', sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', base_sha: '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432', status: 'changes requested', comment: 'frontend/src/lib/busyTurnQueue.ts new:12 — what if the turn is cancelled first?', proposal: { repo: 'slamanna212/Astra', base: 'main', head: 'agent/queue-v1', title: 'Queue messages while a turn runs' } },
  { id: 'rv0', sha: 'ffe1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d', base_sha: '0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b', status: 'opened', url: 'https://github.com/slamanna212/HomelabArgoCD/pull/41', proposal: { repo: 'slamanna212/HomelabArgoCD', base: 'main', head: 'astra/longhorn-wait', title: 'Tune replica replenishment wait' } },
];

const hunk = (start: number, lines: string[]) => {
  let old = start;
  let next = start;
  return [{ text: `@@ -${start},${lines.length} +${start},${lines.length} @@` }, ...lines.map((text) => {
    if (text.startsWith('+')) return { text, new: next++ };
    if (text.startsWith('-')) return { text, old: old++ };
    return { text, old: old++, new: next++ };
  })];
};

function reviewDiff() {
  const files = [
    { path: 'frontend/src/pages/chats/ChatComposer.tsx', status: 'modified', lines: hunk(201, [
      ' const busy = running && !draft.trim();', '- if (running) queue.push(draft);', "+ if (running && mode === 'queue') {",
      '+   await queue.whenSettled(turnId);', '+   queue.push({ text: draft, after: turnId });', '+ }', " setDraft('');", ' return true;',
    ]) },
    { path: 'frontend/src/lib/busyTurnQueue.ts', status: 'added', lines: hunk(1, ['+export class BusyTurnQueue {', '+  private items: Queued[] = [];', '+  push(item: Queued) { this.items.push(item); }', '+}']) },
    { path: 'frontend/src/pages/chats/SessionPane.tsx', status: 'modified', lines: hunk(88, [' const queue = useQueue(sessionId);', '- const stale = useStaleQueue();', '+ const pending = queue.pending();', ' return null;']) },
    { path: 'frontend/src/pages/chats/transcript/LiveTurnRow.tsx', status: 'modified', lines: hunk(40, [' <StepProgress counts={counts} />', '+ <QueuedChips items={queued} />']) },
    { path: 'frontend/src/lib/staleQueue.ts', status: 'removed', lines: hunk(1, ['-export function useStaleQueue() {', '-  return [];', '-}']) },
    { path: 'frontend/src/lib/busyTurnQueue.test.ts', status: 'added', lines: hunk(1, ["+it('keeps order', () => {", '+  expect(true).toBe(true);', '+});']) },
  ];
  const created = Math.floor(Date.now() / 1000);
  return {
    id: 'c0ffee00c0ffee00c0ffee00c0ffee00', sha: '71749842a1b2c3d4e5f60718293a4b5c6d7e8f90', base_sha: '0f1e2d3c4b5a69788796a5b4c3d2e1f00a1b2c3d',
    files, blockers: [], expires_at: created + 900,
    additions: files.reduce((n, f) => n + f.lines.filter((l) => l.text.startsWith('+')).length, 0),
    deletions: files.reduce((n, f) => n + f.lines.filter((l) => l.text.startsWith('-')).length, 0),
  };
}

const FILES = [
  { name: 'notes', path: 'notes', is_dir: true, is_symlink: false, size: 0, mtime: NOW - DAY, mime: null },
  { name: 'reports', path: 'reports', is_dir: true, is_symlink: false, size: 0, mtime: NOW - 600, mime: null },
  { name: 'README.md', path: 'README.md', is_dir: false, is_symlink: false, size: 1840, mtime: NOW - 2 * DAY, mime: 'text/markdown' },
  { name: 'cluster.yaml', path: 'cluster.yaml', is_dir: false, is_symlink: false, size: 920, mtime: NOW - 5 * DAY, mime: 'application/yaml' },
];

/** The same windowing the real endpoint does: newest page, or before/after/around an id. */
function messageWindow<T extends { id: number }>(all: T[], query: URLSearchParams) {
  const limit = Number(query.get('limit') ?? 100);
  const before = query.get('before_id');
  const after = query.get('after_id');
  const around = query.get('around_id');
  let items: T[];
  if (before) items = all.filter((m) => m.id < Number(before)).slice(-limit);
  else if (after) items = all.filter((m) => m.id > Number(after)).slice(0, limit);
  else if (around) {
    const at = Math.max(0, all.findIndex((m) => m.id === Number(around)));
    items = all.slice(Math.max(0, at - Math.floor(limit / 2)), at + Math.ceil(limit / 2));
  } else items = all.slice(-limit);
  const first = items[0]?.id;
  const last = items.at(-1)?.id;
  return {
    items,
    has_older: first !== undefined && all.some((m) => m.id < first),
    has_newer: last !== undefined && all.some((m) => m.id > last),
    oldest_id: first ?? null,
    newest_id: last ?? null,
  };
}

export function handle(req: MockRequest): MockResponse {
  const { method, query, body } = req;
  const path = req.path.replace(/^\/api/, '').replace(/^\/profiles\/[^/]+(?=\/)/, '');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const [head, id, sub, extra] = parts;
  const input = (body ?? {}) as Record<string, unknown>;

  switch (head) {
    case 'auth':
      return id === 'me' ? ok({ authenticated: true }) : none;
    case 'health':
      return ok({ status: 'ok', version: 'preview', state_db: { ok: true } });
    case 'status':
      return ok({ version: 'preview', hermes_home_exists: true, state_db_ok: true, session_count: SESSIONS.length, journal_mode: 'wal', hermes_src_configured: true, hermes_importable: true });
    case 'bots':
    case 'profiles': {
      if (!id) return ok({ profiles: BOTS.map(summary) });
      const profile = BOTS.find((b) => b.name === id);
      if (!profile) return missing(`Bot ${id}`);
      if (sub === 'model-options') return ok({ model: profile.model, provider: profile.provider, aliases: [], providers: ['openai-codex', 'anthropic', 'openrouter'] });
      if (method === 'PATCH') Object.assign(profile, input);
      return ok(profile);
    }
    case 'sessions': {
      if (!id) {
        if (method === 'POST') {
          const created: SessionDetail = { ...SESSIONS[0]!, id: `new-${Date.now()}`, title: null, started_at: Date.now() / 1000, last_activity_at: Date.now() / 1000, message_count: 0, tool_call_count: 0, pinned: false, last_activity_description: null };
          SESSIONS.unshift(created);
          MESSAGES[created.id] = [];
          return ok(created);
        }
        return ok({ items: sessionsList(query), next_cursor: null });
      }
      if (id === 'count') return ok({ count: sessionsList(query).length });
      const session = SESSIONS.find((s) => s.id === id);
      if (!session) return missing(`Session ${id}`);
      if (sub === 'messages') {
        const items = MESSAGES[id] ?? [];
        if (extra) return ok(items.find((m) => String(m.id) === extra) ?? items[0]);
        return ok(messageWindow(items, query));
      }
      if (sub === 'children') return ok({ items: CHILD_SESSIONS[id] ?? [] });
      if (method === 'PATCH') Object.assign(session, input);
      if (method === 'DELETE') {
        SESSIONS.splice(SESSIONS.indexOf(session), 1);
        return none;
      }
      return ok(session);
    }
    case 'chat': {
      if (id === 'active') return ok({ turns: activeTurns().map((t) => ({ session_id: t.sessionId, operation: 'chat', waiting: t.waiting !== null })) });
      if (sub === 'options') return ok({ default_model: 'gpt-5.2', default_provider: 'openai-codex', session_model: null, session_provider: null, models: [{ name: 'gpt-5.2', provider: 'openai-codex' }, { name: 'gpt-5.2-mini', provider: 'openai-codex' }, { name: 'claude-sonnet-5-5', provider: 'anthropic' }], providers: ['openai-codex', 'anthropic'] });
      if (sub === 'send') return send(id!, String(input.message ?? '')) ? ok({ running: true }) : { status: 409, body: { detail: 'A turn is already running' } };
      if (sub === 'stop') { stop(id!); return none; }
      if (sub === 'steer') { steer(id!, String(input.text ?? '')); return none; }
      if (sub === 'answer') { resolvePrompt(id!, String(input.answer ?? '')); return none; }
      if (sub === 'approve') { resolvePrompt(id!, String(input.choice ?? 'once')); return none; }
      if (sub === 'compact' || sub === 'regenerate') return send(id!, 'Regenerate that answer') ? ok({ running: true }) : none;
      return missing(path);
    }
    case 'tasks':
      return ok(tasks());
    case 'search': {
      const needle = (query.get('q') ?? '').toLowerCase();
      const items = Object.entries(MESSAGES).flatMap(([sessionId, list]) => list
        .filter((m) => typeof m.content === 'string' && needle && m.content.toLowerCase().includes(needle))
        .slice(0, 3)
        .map((m) => ({ session_id: sessionId, session_title: SESSIONS.find((s) => s.id === sessionId)?.title ?? null, source: 'webui', message_id: m.id, role: m.role, timestamp: m.timestamp, snippet: String(m.content).slice(0, 160) })));
      return ok({ items, next_cursor: null });
    }
    case 'cron': {
      if (!id) return ok({ items: CRON_JOBS });
      const job = CRON_JOBS.find((j) => j.id === id);
      if (!job) return missing(`Job ${id}`);
      if (sub === 'output') {
        if (extra) return ok({ filename: extra, content: '# Morning brief\n\n- 1 overdue task\n- Back door unlocked\n', truncated: false });
        return ok({ items: [0, 1, 2].map((i) => ({ filename: `${iso(i * DAY).slice(0, 10)}.md`, timestamp: iso(i * DAY), size_bytes: 1200, mtime: NOW - i * DAY })), next_cursor: null, executions: [] });
      }
      if (sub === 'run') return ok({ accepted: true });
      if (sub === 'pause') Object.assign(job, { enabled: false, state: 'paused', paused_at: new Date().toISOString() });
      if (sub === 'resume') Object.assign(job, { enabled: true, state: 'scheduled', paused_at: null });
      if (method === 'PATCH') Object.assign(job, input);
      return ok(job);
    }
    case 'skills': {
      if (!id) return ok({ items: SKILLS, categories: [...new Set(SKILLS.map((s) => s.category).filter(Boolean))] });
      const skill = SKILLS.find((s) => (s.category === id && s.name === sub) || (s.category === null && s.name === id));
      return skill ? ok(skillDetail(skill)) : missing(`Skill ${path}`);
    }
    case 'insights':
      return ok(insights());
    case 'logs':
      return ok({ file: query.get('file') ?? 'agent.log', lines: logLines(), truncated: false, total_bytes: 48_000, mtime: NOW });
    case 'files':
      if (id === 'content') {
        const p = query.get('path') ?? 'README.md';
        return ok({ meta: { path: p, name: p.split('/').at(-1), size: 1840, mtime: NOW, mime: 'text/markdown' }, content: '# Workspace\n\nPreview file content.\n', truncated: false, previewable: true, reason: null });
      }
      if (id === 'git') return ok({ repo: true, branch: 'main', head: 'a1b2c3d', upstream: 'origin/main', ahead: 1, behind: 0, staged: 0, unstaged: 2, untracked: 1, conflicted: 0, dirty: true });
      if (id === 'upload') return ok({ path: 'uploads/preview.txt', size: 10 });
      return ok({ path: query.get('path') ?? '', entries: query.get('path') ? [] : FILES, truncated: false });
    case 'terminal':
      return ok({ enabled: false });
    case 'memory':
      return ok({ files: { 'MEMORY.md': '- Homelab runs k3s on three nodes.\n- Grafana needs ≥1Gi memory.\n', 'USER.md': '- Prefers short answers.\n- Never restart services without asking.\n' } });
    case 'openviking':
      if (id === 'health') return { status: 503, body: { detail: 'OpenViking is not part of the preview data' } };
      if (id === 'tree') return ok({ uri: query.get('uri') ?? 'viking://', items: [] });
      if (id === 'stat') return ok({ count: 0 });
      return missing('OpenViking');
    case 'capabilities':
      return ok(CAPABILITIES);
    case 'browser-activity':
      if (!id) return ok(BROWSER);
      if (sub === 'preview') {
        // A dashboard-ish layout: two wide panels, three below, the clicked one highlighted.
        return ok({ boxes: [[0.02, 0.03, 0.47, 0.42, 0], [0.51, 0.03, 0.47, 0.42, 0], [0.02, 0.5, 0.31, 0.46, 0], [0.35, 0.5, 0.31, 0.46, 1], [0.68, 0.5, 0.3, 0.46, 0]] });
      }
      return ok({ rows: [['Volume', 'Read IOPS', 'Write IOPS'], ['pvc-71a', '412', '1,208'], ['pvc-9c2', '88', '96'], ['pvc-e10', '1,940', '2,310']] });
    case 'deliverables':
      if (!id) return ok(REVISIONS);
      if (id === 'review') {
        if (sub === 'history') return ok(REVIEWS);
        if (sub === 'diff') return ok(reviewDiff());
        if (sub === 'changes') return ok({ comment: input.comment });
        if (sub === 'approve') return ok({ url: 'https://github.com/slamanna212/Astra/pull/99' });
        return missing('Review action');
      }
      if (method === 'POST') return { status: 400, body: { detail: 'Saving revisions is not part of the preview data' } };
      return ok({ ...REVISIONS.find((r) => r.id === id), text: REVISION_TEXT[id] ?? '' });
    default:
      return missing(path);
  }
}
