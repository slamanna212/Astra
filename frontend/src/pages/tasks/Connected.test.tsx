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
it('saves the objective and nonblank acceptance checks with the task', async () => {
  const writes = serve();
  render(<TaskDrawer session="new" draft={vi.fn()} />, { route: '/chats/new?task=' });
  fireEvent.change(await screen.findByLabelText('Task title'), { target: { value: 'Retries' } });
  fireEvent.change(screen.getByLabelText('Objective'), { target: { value: ' Bound retries ' } });
  fireEvent.change(screen.getByLabelText('Acceptance checks'), { target: { value: 'Timeout\n\n Backoff ' } });
  fireEvent.click(screen.getByText('Create task'));
  await waitFor(() => expect(writes).toEqual([[`${API_BASE}/connected`, 'POST', {
    session: 'new', title: 'Retries', project: '', objective: 'Bound retries', checks: ['Timeout', 'Backoff'],
  }]]));
});
const record = {
  ...task, objective: 'Bound retries', checks: ['Backoff verified'], status: 'done', outcome: 'needs_review',
  stop: 'Open a PR', delivery: 'merged', items: [],
  attempts: [{ id: 'turn-1', session: 'chat a', started_at: 100, state: 'finished',
    children: [{ id: 'child-1', title: 'Check timeouts', state: 'failed' }] }],
};
it('shows the work record and child evidence separately from the final outcome', async () => {
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [record] }));
  render(<TaskDrawer session="chat a" draft={vi.fn()} />, { route: '/?task=abc' });
  expect(await screen.findByText('Bound retries')).toBeVisible();
  for (const text of ['Backoff verified', 'Open a PR', 'Merged, not deployed', 'Finished', 'Failed', 'Check timeouts']) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(screen.getByText('Outcome: Needs review')).toBeVisible();
  expect(screen.getByRole('link', { name: /Attempt 1/ })).toHaveAttribute('href', '/chats/chat%20a');
});
it('surfaces review outcomes and scope even after an attempt finished', async () => {
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [record] }));
  render(<ConnectedInbox />);
  expect(await screen.findByText('Needs attention')).toBeVisible();
  expect(screen.getAllByText(/Needs review.*Open a PR/)).toHaveLength(2);
});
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

it('shows the outcome and stop in the chat task list', async () => {
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [record] }));
  render(<TaskDrawer session="chat a" draft={vi.fn()} />, { route: '/?task=' });
  expect(await screen.findByText(/Needs review · Open a PR/)).toBeVisible();
});

it('keeps the interrupted attempt evidence and checkpoint link after later runs', async () => {
  const attempt = { ...record.attempts[0], state: 'interrupted', activity: 'Check before retry',
    evidence: [{ ItemId: 'abc:1', Tests: '14 passed' }] };
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [{ ...record, attempts: [attempt] }] }));
  render(<TaskDrawer session="chat a" draft={vi.fn()} />, { route: '/?task=abc' });
  expect(await screen.findByText('Check before retry')).toBeVisible();
  expect(screen.getByText('14 passed')).toBeVisible();
  expect(screen.getByRole('link', { name: /Review checkpoint/ })).toHaveAttribute('href', '/tasks?task=turn-1');
});

it('keeps blocked work visible while the outcome is open', async () => {
  vi.stubGlobal('fetch', async () => jsonResponse({ tasks: [{ ...task, items: [], outcome: 'open' }] }));
  render(<ConnectedInbox part="attention" />);
  expect(await screen.findByText(/Blocked · Platform/)).toBeVisible();
});
