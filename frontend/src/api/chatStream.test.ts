import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_RECONNECT_DELAYS_MS } from '../lib/chatRecovery';
import { openChatStream, type ChatStreamHandlers } from './chatStream';

class Source extends EventTarget {
  static instances: Source[] = [];
  onopen: ((event: Event) => void) | null = null;
  closed = false;
  constructor(readonly url: string) { super(); Source.instances.push(this); }
  close() { this.closed = true; }
  emit(type: string, data: unknown, id: number) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data), lastEventId: String(id) }));
  }
  drop() { this.dispatchEvent(new Event('error')); }
}

function recorder() {
  const calls: [string, ...unknown[]][] = [];
  const handlers = new Proxy({} as ChatStreamHandlers, {
    get: (_target, name: string) => (...args: unknown[]) => { calls.push([name, ...args]); },
  });
  return { calls, handlers, of: (name: string) => calls.filter(([n]) => n === name).map(([, ...args]) => args) };
}

beforeEach(() => {
  Source.instances = [];
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('openChatStream', () => {
  it('parses named frames into typed handler calls and reports each event id first', () => {
    const { calls, handlers } = recorder();
    openChatStream('s1', () => 0, handlers);
    const source = Source.instances[0]!;
    source.onopen?.(new Event('open'));
    source.emit('state', { running: true }, 1);
    source.emit('delta', { text: 'hi', tps: 3 }, 2);
    source.emit('tool', { event: 'tool.completed', name: 'x' }, 3);
    source.emit('clarify_resolved', { id: 7 }, 4);
    source.emit('done', { tps: 1, output_tokens: 2 }, 5);
    expect(calls).toEqual([
      ['open'],
      ['eventId', 1], ['state', { running: true }, false],
      ['eventId', 2], ['delta', { text: 'hi', tps: 3 }],
      ['eventId', 3], ['tool', { event: 'tool.completed', name: 'x' }],
      ['eventId', 4], ['clarifyResolved', 7],
      ['eventId', 5], ['finish', { tps: 1, output_tokens: 2 }, 'done'],
    ]);
  });

  it('treats a server error frame as a failed turn, not a lost connection', () => {
    const { of, handlers } = recorder();
    openChatStream('s1', () => 0, handlers);
    Source.instances[0]!.emit('error', { message: 'boom', error_type: 'x' }, 9);
    expect(of('finish')).toEqual([[{ message: 'boom', error_type: 'x' }, 'error']]);
    expect(of('disconnected')).toEqual([]);
    expect(Source.instances).toHaveLength(1);
  });

  it('reconnects after a transport error from the last event id and flags the state as resumed', () => {
    let last = 0;
    const { of, handlers } = recorder();
    openChatStream('s1', () => last, handlers);
    const first = Source.instances[0]!;
    first.onopen?.(new Event('open'));
    first.emit('state', { running: true }, 4);
    last = 4;
    first.drop();
    expect(first.closed).toBe(true);
    expect(of('disconnected')).toEqual([[1]]);
    first.emit('delta', { text: 'stale' }, 5); // a replaced source is ignored
    expect(of('delta')).toEqual([]);

    vi.advanceTimersByTime(CHAT_RECONNECT_DELAYS_MS[0]);
    const second = Source.instances[1]!;
    expect(second.url).toContain('after_seq=4');
    second.onopen?.(new Event('open'));
    second.emit('state', { running: false }, 6);
    second.emit('state', { running: false }, 7);
    expect(of('state').map(([, resumed]) => resumed)).toEqual([false, true, false]);
  });

  it('backs off with growing delays, and retryNow skips the wait', () => {
    const { of, handlers } = recorder();
    const stream = openChatStream('s1', () => 0, handlers);
    Source.instances[0]!.drop();
    vi.advanceTimersByTime(CHAT_RECONNECT_DELAYS_MS[0]);
    Source.instances[1]!.drop();
    expect(of('disconnected')).toEqual([[1], [2]]);
    stream.retryNow();
    expect(Source.instances).toHaveLength(3);
    vi.advanceTimersByTime(CHAT_RECONNECT_DELAYS_MS[1]);
    expect(Source.instances).toHaveLength(3);
  });

  it('close stops the source and any pending retry', () => {
    const { calls, handlers } = recorder();
    const stream = openChatStream('s1', () => 0, handlers);
    Source.instances[0]!.drop();
    stream.close();
    vi.advanceTimersByTime(60_000);
    expect(Source.instances).toHaveLength(1);
    expect(calls).toEqual([['disconnected', 1]]);
  });
});
