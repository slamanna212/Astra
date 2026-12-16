import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../../../api/types';
import type { LiveTurn } from '../../../lib/liveTurn';
import { buildToolResultIndex } from '../../../lib/transcript';
import { buildTranscriptEntries } from '../../../lib/turnBlocks';
import { render } from '../../../test/render';
import { WorkspaceScope } from '../workspace/Workspace';
import { AssistantBlockRow, type BlockContext } from './AssistantBlockRow';
import { LiveTurnRow } from './LiveTurnRow';

const context: BlockContext = { sessionId: 's1', childSessions: [], activityDisplayMode: 'standard' };
const ws = (kind: string, title: string, rows: Record<string, string>[]) =>
  JSON.stringify({ astra_workspace: 1, kind, title, rows });
const DECISION = ws('decision', 'Next steps', [{ Question: 'Restart grafana now?', Options: 'Yes|After hours' }]);
const PLAN = ws('plan', 'Remediation plan', [{ Step: 'Drain node-2' }, { Step: 'Uncordon node-2' }]);
const INCIDENT = ws('incident', 'Firing alerts', [{ severity: 'critical', alertname: 'KubePodCrashLooping', summary: 'grafana restarting' }]);

function message(id: number, overrides: Partial<Message>): Message {
  return {
    id, role: 'assistant', content: null, truncated: false, tool_calls: null, tool_call_id: null, tool_name: null,
    timestamp: 1_700_000_000 + id, token_count: null, finish_reason: null, reasoning: null, display_kind: null,
    display_metadata: null, effect_disposition: null, commentary: null, active: true, compacted: false, ...overrides,
  };
}
const call = (id: string) => ({ id, name: 'present_workspace', arguments: {}, arguments_truncated: false });

/** `a` is rendered before `b` in the document. */
function before(a: HTMLElement, b: HTMLElement) {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function renderSaved(messages: Message[], append = vi.fn()) {
  const entries = buildTranscriptEntries(messages, buildToolResultIndex(messages));
  render(
    <WorkspaceScope append={append}>
      {entries.map((entry) => entry.kind === 'block' && (
        <AssistantBlockRow key={entry.key} entry={entry} last={entry.last} context={context} highlighted={false} running={false} />
      ))}
    </WorkspaceScope>,
    { route: '/chats/s1' },
  );
  return append;
}

describe('next-step choices', () => {
  it('render after the final answer of a saved turn, while read-only cards stay where they were made', () => {
    renderSaved([
      message(1, { role: 'user', content: 'Status?' }),
      message(2, { content: 'Pulling the cluster state.', tool_calls: [call('d'), call('i')] }),
      message(3, { role: 'tool', tool_call_id: 'd', tool_name: 'present_workspace', content: DECISION }),
      message(4, { role: 'tool', tool_call_id: 'i', tool_name: 'present_workspace', content: INCIDENT }),
      message(5, { content: 'Grafana is crash-looping. Pick a next step below.' }),
    ]);
    const answer = screen.getByText(/Pick a next step below/);
    const choices = screen.getByText('Next steps');
    expect(screen.getAllByText('Next steps')).toHaveLength(1);
    expect(before(answer, choices)).toBe(true);
    // CSV / Open as document / Check evidence act on the whole result: it stays inline.
    expect(screen.getAllByText('Firing alerts')).toHaveLength(1);
    expect(before(screen.getByText('Firing alerts'), answer)).toBe(true);
  });

  it('include cards whose action sends the picked rows, after the answer and in presented order', () => {
    const append = renderSaved([
      message(1, { role: 'user', content: 'Status?' }),
      message(2, { content: 'Pulling the cluster state.', tool_calls: [call('p'), call('i'), call('d')] }),
      message(3, { role: 'tool', tool_call_id: 'p', tool_name: 'present_workspace', content: PLAN }),
      message(4, { role: 'tool', tool_call_id: 'i', tool_name: 'present_workspace', content: INCIDENT }),
      message(5, { role: 'tool', tool_call_id: 'd', tool_name: 'present_workspace', content: DECISION }),
      message(6, { content: 'Grafana is crash-looping. Pick a next step below.' }),
    ]);
    const answer = screen.getByText(/Pick a next step below/);
    const plan = screen.getByText('Remediation plan');
    const choices = screen.getByText('Next steps');
    expect(screen.getAllByText('Remediation plan')).toHaveLength(1);
    expect(before(answer, plan)).toBe(true);
    expect(before(plan, choices)).toBe(true);
    expect(before(screen.getByText('Firing alerts'), answer)).toBe(true);

    // Selection and the send action still work in the new place.
    const card = within(screen.getByRole('region', { name: 'Remediation plan' }));
    const send = card.getByRole('button', { name: 'Use selection' });
    expect(send).toBeDisabled();
    fireEvent.click(card.getByRole('checkbox', { name: 'Select row 2' }));
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(append).toHaveBeenCalledTimes(1);
    const draft = String(append.mock.calls[0]![0]);
    expect(draft).toMatch(/^Implement only these selected items — Remediation plan/);
    expect(draft).toContain('Uncordon node-2');
    expect(draft).not.toContain('Drain node-2');
  });

  it('stay below the text of a live turn that keeps streaming after them', () => {
    const turn: LiveTurn = {
      userText: 'Status?', answer: 'Here is what I found.', reasoning: '', state: 'running',
      events: [
        { kind: 'tool', data: { event: 'tool.started', name: 'present_workspace' } },
        { kind: 'tool', data: { event: 'tool.completed', name: 'present_workspace', result: DECISION } },
        { kind: 'assistant', text: 'Here is what I found.' },
      ],
    };
    render(<WorkspaceScope append={vi.fn()}><LiveTurnRow context={context} turn={turn} /></WorkspaceScope>, { route: '/chats/s1' });
    expect(screen.getAllByText('Next steps')).toHaveLength(1);
    expect(before(screen.getByText(/Here is what I found/), screen.getByText('Next steps'))).toBe(true);
  });

  it('of a saved turn move below the live turn that continues it', () => {
    const messages = [
      message(1, { role: 'user', content: 'Status?' }),
      message(2, { content: 'Checking.', tool_calls: [call('d')] }),
      message(3, { role: 'tool', tool_call_id: 'd', tool_name: 'present_workspace', content: DECISION }),
    ];
    const entries = buildTranscriptEntries(messages, buildToolResultIndex(messages)).filter((entry) => entry.kind === 'block');
    const tail = entries.at(-1)!;
    const turn: LiveTurn = {
      userText: null, answer: 'Still going.', reasoning: '', state: 'running', events: [{ kind: 'assistant', text: 'Still going.' }],
    };
    render(
      <WorkspaceScope append={vi.fn()}>
        {entries.slice(0, -1).map((entry) => (
          <AssistantBlockRow key={entry.key} entry={entry} last={false} context={context} highlighted={false} running />
        ))}
        <LiveTurnRow context={context} turn={turn} avatar={false} leading={tail.block.kind === 'activity' ? tail.block : null} savedActivity={tail.turnActivity} />
      </WorkspaceScope>,
      { route: '/chats/s1' },
    );
    expect(screen.getAllByText('Next steps')).toHaveLength(1);
    expect(before(screen.getByText(/Still going/), screen.getByText('Next steps'))).toBe(true);
  });
});
