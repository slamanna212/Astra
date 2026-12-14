import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import { apiFetch } from '../../../api/client';
import { DevelopmentEvidence } from './DevelopmentEvidence';

vi.mock('../../../api/client', () => ({ apiFetch: vi.fn() }));

it('isolates selected evidence and refreshes only on request', async () => {
  const task = {
    id: 'plan', kind: 'plan', repo: 'org/app', base: 'main', title: 'Plan', delivery: 'pr',
    status: 'review', project: '', sessions: [], updated: 1,
    items: [
      { ItemId: 'one', Item: 'Fix', Diff: 'a.ts', Tests: 'passed', Blockers: 'auth',
        External: 'cron', PR: '7', SHA: 'a'.repeat(40) },
      { ItemId: 'two', Item: 'Unrelated' },
    ] as Record<string, string>[],
  };
  vi.mocked(apiFetch).mockResolvedValue({ stale: true, head: 'b'.repeat(40), ci: 'pending', state: 'open' });
  render(<DevelopmentEvidence task={task} itemId="one" />);
  expect(screen.queryByText('Unrelated')).toBeNull();
  for (const text of ['a.ts', 'passed', 'auth', 'cron']) expect(screen.getByText(text)).toBeTruthy();
  expect(apiFetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
  expect(await screen.findByText(/stale/i)).toBeTruthy();
});
