/**
 * A stand-in EventSource plus a tiny turn engine, so the chat behaves like a live Hermes turn:
 * tool steps stream in, a prompt can pause the turn, and the finished turn lands in history.
 */
import type { ToolCall } from '../../api/types';
import { MESSAGES, SESSIONS, message } from './fixtures';

type Listener = (sessionId: string) => void;

interface ToolStep {
  name: string;
  args: Record<string, unknown>;
  preview?: string;
  result: unknown;
  error?: boolean;
  /** Seconds the step takes. */
  seconds: number;
}

interface Pause {
  kind: 'approval' | 'clarify';
  question: string;
  command?: string;
  choices?: string[];
}

type Script = (ToolStep | Pause | { answer: string })[];

interface Turn {
  sessionId: string;
  userText: string | null;
  log: { type: string; data: unknown; seq: number }[];
  waiting: 'approval' | 'clarify' | null;
  resume: ((value: string) => void) | null;
  cancelled: boolean;
  steps: { call: ToolCall; result: string }[];
  answer: string;
  started: number;
}

const sources = new Map<string, Set<MockEventSource>>();
const turns = new Map<string, Turn>();
const listeners = new Set<Listener>();
let seq = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function onTurnsChanged(listener: Listener) {
  listeners.add(listener);
}

export function activeTurns() {
  return [...turns.values()];
}

function emit(turn: Turn, type: string, data: unknown) {
  const entry = { type, data, seq: ++seq };
  turn.log.push(entry);
  for (const source of sources.get(turn.sessionId) ?? []) source.deliver(entry);
}

function changed(sessionId: string) {
  for (const listener of listeners) listener(sessionId);
}

/** Saved history for a finished (or stopped) turn, so the page reconciles like the real backend. */
function persist(turn: Turn) {
  const list = (MESSAGES[turn.sessionId] ??= []);
  if (turn.steps.length) {
    list.push(message(turn.sessionId, 'assistant', '', { tool_calls: turn.steps.map((s) => s.call), timestamp: turn.started + 1 }));
    for (const step of turn.steps) {
      list.push(message(turn.sessionId, 'tool', step.result, { tool_call_id: step.call.id, tool_name: step.call.name, timestamp: turn.started + 2 }));
    }
  }
  if (turn.answer) list.push(message(turn.sessionId, 'assistant', turn.answer, { timestamp: Date.now() / 1000 }));
  const session = SESSIONS.find((s) => s.id === turn.sessionId);
  if (session) {
    session.last_activity_at = Date.now() / 1000;
    session.message_count = list.length;
  }
}

async function run(sessionId: string, userText: string | null, script: Script) {
  const turn: Turn = {
    sessionId, userText, log: [], waiting: null, resume: null, cancelled: false, steps: [], answer: '', started: Date.now() / 1000,
  };
  turns.set(sessionId, turn);
  // Hermes saves the user's message before the first model call.
  if (userText !== null) (MESSAGES[sessionId] ??= []).push(message(sessionId, 'user', userText, { timestamp: turn.started }));
  changed(sessionId);
  emit(turn, 'started', { running: true, operation: 'chat' });
  emit(turn, 'phase', { phase: 'model', label: 'Thinking' });
  await sleep(700);
  emit(turn, 'reasoning', { text: 'Checking the cheapest signals first, then narrowing down. ' });
  for (const step of script) {
    if (turn.cancelled) break;
    if ('answer' in step) {
      for (const word of step.answer.split(/(?<= )/)) {
        if (turn.cancelled) break;
        turn.answer += word;
        emit(turn, 'delta', { text: word, tps: 42 });
        await sleep(35);
      }
      continue;
    }
    if ('kind' in step) {
      turn.waiting = step.kind;
      changed(sessionId);
      const reply = await new Promise<string>((resolve) => {
        turn.resume = resolve;
        if (step.kind === 'clarify') emit(turn, 'clarify', { id: seq + 1, question: step.question, choices: step.choices ?? null });
        else emit(turn, 'approval', { request_id: `req-${seq}`, command: step.command, description: step.question });
      });
      turn.waiting = null;
      turn.resume = null;
      changed(sessionId);
      emit(turn, step.kind === 'clarify' ? 'clarify_resolved' : 'approval_resolved', { id: seq });
      if (reply === 'deny') {
        turn.answer = 'Understood. I left it alone; nothing was changed.';
        emit(turn, 'delta', { text: turn.answer });
        break;
      }
      continue;
    }
    const id = `live-${seq}`;
    const call: ToolCall = { id, name: step.name, arguments: step.args, arguments_truncated: false };
    emit(turn, 'tool', { event: 'tool.started', name: step.name, arguments: step.args, preview: step.preview ?? '' });
    await sleep(step.seconds * 1000);
    if (turn.cancelled) break;
    const result = JSON.stringify(step.result);
    turn.steps.push({ call, result });
    emit(turn, 'tool', { event: 'tool.completed', name: step.name, result, duration: step.seconds, is_error: step.error === true });
  }
  persist(turn);
  turns.delete(sessionId);
  emit(turn, turn.cancelled ? 'cancel' : 'done', { tps: 42, output_tokens: 380 });
  changed(sessionId);
}

