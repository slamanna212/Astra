import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { WorkspaceCard } from './Workspace';
it('drafts only the selected plan item with no auto send', () => {
  const draft = vi.fn();
  render(
    <WorkspaceCard
      card={{ kind: 'plan', title: 'Options', rows: [{ Step: 'First' }, { Step: 'Second' }] }}
      onReference={draft}
    />,
  );
  fireEvent.click(screen.getByLabelText('Select row 2'));
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Draft implementation'));
  expect(draft.mock.calls[0]?.[0]).toContain('Second');
  expect(draft.mock.calls[0]?.[0]).toContain('ItemId');
  expect(draft.mock.calls[0]?.[0]).toContain('no publication or deployment');
  expect(draft.mock.calls[0]?.[0]).not.toContain('First');
});
