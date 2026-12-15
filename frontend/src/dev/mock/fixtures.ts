/**
 * Dev-only preview data (`npm run dev:mock`). Never bundled into a production build: main.tsx
 * loads this folder only when VITE_ASTRA_MOCK is set. All content is invented.
 */
import type { ProfileDetail } from '../../api/profiles';
import type {
  ChildSession,
  CronJob,
  InsightsResponse,
  LogEntry,
  Message,
  SessionDetail,
  SkillDetail,
  SkillSummary,
  ToolCall,
} from '../../api/types';

export const NOW = Math.floor(Date.now() / 1000);
const MIN = 60;
export const HOUR = 3600;
const DAY = 86400;
const iso = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString();

// ---- Bots -----------------------------------------------------------------

const bot = (name: string, title: string, extra: Partial<ProfileDetail> = {}): ProfileDetail => ({
  name, title, description: '', role: null, avatar_url: null, has_avatar: false, model: 'gpt-5.2', provider: 'openai-codex',
  is_default: false, hidden: false, section: null, color: null, bot_session_id: null, running: false, updated_at: NOW - HOUR,
  preview: null, message_count: 0, unread: false, credentials_ready: true, soul: 'You are a careful homelab operator.', ...extra,
});

export const BOTS: ProfileDetail[] = [
  bot('default', 'Astra', { description: 'Home and homelab assistant', is_default: true, message_count: 412 }),
  bot('work', 'Orbit', { description: 'Ticket triage for Orbit', color: '#6D5BD0', role: 'worker', message_count: 96 }),
  bot('writer', 'Quill', { description: 'Drafts and edits', color: '#C2410C', credentials_ready: false }),
];

// ---- Sessions ---------------------------------------------------------------

const session = (id: string, title: string, ago: number, extra: Partial<SessionDetail> = {}): SessionDetail => ({
  id, title, display_name: null, source: 'webui', model: 'gpt-5.2', started_at: NOW - ago - HOUR, last_activity_at: NOW - ago,
  ended_at: null, message_count: 12, tool_call_count: 8, input_tokens: 182_000, output_tokens: 9_400, estimated_cost_usd: 0.42,
  pinned: false, archived: false, hidden: false, parent_session_id: null, last_activity_description: null, child_count: 0,
  context_length: 272_000, last_prompt_tokens: 61_000, context_tokens: 61_000, context_tokens_estimated: false, ...extra,
});

export const SESSIONS: SessionDetail[] = [
  session('live-turn', 'Homelab restarts overnight', 20, { last_activity_description: 'kubectl_get · nodes' }),
  session('needs-answer', 'Plex transcoding settings', 4 * MIN),
  session('rich-cards', 'Cluster review and decisions', 25 * MIN, { message_count: 9, tool_call_count: 6 }),
  session('research', 'Longhorn replica rebuild research', 2 * HOUR, { pinned: true }),
  session('many-steps', 'Why did grafana keep restarting?', 3 * HOUR, { tool_call_count: 14 }),
  session('subagents', 'Parallel security audit', 5 * HOUR, { child_count: 2 }),
  session('daily-brief', 'Daily brief', 9 * HOUR, { source: 'cron', model: 'gpt-5.2-mini' }),
  session('orbit-triage', 'Orbit ticket triage', 1 * DAY + 2 * HOUR, { source: 'discord' }),
  session('cli-tests', 'Refactor auth module', 2 * DAY, { source: 'cli' }),
  session('plain-chat', 'Weekend meal plan', 3 * DAY, { source: 'tui', tool_call_count: 0, message_count: 4 }),
  session('failed-turn', 'Rotate the Cloudflare token', 6 * DAY),
  session('old-archived', 'Old migration notes', 20 * DAY, { archived: true }),
  session('old-archived-2', 'Router firmware upgrade', 40 * DAY, { archived: true }),
];

