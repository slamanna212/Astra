import { describe, expect, it } from 'vitest';
import type { LiveActivityEvent } from './liveActivity';
import { deriveLiveStatus, liveStepCounts, type LiveTurn } from './liveTurn';
import { buildLiveBlocks, type ActivityBlock } from './turnBlocks';

function turn(overrides: Partial<LiveTurn> = {}): LiveTurn {
  return { userText: 'Question', answer: '', reasoning: '', events: [], state: 'running', ...overrides };
}

const status = (value: LiveTurn) => deriveLiveStatus(value, buildLiveBlocks(value)).label;

describe('deriveLiveStatus', () => {
  it.each([
    ['Sending', turn({ state: 'sending' })],
    ['Reconnecting', turn({ state: 'reconnecting' })],
    ['Stopped with an error', turn({ state: 'failed' })],
    ['Finishing', turn({ state: 'finishing' })],
    ['Could not refresh saved history', turn({ state: 'unreconciled' })],
    ['Starting', turn({})],
    ['Preparing agent', turn({ events: [{ kind: 'phase', data: { phase: 'preparing', label: 'Preparing agent' } }] })],
    ['Waiting for the model', turn({ events: [{ kind: 'phase', data: { phase: 'model', label: '' } }] })],
    ['Thinking', turn({ events: [{ kind: 'reasoning', text: 'hmm' }] })],
    ['Writing', turn({ events: [{ kind: 'reasoning', text: 'hmm' }, { kind: 'assistant', text: 'Hi' }] })],
    ['Running command', turn({ events: [{ kind: 'tool', data: { event: 'tool.started', name: 'terminal' } }] })],
    ['Working', turn({ events: [{ kind: 'phase', data: { phase: 'model_done', label: '' } }] })],
  ])('reports %s', (expected, value) => {
    expect(status(value)).toBe(expected);
  });

  it('marks failures as errors so they are not shown with a spinner', () => {
    expect(deriveLiveStatus(turn({ state: 'failed' }), []).tone).toBe('error');
    expect(deriveLiveStatus(turn(), []).tone).toBe('active');
  });
});

describe('liveStepCounts', () => {
  const running = turn({ userText: null, events: [{ kind: 'tool', data: { event: 'tool.started', name: 'terminal' } }] });

  const subagent = (event: string, id: string, extra: Record<string, unknown> = {}): LiveActivityEvent =>
    ({ kind: 'subagent', data: { event, subagent_id: id, goal: id, ...extra } });
  const toolEvent = (event: string, name: string): LiveActivityEvent => ({ kind: 'tool', data: { event, name } });

  it('counts only the live steps of a fresh turn', () => {
    expect(liveStepCounts(running)).toEqual({ done: 0, failed: 0, running: 1, total: 1 });
  });

  it('includes the saved steps a continued turn carries, as the transcript does', () => {
    const saved = buildLiveBlocks(turn({ events: [
      { kind: 'tool', data: { event: 'tool.started', name: 'terminal' } },
      { kind: 'tool', data: { event: 'tool.completed', name: 'terminal' } },
    ] })).find((block): block is ActivityBlock => block.kind === 'activity')!;
    const savedTools = saved.items.filter((item) => item.kind === 'tool').length;
    expect(liveStepCounts(running, saved)?.total).toBe(savedTools + 1);
    expect(liveStepCounts(running, saved)?.running).toBe(1);
  });

  it('counts a saved call still awaiting its result as running, as the step card shows it', () => {
    const pending: ActivityBlock = { kind: 'activity', key: 'saved', items: [{
      kind: 'tool', key: 'saved-1', name: 'terminal', arguments: null, argumentsTruncated: false, preview: '',
      status: 'pending', duration: null, result: null, resultTruncated: false, risk: false, timestamp: null, subagents: [],
    }] };
    expect(liveStepCounts(running, pending)).toEqual({ done: 0, failed: 0, running: 2, total: 2 });
  });

  it('counts each subagent as its own step as it completes', () => {
    const base: LiveActivityEvent[] = [
      toolEvent('tool.started', 'delegate_task'),
      subagent('subagent.start', 's1'),
      subagent('subagent.start', 's2'),
      subagent('subagent.complete', 's1', { status: 'completed' }),
    ];
    expect(liveStepCounts(turn({ events: base }))).toEqual({ done: 1, failed: 0, running: 1, total: 2 });
    expect(liveStepCounts(turn({ events: [...base, subagent('subagent.complete', 's2', { status: 'completed' })] })))
      .toEqual({ done: 2, failed: 0, running: 0, total: 2 });
  });

  it('counts a failed subagent as failed and a non-delegate tool as before', () => {
    const events: LiveActivityEvent[] = [
      toolEvent('tool.started', 'terminal'),
      toolEvent('tool.started', 'delegate_task'),
      subagent('subagent.start', 's1'),
      subagent('subagent.complete', 's1', { status: 'failed' }),
    ];
    expect(liveStepCounts(turn({ events }))).toEqual({ done: 0, failed: 1, running: 1, total: 2 });
  });

  it('counts background subagent children even after the host call completed', () => {
    const base: LiveActivityEvent[] = [
      toolEvent('tool.completed', 'delegate_task'),
      subagent('subagent.start', 's1'),
    ];
    expect(liveStepCounts(turn({ events: base }))).toEqual({ done: 0, failed: 0, running: 1, total: 1 });
    expect(liveStepCounts(turn({ events: [...base, subagent('subagent.complete', 's1', { status: 'completed' })] })))
      .toEqual({ done: 1, failed: 0, running: 0, total: 1 });
  });
});
