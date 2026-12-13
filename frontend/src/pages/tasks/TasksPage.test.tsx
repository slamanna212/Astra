import { screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import TasksPage from './TasksPage';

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
