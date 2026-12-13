/**
 * The one status map (DESIGN.md §3.2). Every status colour in the app comes from here:
 * teal = running, sand = needs you, green = done, red = failed, graphite = idle/queued/cancelled.
 * Never use Mantine's orange, blue or yellow.
 */
export type StatusKey = 'running' | 'waiting' | 'completed' | 'failed' | 'queued' | 'cancelled';

/** How a status draws as a leading row icon. */
export type StatusGlyph = 'pulse' | 'dot' | 'check' | 'x' | 'hollow' | 'square';

export interface StatusDef {
  /** Mantine colour name, for `color=` props. */
  color: 'teal' | 'sand' | 'green' | 'red' | 'graphite';
  /** CSS custom property for CSS Modules. */
  token: string;
  label: string;
  glyph: StatusGlyph;
}

export const STATUS: Record<StatusKey, StatusDef> = {
  running: { color: 'teal', token: 'var(--astra-primary)', label: 'Running', glyph: 'pulse' },
  waiting: { color: 'sand', token: 'var(--astra-accent)', label: 'Needs you', glyph: 'dot' },
  completed: { color: 'green', token: 'var(--astra-ok)', label: 'Done', glyph: 'check' },
  failed: { color: 'red', token: 'var(--astra-danger)', label: 'Failed', glyph: 'x' },
  queued: { color: 'graphite', token: 'var(--astra-text-dim)', label: 'Queued', glyph: 'hollow' },
  cancelled: { color: 'graphite', token: 'var(--astra-text-disabled)', label: 'Cancelled', glyph: 'square' },
};

/** Synonyms used across APIs, folded onto the six states. */
const ALIASES: Record<string, StatusKey> = {
  running: 'running', active: 'running', pending: 'running', in_progress: 'running',
  sending: 'running', reconnecting: 'running', started: 'running',
  waiting: 'waiting', needs_you: 'waiting', attention: 'waiting', warning: 'waiting', warn: 'waiting',
  login_required: 'waiting', progressing: 'waiting', outofsync: 'waiting', open: 'waiting', handoff: 'waiting', approval: 'waiting', expiring: 'waiting',
  completed: 'completed', complete: 'completed', done: 'completed', ok: 'completed', success: 'completed',
  succeeded: 'completed', healthy: 'completed', synced: 'completed', approved: 'completed', passed: 'completed',
  merged: 'completed', resolved: 'completed', closed: 'completed', yes: 'completed', reachable: 'completed',
  failed: 'failed', error: 'failed', errored: 'failed', failure: 'failed', timeout: 'failed', timed_out: 'failed',
  disconnected: 'failed', degraded: 'failed', critical: 'failed', unreachable: 'failed', rejected: 'failed',
  no: 'failed', blocked: 'failed',
  queued: 'queued', idle: 'queued', unknown: 'queued', not_started: 'queued', scheduled: 'queued',
  cancelled: 'cancelled', canceled: 'cancelled', ended: 'cancelled', stopped: 'cancelled', disabled: 'cancelled',
  archived: 'cancelled', expired: 'cancelled', interrupted: 'cancelled', paused: 'cancelled',
};

/** Map any status word (case-insensitive) to a status key; unknown words are `queued`. */
export function statusKey(value: string | null | undefined): StatusKey {
  if (!value) return 'queued';
  const normal = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ALIASES[normal] ?? ALIASES[value.trim().toLowerCase()] ?? 'queued';
}

/** Whether a status word is one this map knows (used to colour free-text cells only when meaningful). */
export function isStatusWord(value: string | null | undefined): boolean {
  if (!value) return false;
  const normal = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return normal in ALIASES || value.trim().toLowerCase() in ALIASES;
}

export function statusOf(value: string | null | undefined): StatusDef {
  return STATUS[statusKey(value)];
}