export const CHILD_SESSIONS: Record<string, ChildSession[]> = {
  subagents: [
    { id: 'sub-ports', title: 'Scan exposed ports', display_name: null, started_at: NOW - 5 * HOUR, source: 'subagent', message_count: 14 },
    { id: 'sub-certs', title: 'Check certificate expiry', display_name: null, started_at: NOW - 5 * HOUR, source: 'subagent', message_count: 9 },
  ],
};
for (const [parent, children] of Object.entries(CHILD_SESSIONS)) {
  for (const child of children) SESSIONS.push(session(child.id, child.title ?? '', 5 * HOUR, { source: 'subagent', parent_session_id: parent }));
}

// ---- Messages ---------------------------------------------------------------

let nextId = 1;
export function message(sessionId: string, role: string, content: string, extra: Partial<Message> = {}): Message {
  return {
    id: nextId++, role, content, truncated: false, tool_calls: null, tool_call_id: null, tool_name: null,
    timestamp: (SESSIONS.find((s) => s.id === sessionId)?.last_activity_at ?? NOW) - 60, token_count: null,
    finish_reason: null, reasoning: null, display_kind: null, display_metadata: null, effect_disposition: null,
    active: true, compacted: false, ...extra,
  };
}

const call = (id: string, name: string, args: unknown): ToolCall => ({ id, name, arguments: args, arguments_truncated: false });

/** An assistant turn that calls `tools`, their results, then the final answer. */
function toolTurn(sessionId: string, intro: string, tools: [string, unknown, unknown][], answer: string, user?: string): Message[] {
  const prefix = `${sessionId}-${nextId}`;
  const calls = tools.map(([name, args], i) => call(`${prefix}-${i}`, name, args));
  return [
    ...(user ? [message(sessionId, 'user', user)] : []),
    message(sessionId, 'assistant', intro, { tool_calls: calls, reasoning: 'Start with the cheapest checks, then narrow down.' }),
    ...tools.map(([name, , result], i) => message(sessionId, 'tool', typeof result === 'string' ? result : JSON.stringify(result), {
      tool_call_id: calls[i]!.id, tool_name: name,
    })),
    message(sessionId, 'assistant', answer),
  ];
}

const ws = (kind: string, title: string, rows: Record<string, string>[]) =>
  ({ astra_workspace: 1, kind, title, rows });