// ---- Scripts -----------------------------------------------------------------------

const kubectl = (resource: string, output: string, seconds = 1.4): ToolStep =>
  ({ name: 'kubectl_get', args: { resource }, preview: resource, result: { output }, seconds });

/** The always-running chat: 9 steps, one failure, then an approval before restarting anything. */
const LIVE_SCRIPT: Script = [
  kubectl('nodes', 'node-1 Ready\nnode-2 Ready (rebooted 03:12)\nnode-3 Ready'),
  { name: 'read_file', args: { path: '/var/log/unattended-upgrades/unattended-upgrades.log' }, preview: '…/unattended-upgrades.log', result: { output: 'linux-image-6.8.0-49 installed; reboot required' }, seconds: 1.8 },
  { name: 'read_file', args: { path: '/var/log/syslog' }, preview: '/var/log/syslog', result: { output: '…' }, seconds: 1.2 },
  { name: 'read_file', args: { path: '/var/log/kern.log' }, preview: '/var/log/kern.log', result: { error: 'permission denied' }, error: true, seconds: 0.9 },
  kubectl('events -A', 'NodeRebooted node-2 03:12; Rebuilding replica pvc-71a…', 2.2),
  { name: 'mcp__homelab__get_pvc_status', args: { namespace: 'longhorn-system' }, preview: 'longhorn-system', result: { volumes: [{ name: 'pvc-71a', state: 'degraded' }] }, seconds: 2.6 },
  { name: 'web_fetch', args: { url: 'https://grafana.local/api/health' }, preview: 'grafana.local/api/health', result: { error: '403 forbidden' }, error: true, seconds: 1.1 },
  kubectl('pods -n monitoring', 'grafana-7d9 CrashLoopBackOff 7', 1.3),
  { name: 'terminal', args: { command: 'helm get values grafana -n monitoring' }, preview: 'helm get values grafana', result: { output: 'memory: 512Mi', exit_code: 0 }, seconds: 2.0 },
  { kind: 'approval', question: 'Restart the grafana deployment so it picks up the new memory limit.', command: 'kubectl rollout restart deploy/grafana -n monitoring' },
  { name: 'terminal', args: { command: 'kubectl rollout restart deploy/grafana -n monitoring' }, preview: 'kubectl rollout restart', result: { output: 'deployment.apps/grafana restarted', exit_code: 0 }, seconds: 2.4 },
  kubectl('pods -n monitoring', 'grafana-8c1 Running 0', 1.6),
  { answer: 'node-2 rebooted at 03:12 for the 6.8.0-49 kernel from unattended-upgrades. Longhorn rebuilt one replica afterwards, and grafana was OOM-killed under the extra load. I restarted it with a 1Gi limit and it is healthy now.' },
];

