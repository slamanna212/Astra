import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { jsonResponse, render } from '../../test/render';
import { API_BASE } from '../../api/client';
import { ConnectedInbox } from './ConnectedInbox';
import { TaskDrawer } from '../chats/workspace/TaskDrawer';

vi.mock('../chats/workspace/DevelopmentEvidence', () => ({ DevelopmentEvidence: () => null }));
vi.mock('../chats/workspace/ResearchHistory', () => ({ ResearchHistory: () => null }));
afterEach(() => vi.unstubAllGlobals());
const task = { id: 'abc', title: 'Fix retries', project: 'Platform', kind: 'plan', status: 'blocked',
  sessions: ['chat a'], items: [{ Item: 'Retry', ItemId: 'abc:1', Status: 'blocked' }] };
function serve() {
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!init.body) return jsonResponse({ tasks: [task] });
    const body = JSON.parse(String(init.body));
    writes.push([url, init.method, body]);
    return jsonResponse({ ...task, ...body, sessions: ['chat a', 'new'] });
  });
  return writes;
}
it('groups projects and links attention directly to the blocked item', async () => {
  serve();
  render(<ConnectedInbox />);
  expect(await screen.findByText('Platform')).toBeVisible();
  expect(screen.getByRole('link', { name: /Retry/ })).toHaveAttribute('href', '/chats/chat%20a?task=abc&item=abc%3A1');
});
it('opens linked items and drafts explicit continuation only on request', async () => {
  serve();
  const draft = vi.fn();
  render(<TaskDrawer session="chat a" draft={draft} />, { route: '/chats/chat%20a?task=abc&item=abc%3A1' });
  expect(await screen.findByText('Retry')).toBeVisible();
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Continue task'));
  expect(draft).toHaveBeenCalledWith('Continue task abc\n');
});
it('creates a task in the current chat', async () => {
  const writes = serve();
  render(<TaskDrawer session="new" draft={vi.fn()} />, { route: '/chats/new?task=' });
  fireEvent.change(await screen.findByLabelText('Task title'), { target: { value: 'Follow up' } });
  fireEvent.click(screen.getByText('Create task'));
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected`, 'POST', { session: 'new', title: 'Follow up', project: '' }]]));
});
it('links this chat to an existing task explicitly', async () => {
  const writes = serve();
  render(<TaskDrawer session="new" draft={vi.fn()} />, { route: '/chats/new?task=' });
  fireEvent.click(await screen.findByRole('button', { name: 'Link this chat' }));
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected/abc`, 'PATCH', { session: 'new' }]]));
});