export const MESSAGES: Record<string, Message[]> = {
  'live-turn': [
    message('live-turn', 'user', 'Earlier: what changed on the cluster this week?'),
    message('live-turn', 'assistant', 'Two image updates (grafana, longhorn-manager) and an unattended-upgrades kernel patch on node-2.'),
  ],
  'needs-answer': [
    message('needs-answer', 'user', 'Plex keeps buffering on 4K remuxes. Can you fix the transcoder?'),
  ],
  'rich-cards': toolTurn('rich-cards', 'Pulling the cluster state and laying out options.', [
    ['present_workspace', {}, ws('deployment', 'Homelab apps', [
      { name: 'plex', namespace: 'media', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'grafana', namespace: 'monitoring', health: 'Degraded', sync: 'OutOfSync', restarts: '7' },
      { name: 'longhorn-manager', namespace: 'longhorn-system', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'home-assistant', namespace: 'home', health: 'Progressing', sync: 'Synced', restarts: '1' },
      { name: 'immich', namespace: 'media', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'paperless', namespace: 'docs', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'argocd-server', namespace: 'argocd', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'cloudflared', namespace: 'network', health: 'Healthy', sync: 'Synced', restarts: '2' },
      { name: 'vaultwarden', namespace: 'security', health: 'Healthy', sync: 'Synced', restarts: '0' },
      { name: 'prometheus', namespace: 'monitoring', health: 'Degraded', sync: 'Synced', restarts: '4' },
    ])],
    ['present_workspace', {}, ws('decision', 'Before I change anything', [
      { Question: 'Restart grafana now?', Options: 'Yes|After hours' },
      { Question: 'Pin the kernel version on node-2?', Options: 'Pin|Leave it' },
    ])],
    ['present_workspace', {}, ws('plan', 'Remediation plan', [
      { Step: 'Drain node-2', Status: 'done' },
      { Step: 'Rebuild degraded replicas', Status: 'in progress' },
      { Step: 'Pin kernel in unattended-upgrades' },
      { Step: 'Raise grafana memory limit to 1Gi' },
      { Step: 'Uncordon node-2' },
    ])],
    ['present_workspace', {}, ws('incident', 'Firing alerts', [
      { severity: 'critical', alertname: 'KubePodCrashLooping', summary: 'monitoring/grafana-7d9 restarted 7 times in 1h' },
      { severity: 'warning', alertname: 'NodeMemoryHigh', summary: 'node-2 at 91% memory' },
    ])],
  ], 'Grafana is crash-looping on memory, and Prometheus is degraded behind it. Two decisions below before I touch anything.',
  'Give me a status of the cluster and what you would do about it'),
  research: toolTurn('research', 'Searching public docs and issues.', [
    ['web_search', { query: 'longhorn replica rebuild after node reboot' }, {
      success: true, metrics: { degoog: 1, exa: 1, usable: 4, weak: 1 },
      data: { web: [
        { url: 'https://longhorn.io/docs/1.7.0/high-availability/data-recovery/', title: 'Data recovery and replica rebuilding', provider: 'degoog', description: 'How Longhorn rebuilds a replica after its node returns, and what settings control it.' },
        { url: 'https://github.com/longhorn/longhorn/issues/6123', title: 'Replica rebuild loops after unattended reboot', provider: 'exa', description: 'Users report rebuild loops when nodes reboot during a snapshot.' },
        { url: 'https://longhorn.io/docs/1.7.0/references/settings/', title: 'Settings reference', provider: 'degoog', description: 'replica-replenishment-wait-interval and concurrent rebuild limits.' },
      ] },
      sources: [
        { url: 'https://longhorn.io/docs/1.7.0/high-availability/data-recovery/', title: 'Data recovery', provider: 'degoog' },
        { url: 'https://github.com/longhorn/longhorn/issues/6123', title: 'Rebuild loops', provider: 'exa' },
        { url: 'https://longhorn.io/docs/1.7.0/references/settings/', title: 'Settings reference', provider: 'degoog' },
      ],
    }],
    ['web_extract', { urls: ['https://longhorn.io/docs/1.7.0/high-availability/data-recovery/'] }, {
      success: true, metrics: { firecrawl: 1, usable: 2, rejected: 1 },
      results: [
        { url: 'https://longhorn.io/docs/1.7.0/high-availability/data-recovery/', title: 'Data recovery and replica rebuilding', provider: 'firecrawl', characters: 4800, content: 'Longhorn waits replica-replenishment-wait-interval before rebuilding…' },
        { url: 'https://longhorn.io/docs/1.7.0/references/settings/', title: 'Settings reference', provider: 'firecrawl', characters: 12100, content: 'Concurrent replica rebuild per node limit…' },
      ],
      sources: [
        { url: 'https://longhorn.io/docs/1.7.0/high-availability/data-recovery/', title: 'Data recovery', provider: 'firecrawl' },
        { url: 'https://longhorn.io/docs/1.7.0/references/settings/', title: 'Settings reference', provider: 'firecrawl' },
      ],
    }],
  ], 'Longhorn waits `replica-replenishment-wait-interval` (600s by default) before rebuilding, so a node that reboots and comes back within 10 minutes reuses its replica [1]. Rebuild loops after unattended reboots are a known issue when a snapshot is in progress [2]; capping concurrent rebuilds per node avoids the I/O storm [3].',
  'Why do Longhorn replicas rebuild after a node reboot, and how do I stop the storm?'),
  'many-steps': toolTurn('many-steps', 'Checking logs, events and resource limits.', [
    ['kubectl_get', { resource: 'pods', namespace: 'monitoring' }, { output: 'grafana-7d9  0/1  CrashLoopBackOff  7' }],
    ['kubectl_describe', { resource: 'pod/grafana-7d9' }, { output: 'Last State: Terminated (OOMKilled)' }],
    ['read_file', { path: '/var/log/pods/monitoring_grafana/0.log' }, { output: '…' }],
    ['read_file', { path: '/var/log/pods/monitoring_grafana/1.log' }, { output: '…' }],
    ['read_file', { path: '/var/log/pods/monitoring_grafana/2.log' }, { error: 'permission denied' }],
    ['read_file', { path: '/var/log/pods/monitoring_grafana/3.log' }, { output: '…' }],
    ['read_file', { path: '/var/log/pods/monitoring_grafana/4.log' }, { output: '…' }],
    ['kubectl_top', { resource: 'pods', namespace: 'monitoring' }, { output: 'grafana-7d9  12m  498Mi' }],
    ['web_fetch', { url: 'https://grafana.local/api/health' }, { error: '403 forbidden' }],
    ['terminal', { command: 'helm get values grafana -n monitoring' }, { output: 'resources:\n  limits:\n    memory: 512Mi', exit_code: 0 }],
    ['mcp__homelab__get_workload_status', { name: 'grafana' }, { name: 'grafana', ready: 0, desired: 1, restarts: 7 }],
    ['terminal', { command: 'kubectl get events -n monitoring --sort-by=.lastTimestamp' }, { output: 'OOMKilling grafana', exit_code: 0 }],
  ], 'Grafana is OOM-killed at its 512Mi limit; the new dashboards push it to ~600Mi on load. Raising the limit to 1Gi fixes it.',
  'Grafana keeps restarting, find out why'),
  subagents: toolTurn('subagents', 'Splitting this into two parallel checks.', [
    ['delegate_task', { tasks: [{ goal: 'Scan exposed ports on the edge router' }, { goal: 'Check certificate expiry for every ingress' }] }, {
      results: [
        { goal: 'Scan exposed ports on the edge router', status: 'completed', summary: 'Only 443 and 51820/udp are open. Both expected.', model: 'gpt-5.2-mini', duration_seconds: 48, child_session_id: 'sub-ports' },
        { goal: 'Check certificate expiry for every ingress', status: 'failed', summary: 'Could not reach cert-manager API (timeout).', model: 'gpt-5.2-mini', duration_seconds: 91, child_session_id: 'sub-certs' },
      ],
    }],
  ], 'Ports look clean. The certificate check failed to reach cert-manager; I can retry it from inside the cluster.',
  'Run a quick security audit of the edge'),
  'daily-brief': toolTurn('daily-brief', 'Collecting today’s tasks, home state and usage.', [
    ['mcp__opentodo__list_tasks', {}, { tasks: [
      { title: 'Renew car registration', due: new Date((NOW - DAY) * 1000).toISOString().slice(0, 10), priority: 'high' },
      { title: 'Order furnace filter', due: new Date((NOW + 2 * DAY) * 1000).toISOString().slice(0, 10) },
      { title: 'Book dentist', due: new Date((NOW + 9 * DAY) * 1000).toISOString().slice(0, 10) },
      { title: 'Back up photo library', completed: 'true' },
    ] }],
    ['mcp__home_assistant__ha_get_states', {}, { entities: [
      { entity_id: 'lock.front_door', friendly_name: 'Front door', state: 'locked' },
      { entity_id: 'light.kitchen', friendly_name: 'Kitchen lights', state: 'on' },
      { entity_id: 'climate.downstairs', friendly_name: 'Downstairs', state: 'heat' },
      { entity_id: 'sensor.office_temp', friendly_name: 'Office', state: '21.4', unit_of_measurement: '°C' },
      { entity_id: 'binary_sensor.garage', friendly_name: 'Garage door', state: 'off' },
      { entity_id: 'sensor.power', friendly_name: 'House power', state: '1.8', unit_of_measurement: 'kW' },
      { entity_id: 'media_player.living_room', friendly_name: 'Living room TV', state: 'standby' },
      { entity_id: 'lock.back_door', friendly_name: 'Back door', state: 'unlocked' },
    ] }],
    ['present_workspace', {}, ws('chart', 'Model spend this week', [
      { Day: 'Mon', Cost: '1.20', Tokens: '410' }, { Day: 'Tue', Cost: '0.84', Tokens: '290' }, { Day: 'Wed', Cost: '2.65', Tokens: '920' },
      { Day: 'Thu', Cost: '1.02', Tokens: '360' }, { Day: 'Fri', Cost: '0.40', Tokens: '150' },
    ])],
  ], 'Morning. One overdue task (car registration), the back door is unlocked, and spend peaked Wednesday.'),
  'orbit-triage': toolTurn('orbit-triage', 'Reading the new tickets.', [
    ['mcp__orbit__list_tickets', {}, { tickets: [
      { ticket_id: 'ORB-412', subject: 'Laptop will not boot after update', status: 'open', priority: 'high', updated_at: iso(3 * HOUR) },
      { ticket_id: 'ORB-409', subject: 'Printer offline in office 2', status: 'waiting', priority: 'normal', updated_at: iso(9 * HOUR) },
      { ticket_id: 'ORB-401', subject: 'New hire account setup', status: 'resolved', priority: 'normal', updated_at: iso(DAY) },
      { ticket_id: 'ORB-398', subject: 'VPN drops every hour', status: 'failed', priority: 'high', updated_at: iso(2 * DAY) },
    ] }],
  ], 'Two high-priority tickets need attention: ORB-412 and ORB-398.', 'What came in overnight?'),
  'cli-tests': toolTurn('cli-tests', 'Running the suite after the refactor.', [
    ['terminal', { command: 'pytest -q' }, { output: '........F..s\n2 failed, 184 passed, 3 skipped in 12.40s', exit_code: 1 }],
  ], 'Two tests fail in `test_session_refresh`; the token clock now uses UTC and the fixtures still pass local time.', 'Run the tests'),
  'plain-chat': [
    message('plain-chat', 'user', 'Plan three easy dinners for the weekend, one vegetarian.'),
    message('plain-chat', 'assistant', '**Friday:** sheet-pan gnocchi with peppers and feta (vegetarian).\n\n**Saturday:** grilled chicken thighs, corn, and a tomato salad.\n\n**Sunday:** slow-cooker beef ragù over polenta; leftovers freeze well.'),
  ],
  'failed-turn': [
    message('failed-turn', 'user', 'Rotate the Cloudflare API token and update the cluster secret.'),
    message('failed-turn', 'assistant', 'I’ll create the new token first, then patch the secret.', { tool_calls: [call('cf-1', 'mcp__cloudflare_api__create_token', { name: 'cluster-dns' })] }),
    message('failed-turn', 'tool', JSON.stringify({ error: 'unauthorized: token lacks API Tokens:Edit' }), { tool_call_id: 'cf-1', tool_name: 'mcp__cloudflare_api__create_token' }),
    message('failed-turn', 'assistant', 'The current token can’t create tokens. Add the "API Tokens: Edit" permission and I’ll retry.'),
  ],
  'sub-ports': [message('sub-ports', 'user', 'Scan exposed ports on the edge router'), message('sub-ports', 'assistant', 'Only 443 and 51820/udp are open.')],
  'sub-certs': [message('sub-certs', 'user', 'Check certificate expiry for every ingress'), message('sub-certs', 'assistant', 'Could not reach cert-manager API (timeout).')],
};

