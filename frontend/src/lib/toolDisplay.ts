import type { ToolItem } from './turnBlocks';

/** Argument keys that best describe what a tool call is doing, in priority order. */
const PRIMARY_ARG_KEYS = [
  'command', 'cmd', 'path', 'file_path', 'filename', 'url', 'query', 'pattern', 'q',
  'task', 'goal', 'prompt', 'name', 'skill', 'action', 'text',
];

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

/** One-line, human-readable summary of a tool call's arguments (e.g. the shell command it ran). */
export function toolArgumentPreview(args: unknown): string {
  const value = parseMaybeJson(args);
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim();
  if (typeof value !== 'object' || Array.isArray(value)) return formatToolArguments(value).replace(/\s+/g, ' ');
  const record = value as Record<string, unknown>;
  for (const key of PRIMARY_ARG_KEYS) {
    const candidate = record[key];
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    // The tool-search bridge names its target MCP tool (`tool_call {name: "mcp__ha__get_state"}`).
    if (key === 'name' && candidate.startsWith('mcp__')) return toolDisplayName(candidate);
    return candidate.replace(/\s+/g, ' ').trim();
  }
  const firstString = Object.values(record).find((item) => typeof item === 'string' && item.trim());
  if (typeof firstString === 'string') return firstString.replace(/\s+/g, ' ').trim();
  // A list of targets (e.g. web_extract's `urls`): the first one, and how many more.
  const list = Object.values(record).find((item): item is string[] => (
    Array.isArray(item) && item.length > 0 && item.every((entry) => typeof entry === 'string' && entry.trim())
  ));
  if (list) return `${list[0]!.replace(/\s+/g, ' ').trim()}${list.length > 1 ? ` +${list.length - 1}` : ''}`;
  return formatToolArguments(value).replace(/\s+/g, ' ');
}

/** Pretty-printed arguments for the expanded card body. */
export function formatToolArguments(args: unknown): string {
  const value = parseMaybeJson(args);
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** `snake_case` / `mcp__server__tool` → readable label; keeps the raw name available elsewhere. */
export function toolDisplayName(name: string | null | undefined): string {
  if (!name) return 'Tool';
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (mcp) return `${mcp[1]} · ${mcp[2]}`;
  return name;
}

export function formatToolDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  if (seconds < 1) return `${Math.max(1, Math.round(seconds * 1000))}ms`;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

export type ToolCategory = 'command' | 'read' | 'edit' | 'search' | 'web' | 'delegate' | 'browser' | 'memory' | 'mcp' | 'other';

interface ToolVerb {
  done: string;
  running: string;
  category: ToolCategory;
}

const TOOL_VERBS: Record<string, ToolVerb> = {
  terminal: { done: 'Ran command', running: 'Running command', category: 'command' },
  execute_code: { done: 'Ran code', running: 'Running code', category: 'command' },
  process: { done: 'Checked process', running: 'Checking process', category: 'command' },
  read_file: { done: 'Read', running: 'Reading', category: 'read' },
  write_file: { done: 'Wrote', running: 'Writing', category: 'edit' },
  patch: { done: 'Edited', running: 'Editing', category: 'edit' },
  search_files: { done: 'Searched', running: 'Searching', category: 'search' },
  session_search: { done: 'Searched past chats', running: 'Searching past chats', category: 'search' },
  web_search: { done: 'Searched the web', running: 'Searching the web', category: 'web' },
  web_extract: { done: 'Read web page', running: 'Reading web page', category: 'web' },
  delegate_task: { done: 'Delegated', running: 'Delegating', category: 'delegate' },
  memory: { done: 'Updated memory', running: 'Updating memory', category: 'memory' },
  todo: { done: 'Updated todos', running: 'Updating todos', category: 'other' },
  skill_view: { done: 'Viewed skill', running: 'Viewing skill', category: 'read' },
  skills_list: { done: 'Listed skills', running: 'Listing skills', category: 'read' },
  skill_manage: { done: 'Updated skill', running: 'Updating skill', category: 'edit' },
  clarify: { done: 'Asked a question', running: 'Asking a question', category: 'other' },
  vision_analyze: { done: 'Looked at image', running: 'Looking at image', category: 'read' },
  image_generate: { done: 'Generated image', running: 'Generating image', category: 'other' },
  cronjob: { done: 'Updated schedule', running: 'Updating schedule', category: 'other' },
  send_message: { done: 'Sent message', running: 'Sending message', category: 'other' },
  goal: { done: 'Set goals', running: 'Setting goals', category: 'other' },
  // Other agents' names for the same tools.
  bash: { done: 'Ran command', running: 'Running command', category: 'command' },
  exec_command: { done: 'Ran command', running: 'Running command', category: 'command' },
  grep: { done: 'Searched', running: 'Searching', category: 'search' },
  browser_exec: { done: 'Ran browser script', running: 'Running browser script', category: 'browser' },
  // Tool-search bridge: MCP tools loaded on demand.
  tool_search: { done: 'Searched tools', running: 'Searching tools', category: 'mcp' },
  tool_describe: { done: 'Looked up tool', running: 'Looking up tool', category: 'mcp' },
  tool_call: { done: 'Called tool', running: 'Calling tool', category: 'mcp' },
  // OpenViking memory provider.
  viking_search: { done: 'Searched memory', running: 'Searching memory', category: 'memory' },
  viking_read: { done: 'Read memory', running: 'Reading memory', category: 'memory' },
  viking_browse: { done: 'Browsed memory', running: 'Browsing memory', category: 'memory' },
  viking_remember: { done: 'Saved to memory', running: 'Saving to memory', category: 'memory' },
  viking_forget: { done: 'Removed from memory', running: 'Removing from memory', category: 'memory' },
  viking_add_resource: { done: 'Added to memory', running: 'Adding to memory', category: 'memory' },
};

function toolVerb(name: string | null | undefined): ToolVerb {
  const known = name ? TOOL_VERBS[name] : undefined;
  if (known) return known;
  if (name?.startsWith('browser_')) {
    const action = name.slice('browser_'.length).replace(/_/g, ' ');
    return { done: `Browser ${action}`, running: `Browser ${action}`, category: 'browser' };
  }
  const label = toolDisplayName(name);
  return { done: label, running: label, category: name?.startsWith('mcp__') ? 'mcp' : 'other' };
}

/** Readable action for a tool row, e.g. "Ran command" / "Running command". */
export function toolTitle(name: string | null | undefined, running = false): string {
  const verb = toolVerb(name);
  return running ? verb.running : verb.done;
}

export function toolCategory(name: string | null | undefined): ToolCategory {
  return toolVerb(name).category;
}

const CATEGORY_PHRASES: Record<ToolCategory, (n: number) => string> = {
  command: (n) => `ran ${n} command${n === 1 ? '' : 's'}`,
  read: (n) => `read ${n} file${n === 1 ? '' : 's'}`,
  edit: (n) => `edited ${n} file${n === 1 ? '' : 's'}`,
  search: (n) => `searched ${n} time${n === 1 ? '' : 's'}`,
  web: (n) => `${n} web lookup${n === 1 ? '' : 's'}`,
  delegate: (n) => `delegated ${n} task${n === 1 ? '' : 's'}`,
  browser: (n) => `${n} browser step${n === 1 ? '' : 's'}`,
  memory: (n) => `${n} memory step${n === 1 ? '' : 's'}`,
  mcp: (n) => `${n} MCP call${n === 1 ? '' : 's'}`,
  other: (n) => `used ${n} other tool${n === 1 ? '' : 's'}`,
};

/** "Ran 2 commands, read 3 files" — a group's collapsed one-line summary. */
export function summarizeToolNames(names: (string | null)[]): string {
  const counts = new Map<ToolCategory, number>();
  for (const name of names) {
    const category = toolCategory(name);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  if (counts.size === 1 && counts.has('other')) {
    return `Used ${names.length} tool${names.length === 1 ? '' : 's'}`;
  }
  const phrases = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category, count]) => CATEGORY_PHRASES[category](count));
  const shown = phrases.slice(0, 3);
  if (phrases.length > 3) shown.push(`${phrases.length - 3} more`);
  const text = shown.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** File paths read best from the end: keep the last few segments. */
