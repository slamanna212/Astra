import { fireEvent, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { render } from '../../../test/render';
import { TurnChoices, WorkspaceScope } from './Workspace';
import { BlockView } from '../transcript/AssistantBlockRow';
import type { ToolItem } from '../../../lib/turnBlocks';
const item: ToolItem = {
  name: 'present_workspace',
  kind: 'tool',
  key: 'x',
  preview: '',
  status: 'done',
  duration: 1,
  arguments: {},
  argumentsTruncated: false,
  resultTruncated: false,
  risk: false,
  timestamp: null,
  subagents: [],
  result: JSON.stringify({
    astra_workspace: 1,
    kind: 'plan',
    title: 'Example scope',
    rows: [{ Change: 'A' }],
  }),
};
const append = vi.fn();
function show(tool: ToolItem, live = false) {
  const block = { kind: 'activity' as const, key: 'test', items: [tool] };
  // Plans render after the turn's text (TurnChoices), as AssistantBlockRow places them.
  return (
    <WorkspaceScope append={append}>
      <BlockView
        block={block}
        context={{ sessionId: 's', childSessions: [], activityDisplayMode: 'clean' }}
        pendingIsRunning={live}
      />
      <TurnChoices blocks={[block]} />
    </WorkspaceScope>
  );
}
it('keeps one card across live and saved clean display, suppressing risky output', () => {
  const view = render(show(item, true));
  expect(screen.getAllByText('Example scope')).toHaveLength(1);
  view.rerender(show({ ...item, timestamp: 2 }));
  expect(screen.getAllByText('Example scope')).toHaveLength(1);
  fireEvent.click(screen.getByLabelText('Select row 1'));
  fireEvent.click(screen.getByText('Implement locally'));
  expect(append).toHaveBeenCalledTimes(1);
  view.rerender(show({ ...item, risk: true }));
  expect(screen.queryByText('Example scope')).toBeNull();
});
it('shows child results without requiring expanded activity', () => {
  render(
    show({
      ...item,
      name: 'delegate_task',
      arguments: { tasks: [{ goal: 'Review scope' }] },
      result: JSON.stringify({
        results: [{ goal: 'Review scope', summary: 'Unique finding', status: 'completed', model: 'worker' }],
      }),
    }),
  );
  expect(screen.getByText('Unique finding')).toBeInTheDocument();
});
it('shows recorded clarification answers in history', () => {
  render(
    show({
      ...item,
      name: 'clarify',
      result: JSON.stringify({ responses: [{ question: 'Choose', user_response: 'Local only' }] }),
    }),
  );
  expect(screen.getByText('Local only')).toBeInTheDocument();
});