// ---- Tasks (Task center) ------------------------------------------------------

export const TASK_HISTORY = [
  { turn_id: 'turn-grafana', session_id: 'many-steps', operation: 'chat', status: 'completed' as const, started_at: NOW - 3 * HOUR, duration_ms: 72_000, seq: 12, steps: { done: 10, failed: 2, running: 0, total: 12 }, identity: { provider: 'openai-codex', model: 'gpt-5.2' } },
  { turn_id: 'turn-audit', session_id: 'subagents', operation: 'chat', status: 'failed' as const, started_at: NOW - 5 * HOUR, duration_ms: 140_000, seq: 4, identity: { provider: 'openai-codex', model: 'gpt-5.2', issue: 'subagent timed out' } },
  { turn_id: 'turn-cf', session_id: 'failed-turn', operation: 'chat', status: 'failed' as const, started_at: NOW - 6 * DAY, duration_ms: 18_000, seq: 2, identity: { provider: 'openai-codex', model: 'gpt-5.2', issue: 'unauthorized' } },
  { turn_id: 'turn-brief', session_id: 'daily-brief', operation: 'chat', status: 'completed' as const, started_at: NOW - 9 * HOUR, duration_ms: 38_000, seq: 30, identity: { provider: 'openai-codex', model: 'gpt-5.2-mini' } },
  { turn_id: 'turn-cancel', session_id: 'research', operation: 'compact', status: 'cancelled' as const, started_at: NOW - DAY, duration_ms: 9_000, seq: 7, identity: null },
];

