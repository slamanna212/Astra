import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import TasksPage from './TasksPage';
import * as identity from '../chats/turnIdentity';
import { TurnIdentity } from '../chats/TurnIdentity';

it('scopes header to this session and links an interrupted turn to review', async () => {
  const task = { session_id: 's', turn_id: 'abc', status: 'failed', operation: 'chat', identity: { model: 'served' } };
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ active: [], history: [
    { ...task, session_id: 'other', identity: { model: 'wrong' } }, task,
  ] })));
  expect(identity.route({ identity: null } as never)).toBe('not reported');
  render(<TurnIdentity sessionId="s" running={false} />);
  expect(await screen.findByText(/served/)).toBeVisible();
  expect(screen.queryByText(/wrong/)).toBeNull();
  expect(screen.getByRole('link', { name: /Review checkpoint/ })).toHaveAttribute('href', '/tasks?task=abc');
});

afterEach(() => vi.unstubAllGlobals());

it('separates waiting turns from running turns and links to the chat', async () => {
  const task = (status: string) => ({
    status, turn_id: status, session_id: `id ${status}`, operation: 'chat',
    started_at: 100, duration_ms: 1500, seq: 1, ended_at: status === 'failed' ? 101.5 : null,
  });
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
    active: [task('waiting'), task('running')], history: [task('failed')],
  })));
  render(<TasksPage />, { route: '/tasks' });
  for (const [name, status] of [['Waiting', 'waiting'], ['Active', 'running'], ['History', 'failed']]) {
    const section = await screen.findByRole('region', { name });
    expect(within(section).getByRole('link')).toHaveAttribute('href', `/chats/id%20${status}`);
  }
});

it('requires review of an editable checkpoint, never retries on its own', async () => {
  const fetch = vi.fn(async () => jsonResponse({ active: [], history: [{
    turn_id: 't1', session_id: 's1', operation: 'chat', status: 'cancelled', seq: 12,
    started_at: 100, duration_ms: 1500, identity: { provider: 'proxy', model: 'v2',
      requested_model: 'primary', quota: { requests_min: [0, 30] } },
  }] }));
  vi.stubGlobal('fetch', fetch);
  render(<TasksPage />, { route: '/tasks' });
  expect(await screen.findByText(/Model changed/)).toHaveTextContent('proxy / v2');
  expect(screen.getByText(/0 of 30 requests/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Review checkpoint/ }));
  const draft = screen.getByRole('textbox', { name: 'Resume draft' });
  expect((draft as HTMLTextAreaElement).value).toMatch(/t1[\s\S]*Verified work:[\s\S]*Next step:/);
  expect(screen.getByRole('button', { name: /Copy draft/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('button', { name: /Copy draft/ })).toBeEnabled();
  fireEvent.change(draft, { target: { value: 'changed' } });
  expect(screen.getByRole('button', { name: /Copy draft/ })).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(1);
});
