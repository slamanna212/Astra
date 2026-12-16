/**
 * The chat turn stream protocol (`GET /api/chat/{id}/stream`), without any UI state.
 *
 * Owns the EventSource: resuming after the last seen event id, parsing each named frame into a
 * typed payload, telling a server `error` frame (turn failed) from a transport error (connection
 * lost), and reconnecting on the {@link CHAT_RECONNECT_DELAYS_MS} backoff. Frames from a source
 * that has since been replaced or closed are dropped. Callers supply handlers and keep the state.
 */
import { CHAT_RECONNECT_DELAYS_MS } from '../lib/chatRecovery';
import { parseLiveActivityData } from '../lib/liveActivity';
import { chatStreamUrl, type ChatActiveTurn } from './chat';

/** A turn the server saved as interrupted (e.g. by a restart) that the reader can resume. */
export type InterruptedTurn = { goal: string; token: string; uncertain: string[]; events: Record<string, string>[] };

export interface StreamState {
  running: boolean;
  recovery_available?: boolean;
  interrupted?: InterruptedTurn;
}
export interface StreamStarted {
  /** Absent from older servers, whose turns may rewind history. */
  operation?: ChatActiveTurn['operation'];
}
export interface StreamText {
  text: string;
  tps?: number;
}
export interface StreamClarify {
  id: number;
  question: string;
  choices: unknown[] | null;
}
export interface StreamApproval {
  request_id: string;
  command?: string;
  description?: string;
}
export interface StreamStatus {
  kind?: string;
  message?: string;
}
export interface StreamCompaction {
  before_messages?: number;
  after_messages?: number;
}
/** The end of a turn: `done`, `cancel`, or a server `error` frame (with `message`/`error_type`). */
export interface StreamFinish {
  late_steer?: string | null;
  tps?: number;
  output_tokens?: number;
  message?: string;
  error_type?: string;
  recovery_available?: boolean;
}

export interface ChatStreamHandlers {
  /** Every frame with an id, before its handler: the caller records it to resume from. */
  eventId(id: number): void;
  open(): void;
  /**
   * The server's view of the session, sent first on every connection. `resumed` is true when this
   * connection replaced a lost one, so frames may have been missed in between.
   */
  state(state: StreamState, resumed: boolean): void;
  started(payload: StreamStarted): void;
  delta(payload: StreamText): void;
  reasoning(payload: StreamText): void;
  commentary(payload: StreamText): void;
  phase(data: Record<string, unknown>): void;
  tool(data: Record<string, unknown>): void;
  subagent(data: Record<string, unknown>): void;
  status(payload: StreamStatus): void;
  compaction(payload: StreamCompaction): void;
  clarify(payload: StreamClarify): void;
  clarifyResolved(id: number): void;
  approval(payload: StreamApproval): void;
  approvalResolved(): void;
  /** `error` is set for a server `error` frame: the turn failed, the stream itself is fine. */
  finish(payload: StreamFinish | null, kind: 'done' | 'cancel' | 'error'): void;
  /** The connection dropped; a retry is scheduled. `attempt` counts from 1. */
  disconnected(attempt: number): void;
}

export interface ChatStreamConnection {
  /** Skip the backoff wait and reconnect immediately. */
  retryNow(): void;
  close(): void;
}

const parse = <T,>(event: Event): T => JSON.parse((event as MessageEvent).data) as T;

export function openChatStream(
  sessionId: string,
  lastEventId: () => number,
  handlers: ChatStreamHandlers,
): ChatStreamConnection {
  let closed = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let opened = false;
  // Set from a reconnect until the next `state` frame has been handled.
  let resumed = false;

  const remember = (event: Event) => {
    const id = Number((event as MessageEvent).lastEventId);
    handlers.eventId(Number.isSafeInteger(id) ? id : 0);
  };

  const connect = () => {
    if (closed) return;
    source?.close();
    const current = new EventSource(chatStreamUrl(sessionId, lastEventId()));
    source = current;
    const live = () => !closed && source === current;
    const on = (name: string, handler: (event: Event) => void) => {
      current.addEventListener(name, (event) => {
        if (!live() || event.currentTarget !== current) return;
        remember(event);
        handler(event);
      });
    };

    current.onopen = () => {
      if (!live()) return;
      resumed = resumed || opened || attempt > 0;
      opened = true;
      attempt = 0;
      handlers.open();
    };
    on('state', (event) => {
      handlers.state(parse<StreamState>(event), resumed);
      resumed = false;
    });
    on('started', (event) => handlers.started(parse<StreamStarted>(event)));
    on('delta', (event) => handlers.delta(parse<StreamText>(event)));
    on('reasoning', (event) => handlers.reasoning(parse<StreamText>(event)));
    on('commentary', (event) => handlers.commentary(parse<StreamText>(event)));
    on('phase', (event) => handlers.phase(parseLiveActivityData((event as MessageEvent).data)));
    on('tool', (event) => handlers.tool(parseLiveActivityData((event as MessageEvent).data)));
    on('subagent', (event) => handlers.subagent(parseLiveActivityData((event as MessageEvent).data)));
    on('status', (event) => handlers.status(parse<StreamStatus>(event)));
    on('compaction', (event) => handlers.compaction(parse<StreamCompaction>(event)));
    on('clarify', (event) => handlers.clarify(parse<StreamClarify>(event)));
    on('clarify_resolved', (event) => handlers.clarifyResolved(parse<{ id: number }>(event).id));
    on('approval', (event) => handlers.approval(parse<StreamApproval>(event)));
    on('approval_resolved', () => handlers.approvalResolved());
    const finish = (kind: 'done' | 'cancel') => (event: Event) => {
      const data = event instanceof MessageEvent && event.data ? (JSON.parse(event.data) as StreamFinish) : null;
      handlers.finish(data, kind);
    };
    on('done', finish('done'));
    on('cancel', finish('cancel'));

    // `error` is both a server frame (with data) and EventSource's transport failure (without).
    current.addEventListener('error', (event) => {
      if (!live()) return;
      if (event instanceof MessageEvent && event.data) {
        remember(event);
        handlers.finish(JSON.parse(event.data) as StreamFinish, 'error');
        return;
      }
      current.close();
      if (retryTimer !== null) return;
      source = null;
      resumed = true;
      const index = Math.min(attempt, CHAT_RECONNECT_DELAYS_MS.length - 1);
      attempt += 1;
      handlers.disconnected(index + 1);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, CHAT_RECONNECT_DELAYS_MS[index]);
    });
  };

  connect();
  return {
    retryNow() {
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      resumed = true;
      connect();
    },
    close() {
      closed = true;
      source?.close();
      source = null;
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
    },
  };
}