// ---- Scheduled tasks ----------------------------------------------------------

const job = (id: string, name: string, extra: Partial<CronJob>): CronJob => ({
  id, name, enabled: true, state: 'scheduled', paused_at: null, paused_reason: null, schedule: { kind: 'cron', expr: '0 7 * * *' },
  schedule_display: 'Every day at 07:00', next_run_at: iso(-14 * HOUR), last_run_at: iso(9 * HOUR), last_status: 'ok', last_error: null,
  last_delivery_error: null, failure_streak: 0, repeat: null, created_at: iso(60 * DAY), prompt: 'Write my morning brief.', deliver: 'discord',
  skill: null, skills: ['daily-brief'], script: null, post_script: null, monitor_script: null, monitor_url: null, monitor_state: null,
  no_agent: false, context_from: null, attach_to_session: false, workdir: null, model: null, provider: null, base_url: null,
  model_snapshot: 'gpt-5.2-mini', provider_snapshot: 'openai-codex', reasoning_effort: 'low', enabled_toolsets: ['web', 'homelab'],
  origin: { platform: 'discord', chat_id: '1', chat_name: '#brief', thread_id: null, user_id: null }, latest_execution: null, ...extra,
});

export const CRON_JOBS: CronJob[] = [
  job('daily-brief', 'Daily brief', {}),
  job('backup-check', 'Nightly backup check', { schedule_display: 'Every day at 02:30', last_status: 'error', last_error: 'restic: repository locked', failure_streak: 2, deliver: 'local' }),
  job('cert-watch', 'Certificate watch', { schedule_display: 'Every Monday at 09:00', enabled: false, state: 'paused', paused_at: iso(3 * DAY), paused_reason: 'Paused while migrating ingress' }),
  job('price-monitor', 'GPU price monitor', { schedule_display: 'Every 6 hours', no_agent: true, script: 'check_prices.py', last_status: 'ok' }),
];

