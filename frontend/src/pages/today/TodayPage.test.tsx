import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import TodayPage from './TodayPage';
import { matchNavItem } from '../../layout/navItems';
import { jsonResponse, render } from '../../test/render';

it('keeps Today details in Work with the phone back action', () => {
  expect(matchNavItem('/today/item')).toMatchObject({ label: 'Today', group: 'work', hasDetail: true });
});

afterEach(() => vi.unstubAllGlobals());
const row = { id: 'review:1', title: 'Check backups', detail: 'Review required', kind: 'review', target: '/deliverables?tab=review&review=1', at: 100 };
const snapshot = { seen_at: 20, as_of: 120, needs: [row], recent: [], day: [], status: [], errors: [] };
function mount(data: unknown = snapshot, route = '/today') {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(data));
  vi.stubGlobal('fetch', fetcher);
  return { fetcher, ...render(<Routes><Route path="/today/:item?" element={<TodayPage />} /></Routes>, { route }) };
}

it('renders the ordered briefing, nested work and exact owner link in detail', async () => {
  const { fetcher } = mount({ ...snapshot,
    recent: [{ ...row, id: 'r', title: 'Audit', children: [{ ...row, id: 'child', title: 'Verify', target: '/tasks?task=a%2Fb' }] }],
    day: [{ ...row, id: 'd', title: 'Renew' }], status: [{ ...row, id: 's', title: 'Offline' }],
  });
  await screen.findByText('Check backups');
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/profiles/default/today');
  expect(screen.getAllByRole('region').map(el => el.getAttribute('aria-label'))).toEqual(['Needs you', 'Since you last checked', 'Your day', 'Status']);
  expect(screen.getByText('Verify').closest('[role=listitem]')?.parentElement?.closest('[role=listitem]')).toHaveTextContent('Audit');
  fireEvent.click(screen.getByText('Check backups'));
  expect(await screen.findByRole('link', { name: /Open review/ })).toHaveAttribute('href', row.target);
  fireEvent.click(screen.getByText('Verify'));
  expect(await screen.findByRole('link', { name: /Open task/ })).toHaveAttribute('href', '/tasks?task=a%2Fb');
});

it('matches the real Today route for bookmarked rows', async () => {
  const { createAppRouter } = await import('../../router');
  const { matchRoutes } = await import('react-router');
  const router = createAppRouter();
  expect(matchRoutes(router.routes, '/today/review%3A1')?.at(-1)?.params.item).toBe('review:1');
  router.dispose();
});

it('applies full stream updates, shows source failures and closes on leave', async () => {
  const stream = new EventTarget();
  const close = vi.fn();
  const source = vi.fn(function () { return Object.assign(stream, { close }); });
  vi.stubGlobal('EventSource', source);
  const { unmount } = mount({ ...snapshot, needs: [] });
  await waitFor(() => expect(source).toHaveBeenCalledWith('/api/profiles/default/today/stream'));
  expect(await screen.findByText('Nothing needs you.')).toBeVisible();
  act(() => { stream.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
    ...snapshot, as_of: 130, errors: [{ source: 'OpenTodo', message: 'Offline' }],
  }) })); });
  expect(await screen.findByText('Check backups')).toBeVisible();
  expect(screen.getByText(/OpenTodo: Offline/)).toBeVisible();
  unmount();
  expect(close).toHaveBeenCalled();
});

it('acknowledges only the displayed snapshot, leaving needs alone', async () => {
  const { fetcher } = mount({ ...snapshot, recent: [{ ...row, id: 'r', title: 'Audit' }] });
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as seen' }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/profiles/default/today/seen',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ seen_at: 120 }) })));
  expect(screen.getByText('Check backups')).toBeVisible();
});

it('shows one failure once, preserves order and expands overflow without losing deep links', async () => {
  const needs = Array.from({ length: 7 }, (_, i) => ({ ...row, id: `r${i}`, title: `Review ${i}` }));
  mount({ ...snapshot, needs, status: [needs[0]] }, '/today/r6');
  expect(await screen.findByRole('link', { name: 'Open review' })).toHaveAttribute('href', row.target);
  fireEvent.click(screen.getByRole('button', { name: /Show all/ }));
  expect(screen.getAllByText('Review 0')).toHaveLength(1);
  expect(screen.getAllByText('Review 6')).toHaveLength(2);
});

it('never marks failed recent work as successful', async () => {
  mount({ ...snapshot, recent: [{ ...row, id: 't', kind: 'task', title: 'Sync', detail: 'failed' }] });
  const link = await screen.findByRole('link', { name: /Sync/ });
  expect(link.querySelector('[role=img]')).toHaveAttribute('data-status', 'failed');
});
