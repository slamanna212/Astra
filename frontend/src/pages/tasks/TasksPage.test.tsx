import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import { useLocation } from 'react-router';
import TasksPage from './TasksPage';
import * as identity from '../chats/turnIdentity';
import { TurnIdentity } from '../chats/TurnIdentity';
import { loadComposerDraft } from '../../lib/composerDrafts';

afterEach(() => vi.unstubAllGlobals());

const task = (status: string, extra: object = {}) => ({
  status, turn_id: status, session_id: `id ${status}`, operation: 'chat', title: `Chat ${status}`,
  started_at: 100, duration_ms: 222_000, seq: 1, ended_at: status === 'failed' ? 101.5 : null, ...extra,
});

function stub(tasks: object, cron: object = { items: [] }) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => jsonResponse(String(url).endsWith('/connected') ? { tasks: [] } : String(url).includes('/cron') ? cron : tasks));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('scopes header to this session and links an interrupted turn to review', async () => {
  const failed = { session_id: 's', turn_id: 'abc', status: 'failed', operation: 'chat', identity: { model: 'served' } };
  stub({ active: [], history: [{ ...failed, session_id: 'other', identity: { model: 'wrong' } }, failed] });
  expect(identity.route({ identity: null } as never)).toBe('not reported');
  render(<TurnIdentity sessionId="s" running={false} />);
  expect(await screen.findByText(/served/)).toBeVisible();
  expect(screen.queryByText(/wrong/)).toBeNull();
  expect(screen.getByRole('link', { name: /Review checkpoint/ })).toHaveAttribute('href', '/tasks?task=abc');
});

it('groups needs-you, running with step progress, and recent with scheduled runs', async () => {
  stub(
    { active: [task('waiting'), task('running', { steps: { done: 8, failed: 1, running: 1, total: 11 }, step: 'get_pvc_status' })], history: [task('completed')] },
    { items: [{ id: 'brief', name: 'Daily brief', last_run_at: '2026-12-14T07:05:00Z', last_status: 'ok' }] },
  );
  render(<TasksPage />, { route: '/tasks' });
  const needs = await screen.findByRole('region', { name: 'Needs you' });
  expect(within(needs).getByRole('link', { name: 'Answer' })).toHaveAttribute('href', '/chats/id%20waiting');
  const running = screen.getByRole('region', { name: 'Running' });
  expect(within(running).getByText('get_pvc_status')).toBeVisible();
  expect(within(running).getByLabelText('8 of 11 steps, 1 running, 1 failed')).toBeVisible();
  expect(within(running).getByText('3m 42s', { exact: false })).toBeVisible();
  const recent = await screen.findByRole('region', { name: 'Recent' });
  expect(await within(recent).findByText('Daily brief')).toBeVisible();
  expect(within(recent).getByText('cron')).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: 'Scheduled' }));
  expect(screen.queryByRole('region', { name: 'Running' })).toBeNull();
  expect(within(screen.getByRole('region', { name: 'Recent' })).queryByText('Chat completed')).toBeNull();
});

it('resumes a stopped turn by prefilling an editable draft, never sending', async () => {
  const fetch = stub({ active: [], history: [task('cancelled', {
    turn_id: 't1', session_id: 's1', seq: 12,
    identity: { provider: 'proxy', model: 'v2', requested_model: 'primary', quota: { requests_min: [0, 30] } },
  })] });
  render(<TasksPage />, { route: '/tasks?task=t1' });
  // Opened from a link: the selected stopped turn starts expanded.
  expect(await screen.findByText(/Model changed/)).toHaveTextContent('proxy / v2');
  expect(screen.getByText(/0 of 30 requests/)).toBeVisible();
  expect(screen.getByText(/The last action may have run/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Resume in chat' }));
  expect(loadComposerDraft('s1')).toMatch(/t1[\s\S]*Do not repeat external actions/);
  expect(fetch.mock.calls.every(([, init]) => !init || (init as RequestInit).method === undefined || (init as RequestInit).method === 'GET')).toBe(true);
});

it('resolves a connected task link to its chat drawer rather than a missing turn', async () => {
  vi.stubGlobal('fetch', async (url: string) => jsonResponse(url.endsWith('/connected')
    ? { tasks: [{ id: 'a/b', project: '', sessions: ['chat one'], title: 'Audit', items: [], status: 'open', kind: 'plan' }] }
    : { active: [], history: [], items: [] }));
  render(<><TasksPage /><Location /></>, { route: '/tasks?task=a%2Fb' });
  expect(await screen.findByText('/chats/chat%20one?task=a%2Fb')).toBeVisible();
  expect(screen.queryByText(/older than/)).toBeNull();
});

function Location() {
  const location = useLocation();
  return <span>{location.pathname}{location.search}</span>;
}