// ---- Skills -------------------------------------------------------------------

export const SKILLS: SkillSummary[] = [
  { name: 'daily-brief', category: 'productivity', description: 'Morning summary of tasks, home and spend.', enabled: true, path: 'skills/productivity/daily-brief', dir_is_symlink: false, file_is_symlink: false },
  { name: 'k8s-triage', category: 'homelab', description: 'Investigate unhealthy workloads with read-only kubectl.', enabled: true, path: 'skills/homelab/k8s-triage', dir_is_symlink: false, file_is_symlink: false },
  { name: 'longhorn-ops', category: 'homelab', description: 'Replica and volume maintenance runbook.', enabled: true, path: 'skills/homelab/longhorn-ops', dir_is_symlink: false, file_is_symlink: false },
  { name: 'ticket-triage', category: 'work', description: 'Sort Orbit tickets by urgency and draft replies.', enabled: true, path: 'skills/work/ticket-triage', dir_is_symlink: false, file_is_symlink: false },
  { name: 'meal-plan', category: null, description: 'Weekly dinners from what is in the pantry.', enabled: false, path: 'skills/meal-plan', dir_is_symlink: false, file_is_symlink: false },
];

export function skillDetail(summary: SkillSummary): SkillDetail {
  return {
    ...summary, tags: ['preview'], related_skills: [], frontmatter: { name: summary.name, description: summary.description },
    content: `# ${summary.name}\n\n${summary.description}\n\n## Steps\n\n1. Gather the inputs.\n2. Summarize what changed.\n3. Propose next actions; never act without approval.\n`,
    files: ['SKILL.md', 'references/checklist.md'],
  };
}

