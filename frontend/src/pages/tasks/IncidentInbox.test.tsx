import { fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import { IncidentInbox } from './IncidentInbox';

afterEach(() => vi.unstubAllGlobals());

it('requires diagnosis and revision and waits for server proof', async () => {
  const incident = { query: 'control', checks: ['engine:test'], alerts: { 'engine:test': 42 }, count: 2, diagnosis: '', revision: '' };
  const fetch = vi.fn(async (_url: string, init: RequestInit) => jsonResponse(init.method === 'POST'
    ? { updated: 2, status: 'open', incident: { ...incident, ...JSON.parse(String(init.body)), proof: { success: false, at: 55 } } }
    : { updated: 1, status: 'open', incident }));
  vi.stubGlobal('fetch', fetch);
  render(<IncidentInbox />);
  const button = await screen.findByRole('button', { name: /Verify/ });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Diagnosis'), { target: { value: 'Timeout' } });
  fireEvent.change(screen.getByLabelText('Fix revision'), { target: { value: 'abcdef1' } });
  fireEvent.click(button);
  expect(await screen.findByText(/Verification failed/)).toBeVisible();
  expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({ updated: 1, diagnosis: 'Timeout', revision: 'abcdef1', verify: true });
});
