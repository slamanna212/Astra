/**
 * Mantine colour per session source (DESIGN.md §3.4). Each type has its own hue so they read apart
 * at a glance. The hues stay clear of the status map (lib/status.ts): teal = running and sand =
 * needs you must never be mistaken for a type, and red/yellow/orange/grape are not used.
 */
export const SOURCE_COLORS: Record<string, string> = {
  webui: 'green',
  cli: 'blue',
  tui: 'pink',
  discord: 'discord',
  subagent: 'violet',
  cron: 'lime',
  // Hermes labels finite `hermes chat -q` / `hermes -z` runs "oneshot" (agent/session_source.py).
  oneshot: 'graphite',
};

/** Display order for the type filter; also the canonical order of a stored selection. */
export const KNOWN_SOURCES = Object.keys(SOURCE_COLORS);

/** Machine-started sessions, hidden from the default "Chats" view. */
export const AUTOMATED_SOURCES = ['cron', 'oneshot'];
/** Delegated sub-agent sessions. No preset lists them: they are reached from the parent chat's
    sub-agent card. Ticking the type in the custom filter lists them flat (the backend's rule too). */
export const SUBAGENT_SOURCE = 'subagent';
/** Every type a preset can list: all known types except sub-agents. */
export const LISTED_SOURCES = KNOWN_SOURCES.filter((s) => s !== SUBAGENT_SOURCE);
export const CHAT_SOURCES = LISTED_SOURCES.filter((s) => !AUTOMATED_SOURCES.includes(s));

export type SourcePreset = 'chats' | 'automated' | 'all';

export const SOURCE_PRESETS: readonly { value: SourcePreset; label: string; sources: readonly string[] }[] = [
  { value: 'chats', label: 'Chats', sources: CHAT_SOURCES },
  { value: 'automated', label: 'Automated', sources: AUTOMATED_SOURCES },
  { value: 'all', label: 'All', sources: LISTED_SOURCES },
];

export const DEFAULT_SOURCES: readonly string[] = CHAT_SOURCES;

/** Keep only known ids, in KNOWN_SOURCES order, so equal selections produce equal query keys. */
export function normalizeSources(sources: readonly string[]): string[] {
  return KNOWN_SOURCES.filter((s) => sources.includes(s));
}

/** The preset whose set equals the selection (order-insensitive), or null for a custom mix. */
export function presetFor(sources: readonly string[]): SourcePreset | null {
  const match = SOURCE_PRESETS.find(
    (p) => p.sources.length === sources.length && p.sources.every((s) => sources.includes(s)),
  );
  return match?.value ?? null;
}

export function sourceColor(source: string | null): string {
  return (source && SOURCE_COLORS[source]) || 'graphite';
}
