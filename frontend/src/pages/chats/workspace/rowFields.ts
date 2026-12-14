import type { Row } from './cards';

/** First value among `names` (case-insensitive keys); rows come from many tools with mixed casing. */
export function field(row: Row, ...names: string[]): string | undefined {
  for (const name of names) {
    for (const [key, value] of Object.entries(row)) {
      if (key.toLowerCase() === name && value !== '') return value;
    }
  }
  return undefined;
}

/** The row's leading human label: a title-ish field, else its first value. */
export function rowTitle(row: Row): string {
  return field(row, 'title', 'name', 'step', 'item', 'task', 'alert', 'alertname', 'memory', 'change', 'subject', 'friendly_name', 'question')
    ?? Object.values(row)[0] ?? '';
}

export type ItemState = 'done' | 'current' | 'open';

/** Checklist state from status/state/completed fields. */
export function itemState(row: Row): ItemState {
  const value = (field(row, 'status', 'state', 'completed', 'done') ?? '').toLowerCase();
  if (/^(done|completed?|true|yes|finished|closed|✓)$/.test(value)) return 'done';
  if (/progress|running|active|current|doing|started/.test(value)) return 'current';
  return 'open';
}

export const num = (value?: string) => (value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null);

/** Deployment health from an explicit word, else ready vs desired replicas. */
export function healthWord(row: Row): string | undefined {
  const word = field(row, 'health', 'status', 'phase');
  if (word) return word;
  const ready = num(field(row, 'ready', 'available'));
  const desired = num(field(row, 'desired'));
  if (ready === null || desired === null) return undefined;
  return ready >= desired ? 'Healthy' : 'Degraded';
}

export function hostOf(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** A human size for extracted characters: 4800 → 4.8k. */
export function kilo(value?: string): string {
  const n = num(value);
  if (n === null) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n);
}

/** Rows shown per page in tables and row lists: `1–8 of 41`. */
export const PAGE_SIZE = 8;

/** The label column and the numeric series a chart can switch between. */
export function chartSeries(rows: Row[]): { label: string; keys: string[] } {
  const [label, ...rest] = Object.keys(rows[0] ?? {});
  return { label: label ?? '', keys: rest.filter((key) => rows.some((row) => num(row[key]) !== null)) };
}