export function shortTarget(item: Pick<ToolItem, 'name' | 'preview' | 'arguments'>): string {
  const target = item.preview || toolArgumentPreview(item.arguments);
  const category = toolCategory(item.name);
  if ((category === 'read' || category === 'edit') && /^[~./]?[^\s]*\/[^\s]+$/.test(target)) {
    const parts = target.split('/');
    if (parts.length > 3) return `…/${parts.slice(-3).join('/')}`;
  }
  return target;
}

/** First non-blank line, e.g. a collapsed thought's preview. */
export function firstLine(text: string): string {
  return text.trim().split('\n').find((line) => line.trim())?.trim() ?? '';
}

/** The tool's own name for a step row: `mcp__homelab__get_pvc_status` → `get_pvc_status`. */
export function stepName(name: string | null | undefined): string {
  if (!name) return 'tool';
  const mcp = /^mcp__.+?__(.+)$/.exec(name);
  return mcp ? mcp[1]! : name;
}

const ERROR_WORDS: [RegExp, string][] = [
  [/forbidden|\b403\b/i, 'forbidden'],
  [/unauthori[sz]ed|\b401\b/i, 'unauthorized'],
  [/not found|no such file|\b404\b|enoent/i, 'not found'],
  [/timed? ?out|timeout|deadline exceeded/i, 'timeout'],
  [/permission denied|access denied|eacces/i, 'denied'],
  [/connection refused|econnrefused|unreachable/i, 'unreachable'],
  [/blocked/i, 'blocked'],
  [/rate limit|too many requests|\b429\b/i, 'rate limited'],
  [/invalid|bad request|\b400\b/i, 'invalid'],
  [/cancel+ed|interrupted/i, 'cancelled'],
];

/** The short error word a failed step row shows in place of its duration (DESIGN.md §6.2). */
export function errorWord(result: string | null | undefined): string {
  if (!result) return 'failed';
  for (const [pattern, word] of ERROR_WORDS) if (pattern.test(result)) return word;
  return 'failed';
}
