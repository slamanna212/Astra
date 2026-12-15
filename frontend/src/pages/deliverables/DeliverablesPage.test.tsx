import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import DeliverablesPage from './DeliverablesPage';
import { diffLines } from './types';

afterEach(() => vi.unstubAllGlobals());

it('opens the requested report revision rather than latest', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url:string) => url.endsWith('/id1') ? jsonResponse({text:'original report'}) : url.endsWith('/id2') ? jsonResponse({text:'later report'}) : jsonResponse([2,1].map(version => ({version,id:`id${version}`,session:'s',path:'test.txt',size:32,created:'2026-12-14 09:00:00'})))));
  render(<DeliverablesPage/>,{route:'/deliverables?revision=id1'});
  expect(await screen.findByText('original report')).toBeVisible();
});

const decision = { id: 'key', sha: 'b'.repeat(40), base_sha: 'a'.repeat(40) };
const body = (fetcher: { mock: { calls: unknown[][] } }, suffix: string) =>
  JSON.parse(String((fetcher.mock.calls.find(([url]) => String(url).endsWith(suffix))?.[1] as RequestInit | undefined)?.body));

it('lists artifacts by file with versions, chat link and escaped content', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/id2')) return jsonResponse({ text: '<script>unsafe</script>' });
    if (url.endsWith('/id1')) return jsonResponse({ text: 'older' });
    return jsonResponse([
      { id: 'id2', path: 'notes/test.txt', version: 2, session: 's1', session_title: 'Homelab restarts', created: '2026-12-14 09:00:00', size: 2048 },
      { id: 'id1', path: 'notes/test.txt', version: 1, session: 's1', session_title: 'Homelab restarts', created: '2026-12-13 09:00:00', size: 1024 },
    ]);
  }));
  render(<DeliverablesPage />, { route: '/deliverables' });
  expect(await screen.findByText('<script>unsafe</script>')).toBeVisible();
  expect(screen.getAllByText('test.txt')).toHaveLength(2); // list row + viewer title, one row per file
  expect(screen.getByRole('link', { name: 'Homelab restarts' })).toHaveAttribute('href', '/chats/s1');
  expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/api/profiles/default/deliverables/id2/download');
  fireEvent.click(screen.getByRole('button', { name: 'Compare v1' }));
  expect(await screen.findByText('-older')).toBeVisible();
  expect(screen.getByText('+<script>unsafe</script>')).toBeVisible();
});

it('diffs lines with a longest common subsequence', () => {
  expect(diffLines('a\nb\nc', 'a\nc\nd').map((l) => l.text)).toEqual([' a', '-b', ' c', '+d']);
});

async function loadReview(fetcher: (url: string, init?: RequestInit) => Promise<Response>) {
  // The artifacts tab stays mounted and lists revisions too.
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
    String(url).endsWith('/deliverables') ? Promise.resolve(jsonResponse([])) : fetcher(url, init)));
  render(<DeliverablesPage />, { route: '/deliverables?tab=review&repo=slamanna212/demo&head=feature&title=Title' });
  const dialog = await screen.findByRole('dialog', { name: 'New review' });
  expect(within(dialog).getByLabelText('Head branch')).toHaveValue('feature');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Load diff' }));
}

it('blocks unsafe approval and sends side-specific notes with a change request', async () => {
  const files = [{ path: 'src/a', status: 'modified', lines: [{ old: 2, text: '-old' }, { new: 3, text: '+new' }] }];
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) =>
    jsonResponse(url.endsWith('/diff') ? { ...decision, files, blockers: ['Unexpected: src/a'], expires_at: Date.now() / 1000 + 600 } : {}));
  await loadReview(fetcher);
  expect(await screen.findByText('Unexpected: src/a')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Approve and create PR' })).toBeDisabled();
  expect(screen.getByText(/Expires in/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add note on src/a old:2' }));
  fireEvent.change(screen.getByLabelText('Note on src/a old:2'), { target: { value: 'Keep this' } });
  expect(screen.getByText(/1 note will go with a change request/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
  const dialog = await screen.findByRole('dialog', { name: 'Request changes' });
  expect(within(dialog).getByLabelText('Change request')).toHaveValue('src/a old:2 — Keep this');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Request changes' }));
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).endsWith('/changes'))).toBe(true));
  expect(body(fetcher, '/changes')).toEqual({ ...decision, comment: 'src/a old:2 — Keep this' });
});

it('approves the exact reviewed commit and shows the pull request', async () => {
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => jsonResponse(
    url.endsWith('/diff') ? { ...decision, blockers: [], files: [{ path: 'test', status: 'added', lines: [{ new: 1, text: '+real' }] }], expires_at: Date.now() / 1000 + 600 }
      : url.endsWith('/approve') ? { url: 'https://github.com/slamanna212/demo/pull/7' } : {}));
  await loadReview(fetcher);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve and create PR' }));
  expect(await screen.findByRole('link', { name: /View PR/ })).toHaveAttribute('href', 'https://github.com/slamanna212/demo/pull/7');
  expect(body(fetcher, '/approve')).toEqual(decision);
});

it('refuses decisions once the review has expired', async () => {
  const fetcher = vi.fn(async (url: string) => jsonResponse(
    url.endsWith('/diff') ? { ...decision, blockers: [], files: [{ path: 'test', status: 'added', lines: [{ new: 1, text: '+real' }] }], expires_at: Date.now() / 1000 - 1 } : {}));
  await loadReview(fetcher);
  expect(await screen.findByText(/expired after 15 minutes/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Approve and create PR' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Request changes' })).toBeDisabled();
});

it('reviews an already-open PR in place and merges it at the reviewed commit', async () => {
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => jsonResponse(
    url.endsWith('/diff') ? { ...decision, pr: 206, blockers: [], files: [{ path: 'workloads/hermes/deployment.yaml', status: 'modified', lines: [{ old: 373, text: '-a' }, { new: 373, text: '+b' }] }], expires_at: Date.now() / 1000 + 600 }
      : url.endsWith('/approve') ? { url: 'https://github.com/slamanna212/HomelabArgoCD/pull/206', merged: 'f'.repeat(40) } : {}));
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
    String(url).endsWith('/deliverables') ? Promise.resolve(jsonResponse([])) : fetcher(url, init)));
  render(<DeliverablesPage />, { route: '/deliverables?tab=review&repo=slamanna212/HomelabArgoCD&head=bump&base=main&title=Bump&pr=206' });
  const dialog = await screen.findByRole('dialog', { name: 'New review' });
  expect(within(dialog).getByText('Pull request #206')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Load diff' }));
  expect(await screen.findByText(/Argo CD may deploy/)).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/approve'))).toBe(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve and merge' }));
  expect(await screen.findByText(/Merged PR #206 at bbbbbbb as fffffff/)).toBeVisible();
  expect(body(fetcher, '/diff')).toMatchObject({ pr: 206, intended: [], deletions: [] });
  expect(body(fetcher, '/approve')).toEqual(decision);
});