// ---- Insights -------------------------------------------------------------------

export function insights(): InsightsResponse {
  const daily = Array.from({ length: 14 }, (_, i) => {
    const wave = Math.round(40_000 + 30_000 * Math.sin(i / 2));
    return {
      date: new Date((NOW - (13 - i) * DAY) * 1000).toISOString().slice(0, 10), sessions: 4 + (i % 5),
      input_tokens: wave * 8, output_tokens: wave, cache_read_tokens: wave * 5, cache_write_tokens: wave, reasoning_tokens: wave / 2,
      estimated_cost_usd: Number((wave / 40_000).toFixed(2)),
    };
  });
  const usage = { api_calls: 820, input_tokens: 4_100_000, output_tokens: 310_000, cache_read_tokens: 2_600_000, cache_write_tokens: 400_000, reasoning_tokens: 120_000, estimated_cost_usd: 18.4, actual_cost_usd: 17.9 };
  return {
    days: '30', tz: 'UTC', range_start: NOW - 30 * DAY, range_end: NOW,
    totals: { sessions: 96, messages: 2140, tool_calls: 1312, total_tokens: 7_430_000, cache_hit_rate: 0.39, auxiliary_estimated_cost_usd: 1.2, auxiliary_input_tokens: 210_000, auxiliary_output_tokens: 18_000, ...usage },
    daily,
    models: [{ model: 'gpt-5.2', sessions: 70, ...usage }, { model: 'gpt-5.2-mini', sessions: 26, ...usage, estimated_cost_usd: 2.1, actual_cost_usd: 2.0 }],
    providers: [{ provider: 'openai-codex', sessions: 96, ...usage }],
    sources: [
      { source: 'webui', sessions: 61, messages: 1500, tool_calls: 980, input_tokens: 3_000_000, output_tokens: 220_000, estimated_cost_usd: 13.1 },
      { source: 'cron', sessions: 25, messages: 300, tool_calls: 210, input_tokens: 700_000, output_tokens: 50_000, estimated_cost_usd: 3.0 },
      { source: 'discord', sessions: 10, messages: 340, tool_calls: 122, input_tokens: 400_000, output_tokens: 40_000, estimated_cost_usd: 2.3 },
    ],
    auxiliary: [{ task: 'title', sessions: 96, api_calls: 96, input_tokens: 90_000, output_tokens: 4_000, reasoning_tokens: 0, estimated_cost_usd: 0.2, actual_cost_usd: 0.2 }],
    top_sessions: SESSIONS.slice(0, 5).map((s) => ({ id: s.id, title: s.title, display_name: null, source: s.source, model: s.model, started_at: s.started_at, estimated_cost_usd: s.estimated_cost_usd, input_tokens: s.input_tokens, output_tokens: s.output_tokens })),
  };
}

// ---- Logs ---------------------------------------------------------------------------

export function logLines(): LogEntry[] {
  const rows: [string, string, string][] = [
    ['INFO', 'gateway', 'Session live-turn: turn started (chat)'],
    ['INFO', 'tools', 'kubectl_get nodes completed in 0.8s'],
    ['WARNING', 'tools', 'web_fetch https://grafana.local/api/health → 403'],
    ['INFO', 'cron', 'Job daily-brief delivered to discord'],
    ['ERROR', 'cron', 'Job backup-check failed: restic: repository locked'],
    ['INFO', 'research', 'research_metrics search {degoog: 1, usable: 4, weak: 1}'],
  ];
  return rows.map(([level, logger, text], i) => {
    const timestamp = iso((rows.length - i) * 7 * MIN).replace('T', ' ').slice(0, 19);
    return { raw: `${timestamp} ${level} ${logger}: ${text}`, timestamp, level, logger, session: null, message: text };
  });
}