/** Paused on a question from the start. */
const QUESTION_SCRIPT: Script = [
  { name: 'mcp__homelab__get_workload_status', args: { name: 'plex' }, preview: 'plex', result: { name: 'plex', ready: 1, desired: 1, restarts: 0 }, seconds: 1.0 },
  { name: 'terminal', args: { command: 'ls /dev/dri' }, preview: 'ls /dev/dri', result: { output: 'card0 renderD128', exit_code: 0 }, seconds: 0.8 },
  { kind: 'clarify', question: 'The node has an Intel iGPU. Which transcoder should Plex use?', choices: ['Hardware (Quick Sync)', 'Software (CPU)', 'You decide'] },
  { name: 'terminal', args: { command: 'kubectl set env deploy/plex PLEX_HW_TRANSCODE=1' }, preview: 'kubectl set env', result: { output: 'deployment.apps/plex env updated', exit_code: 0 }, seconds: 1.6 },
  { answer: 'Switched Plex to Quick Sync hardware transcoding. 4K remuxes should stop buffering; tone mapping stays on the CPU.' },
];

/** What any message you send gets back. */
function replyScript(text: string): Script {
  return [
    { name: 'search_memory', args: { query: text.slice(0, 60) }, preview: text.slice(0, 40), result: { hits: 2 }, seconds: 0.9 },
    { name: 'read_file', args: { path: 'notes/homelab.md' }, preview: 'notes/homelab.md', result: { output: '…' }, seconds: 1.1 },
    { name: 'read_file', args: { path: 'notes/runbook.md' }, preview: 'notes/runbook.md', result: { output: '…' }, seconds: 0.7 },
    { name: 'web_search', args: { query: text.slice(0, 60) }, preview: text.slice(0, 40), result: { success: true, metrics: { degoog: 1, usable: 3 }, data: { web: [{ url: 'https://example.org/notes', title: 'Example search result', provider: 'degoog', description: 'A stand-in source for preview mode.' }] }, sources: [{ url: 'https://example.org/notes', provider: 'degoog' }] }, seconds: 1.8 },
    { answer: `Preview mode: this reply is canned. You asked: “${text.slice(0, 120)}”. In the real app Hermes answers here.` },
  ];
}

export function startSeededTurns() {
  void run('live-turn', 'Why did the homelab nodes restart overnight?', LIVE_SCRIPT);
  void run('needs-answer', null, QUESTION_SCRIPT);
}

// ---- Commands from the mock server ---------------------------------------------------

export function send(sessionId: string, text: string) {
  if (turns.has(sessionId)) return false;
  setTimeout(() => void run(sessionId, text, replyScript(text)), 200);
  return true;
}

export function stop(sessionId: string) {
  const turn = turns.get(sessionId);
  if (!turn) return;
  turn.cancelled = true;
  turn.resume?.('deny');
}

export function steer(sessionId: string, text: string) {
  const turn = turns.get(sessionId);
  if (turn) emit(turn, 'status', { kind: 'status', message: `Steering: ${text}` });
}

export function resolvePrompt(sessionId: string, value: string) {
  turns.get(sessionId)?.resume?.(value);
}

// ---- EventSource stand-in ------------------------------------------------------------

export class MockEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials = false;
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private readonly sessionId: string | null;

  constructor(url: string | URL) {
    super();
    this.url = String(url);
    const match = /\/chat\/([^/]+)\/stream/.exec(new URL(this.url, location.origin).pathname);
    this.sessionId = match ? decodeURIComponent(match[1]!) : null;
    setTimeout(() => this.open(), 60);
  }

  private open() {
    if (this.readyState === 2) return;
    this.readyState = 1;
    this.onopen?.(new Event('open'));
    if (!this.sessionId) return;
    let set = sources.get(this.sessionId);
    if (!set) sources.set(this.sessionId, (set = new Set()));
    set.add(this);
    const turn = turns.get(this.sessionId);
    this.deliver({ type: 'state', data: { running: Boolean(turn) }, seq });
    // Late joiners replay the turn so far, as the real stream does after Last-Event-ID.
    if (turn) for (const entry of turn.log) this.deliver(entry);
  }

  deliver(entry: { type: string; data: unknown; seq: number }) {
    if (this.readyState !== 1) return;
    const event = new MessageEvent(entry.type, { data: JSON.stringify(entry.data), lastEventId: String(entry.seq) });
    this.dispatchEvent(event);
  }

  close() {
    this.readyState = 2;
    if (this.sessionId) sources.get(this.sessionId)?.delete(this);
  }
}

