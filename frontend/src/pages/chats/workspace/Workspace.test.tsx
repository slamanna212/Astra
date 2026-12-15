import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { WorkspaceCard } from './Workspace';
import { submitted } from './selection';
it('drafts only the selected plan item with no auto send', async () => {
  const draft = vi.fn();
  render(
    <WorkspaceCard
      card={{ kind: 'plan', title: 'Options', rows: [{ Step: 'First' }, { Step: 'Second' }] }}
      onReference={draft}
    />,
  );
  fireEvent.click(screen.getByLabelText('Select row 2'));
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Implement & open PR' }));
  const pr = await screen.findByRole('button', { name: 'Draft implementation' });
  expect(pr).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'team/app' } });
  expect(pr).toBeEnabled(); // base defaults to main
  fireEvent.change(screen.getByLabelText('Base branch'), { target: { value: 'bad base' } });
  expect(pr).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Base branch'), { target: { value: 'release/v2' } });
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(pr);
  expect(draft.mock.calls[0]?.[0]).toMatch(/\nDelivery: Implement, test and open a PR for team\/app targeting release\/v2\.$/);
  fireEvent.click(screen.getByRole('button', { name: 'Implement locally' }));
  expect(draft.mock.calls[1]?.[0]).toMatch(/\nDelivery: Implement locally\.$/);
  fireEvent.click(screen.getByRole('button', { name: 'Use selection' }));
  expect(draft.mock.calls[2]?.[0]).toContain('Second');
  expect(draft.mock.calls[2]?.[0]).not.toMatch(/Delivery:|First|open a PR/);
  expect(draft.mock.calls[0]?.[0]).toContain('Second');
  expect(draft.mock.calls[0]?.[0]).toContain('ItemId');
  const text = String(draft.mock.calls[0]?.[0]);
  expect(text).toMatch(/^Implement only these selected items — Options/);
  const legacy = text.replace('items —', 'items; no publication or deployment —');
  expect(submitted(text)?.rows[0]?.Item).toBe('Second');
  expect(submitted(legacy)).toEqual(submitted(text));
  expect(draft.mock.calls[0]?.[0]).not.toContain('First');
});
