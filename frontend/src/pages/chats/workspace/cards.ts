export type Row = Record<string, string>;
export type Card = { kind: string; title: string; rows: Row[]; source?: string };

/**
 * Kinds `present_workspace` may ask for. Same list, same order, as GUIDE in
 * backend/src/astra/workspace.py (plus "memory" for the default bot); a backend test fails if
 * they drift.
 */
export const WORKSPACE_KINDS = [
  'plan', 'tracker', 'decision', 'deployment', 'incident', 'tests', 'chart', 'comparison', 'diagram', 'sources',
  'review', 'opentodo', 'home_assistant', 'table', 'report', 'project', 'checkpoint', 'memory',
] as const;
const kinds = new Set<string>(WORKSPACE_KINDS);
function obj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function unpack(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(
      v.replace(/^<untrusted_tool_result[^>]*>[\s\S]*?\n\n/, '').replace(/<\/untrusted_tool_result>\s*$/, ''),
    ) as unknown;
  } catch {
    return null;
  }
}
const fields = new Set(
  'id name namespace kind ready desired available restarts source health sync revision destination status image model title url provider description content characters excerpt state entity_id friendly_name unit_of_measurement due priority completed task_id project_id ticket_id subject updated_at created_at last_run_at next_run_at schedule enabled severity alertname last summary count node cpu memory usage capacity phase volume used size version number html_url conclusion additions deletions'.split(
    ' ',
  ),
);
function extract(raw: unknown): Row[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .slice(0, 100)
    .filter(obj)
    .map((r) =>
      Object.fromEntries(
        Object.entries(r)
          .filter(([k, v]) => fields.has(k) && ['string', 'number', 'boolean'].includes(typeof v))
          .map(([k, v]) => [k, String(v).slice(0, 1200)]),
      ),
    )
    .filter((r) => Object.keys(r).length);
}
export function adapt(name: string, raw: string, args?: unknown): Card | null {
  if (!raw || raw.length > 128000) return null;
  let data = unpack(raw);
  if (
    name === 'tool_call' &&
    obj(args) &&
    Array.isArray(args.calls) &&
    args.calls.length === 1 &&
    obj(args.calls[0]) &&
    typeof args.calls[0].name === 'string'
  )
    name = args.calls[0].name;
  if (
    obj(data) &&
    typeof data.result === 'string' &&
    (name.startsWith('mcp__') || name === 'present_workspace')
  )
    data = unpack(data.result);
  if (
    name === 'present_workspace' &&
    obj(data) &&
    data.astra_workspace === 1 &&
    typeof data.kind === 'string' &&
    kinds.has(data.kind) &&
    typeof data.title === 'string' &&
    Array.isArray(data.rows) &&
    data.rows.length &&
    data.rows.length <= 60 &&
    data.rows.every(
      (r) =>
        obj(r) &&
        Object.keys(r).length > 0 &&
        Object.keys(r).length <= 12 &&
        Object.values(r).every((v) => typeof v === 'string'),
    )
  ) {
    return { kind: data.kind, title: data.title, rows: data.rows as Row[], source: 'Agent synthesis' };
  }
  if (!obj(data) && !Array.isArray(data)) return null;
  const d = obj(data) ? data : {};
  if (d.error || d.success === false) return null;
  if (name === 'clarify') {
    const rows = (Array.isArray(d.responses) ? d.responses : [d])
      .filter(obj)
      .map((r) => ({ Question: String(r.question ?? ''), Answer: String(r.user_response ?? r.answer ?? '') }))
      .filter((r) => r.Answer);
    return rows.length ? { title: 'Recorded answers', kind: 'receipt', rows } : null;
  }
  if (name === 'terminal' && typeof d.output === 'string') {
    const stats = [...d.output.matchAll(/\b(\d+) (passed|failed|skipped|errors?|xfailed|xpassed)\b/g)].slice(
      -12,
    );
    if (
      stats.length &&
      /\b(?:pytest|vitest|npm test|npm run test)\b/.test(obj(args) ? String(args.command) : '')
    )
      return {
        title: 'Test output',
        kind: 'tests',
        rows: stats.map((m) => ({ Result: m[2]!, Count: m[1]!, Exit: String(d.exit_code ?? 'unknown') })),
      };
    return null;
  }
  if (name === 'web_search' || name === 'web_extract') {
    const rows = extract((obj(d.data) ? d.data.web : null) ?? d.results ?? d.sources)
      .filter((r) => r.url)
      .map((r) => ({
        Stage: name === 'web_search' ? 'Discovered' : r.content ? 'Extracted' : 'Listed',
        ...r,
      }));
    return rows.length ? { title: 'Research sources', kind: 'sources', rows } : null;
  }
  if (name === 'todo_list' && Array.isArray(d.todos)) {
    const rows = extract(d.todos);
    return rows.length ? { title: 'Work tracker', kind: 'tracker', rows } : null;
  }
  const m =
    /^mcp__(homelab|opentodo|orbit|kcwed|home_assistant|cloudflare_api)__(get_|list_|search_|today_summary|ha_get_|ha_search|ha_list_)(\w*)$/.exec(
      name,
    );
  if (!m) return null;
  const list = [
    'apps',
    'tasks',
    'projects',
    'alerts',
    'items',
    'volumes',
    'nodes',
    'tickets',
    'results',
    'entities',
    'media',
    'jobs',
    'data',
  ]
    .map((k) => d[k])
    .find(Array.isArray);
  const rows = extract(list ?? data);
  return rows.length
    ? {
        title: `${m[1]} · ${(m[3] || 'today').replaceAll('_', ' ')}`,
        kind: m[1] === 'homelab' ? 'deployment' : m[1]!,
        rows,
      }
    : null;
}
export function csv(rows: Row[]) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const quote = (s: string) => `"${s.replace(/^(?=\s*[=+@-]|[\t\r\n])/, "'").replaceAll('"', '""')}"`;
  return [keys, ...rows.map((row) => keys.map((k) => (Object.hasOwn(row, k) ? row[k]! : '')))]
    .map((line) => line.map(quote).join(','))
    .join('\r\n');
}
