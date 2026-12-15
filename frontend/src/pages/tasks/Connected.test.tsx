import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { jsonResponse, render } from '../../test/render';
import { API_BASE } from '../../api/client';
import { useLocation } from 'react-router';
import { loadComposerDraft } from '../../lib/composerDrafts';
import { ConnectedInbox } from './ConnectedInbox';
import { TaskDrawer } from '../chats/workspace/TaskDrawer';

vi.mock('../chats/workspace/DevelopmentEvidence', () => ({ DevelopmentEvidence: () => null }));
vi.mock('../chats/workspace/ResearchHistory', () => ({ ResearchHistory: () => null }));
afterEach(() => vi.unstubAllGlobals());
it('creates and links only after model choice and drafts in the fresh chat', async () => {
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/options')) return jsonResponse({ models: [{ name: 'reasoner', provider: 'cloud' }], providers: ['cloud'] });
    if (!init.body) return jsonResponse({ tasks: [task] });
    writes.push([url, init.method, JSON.parse(String(init.body))]);
    return jsonResponse({ id: 'fresh' });
  });
  function Destination() {
    const location = useLocation();
    return <output>{location.pathname}:{location.state?.taskModel?.provider}</output>;
  }
  render(<><Destination /><TaskDrawer session="chat a" draft={vi.fn()} /></>, { route: '/?task=abc' });
  fireEvent.click(await screen.findByText('Handoff'));
  fireEvent.click(await screen.findByText('Choose model'));
  fireEvent.click(await screen.findByText('reasoner'));
  expect(writes).toEqual([]);
  fireEvent.click(screen.getByText('Open linked chat'));
  await screen.findByText('/chats/fresh:cloud');
  expect(loadComposerDraft('fresh')).toMatch(/^Continue task abc\nResume/);
  expect(writes).toEqual([
    [`${API_BASE}/sessions`, 'POST', { title: task.title, model: 'reasoner' }],
    [`${API_BASE}/connected/abc`, 'PATCH', { session: 'fresh' }],
  ]);
});
it('requires explicit confirmation to combine a duplicate into this task', async () => {
  const writes = serve();
  render(<TaskDrawer session="chat a" draft={vi.fn()} />, { route: '/?task=abc' });
  fireEvent.click(await screen.findByRole('combobox', { name: 'Duplicate task' }));
  fireEvent.click(await screen.findByRole('option', { name: /Backoff follow-up/ }));
  expect(writes).toEqual([]);
  fireEvent.click(screen.getByText('Confirm combine'));
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected/abc`, 'PATCH', { combine: 'other' }]]));
});
it('previews a checkpoint without sending or creating a chat', async () => {
  const writes = serve();
  const draft = vi.fn();
  render(<TaskDrawer session="chat a" draft={draft} />, { route: '/?task=abc' });
  fireEvent.click(await screen.findByText('Handoff'));
  expect(screen.getByText('Verify retries')).toBeVisible();
  expect(screen.getByText('Open linked chat').closest('button')).toBeDisabled();
  expect(writes).toEqual([]);
  expect(draft).not.toHaveBeenCalled();
});
it('patches selected evidence without replacing unrelated fields', async () => {
  const writes = serve();
  render(<TaskDrawer session="chat a" draft={vi.fn()} />, { route: '/?task=abc&item=abc:1' });
  fireEvent.click(await screen.findByText('Edit item'));
  fireEvent.change(screen.getByLabelText('Tests'), { target: { value: '5 passed' } });
  fireEvent.click(screen.getByText('Save item'));
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected/abc`, 'PATCH', { edit_item: { ItemId: 'abc:1', Tests: '5 passed' } }]]));
});
it('ignores stale blockers, empty signals and interruptions without a user action', async () => {
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [{ ...task, status: 'interrupted', items: [
    { Item: 'Done', ItemId: 'a', Status: 'done', Blockers: 'old' },
    { Item: 'Open', ItemId: 'b', Status: 'open', Blockers: 'None', Attention: ' ' },
  ] }] }));
  render(<ConnectedInbox />);
  await screen.findByText('Platform');
  expect(screen.queryByText('Needs attention')).toBeNull();
});
const task = { id: 'abc', handoff: 'Verify retries', title: 'Fix retries', project: 'Platform', kind: 'plan', status: 'blocked',
  sessions: ['chat a'], items: [{ Item: 'Retry', ItemId: 'abc:1', Status: 'blocked' }] };
function serve() {
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!init.body) return jsonResponse({ tasks: [task, { ...task, title: 'Backoff follow-up', id: 'other', items: [], sessions: ['chat a'] }] });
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
  fireEvent.click((await screen.findAllByRole('button', { name: 'Link this chat' }))[0]!);
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected/abc`, 'PATCH', { session: 'new' }]]));
});
