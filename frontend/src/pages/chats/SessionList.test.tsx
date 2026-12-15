import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '../../api/types';
import { jsonResponse, render } from '../../test/render';
import { formatGroupDate } from '../../lib/format';
import { SESSION_GROUP_HEADER_HEIGHT, SESSION_ROW_HEIGHT, SessionList } from './SessionList';

/** Path (no query string) a mocked fetch call was made against, e.g. "/api/profiles/default/sessions/child-a". */
function pathOf(input: Parameters<typeof fetch>[0]): string {
  return new URL(String(input), 'http://localhost').pathname;
}

function makeSession(i: number, overrides: Partial<SessionSummary> = {}): SessionSummary {
  const now = Date.now() / 1000;
  return {
    id: `s-${i}`,
    title: i % 3 === 0 ? null : `Session ${i}`,
    display_name: i % 6 === 0 ? null : `Display ${i}`,
    source: ['cli', 'cron', 'discord', 'subagent', 'tui', 'webui'][i % 6]!,
    model: 'test-model',
    started_at: now - i * 3600,
    last_activity_at: now - i * 60,
    ended_at: null,
    message_count: i,
    tool_call_count: 0,
    input_tokens: 0,
    output_tokens: 0,
    estimated_cost_usd: null,
    pinned: i === 0,
    archived: false,
    hidden: false,
    parent_session_id: null,
    last_activity_description: null,
    ...overrides,
  };
}

const VIEWPORT_HEIGHT = 640;

describe('SessionList', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    // jsdom has no layout; give the scroll container a real viewport so the virtualizer has a window.
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(360);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('renders only a window of a 500-row list', async () => {
    const items = Array.from({ length: 500 }, (_, i) => makeSession(i));
    fetchMock.mockImplementation(async () => jsonResponse({ items, next_cursor: null }));

    render(<SessionList />, { route: '/chats' });

    const rows = await screen.findAllByTestId('session-row');
    const visibleRows = Math.ceil(VIEWPORT_HEIGHT / SESSION_ROW_HEIGHT);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(visibleRows + 2 * 8 + 2);
    expect(rows.length).toBeLessThan(500);

    // Total scroll height still represents the full list, plus the "Pinned" header and one
    // header per activity date (the unpinned rows can span midnight depending on when this runs).
    const dateHeaders = new Set(items.filter((s) => !s.pinned).map((s) => formatGroupDate(s.last_activity_at!))).size;
    const list = screen.getByRole('list', { name: 'Sessions' });
    expect(list).toHaveStyle({ height: `${500 * SESSION_ROW_HEIGHT + (1 + dateHeaders) * SESSION_GROUP_HEADER_HEIGHT}px` });

    // Title fallbacks and pin indicator.
    expect(screen.getByText('Display 3')).toBeInTheDocument();
    expect(screen.getAllByText('Untitled').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Pinned')).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('href', '/chats/s-1');
  });

  it('fetches the next page when the window nears the end of loaded rows', async () => {
    const page1 = Array.from({ length: 5 }, (_, i) => makeSession(i));
    const page2 = Array.from({ length: 5 }, (_, i) => makeSession(i + 5));
    let listCalls = 0;
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/sessions/count')) return jsonResponse({ count: 0 });
      if (url.includes('/chat/active')) return jsonResponse({ turns: [] });
      listCalls += 1;
      return listCalls === 1
        ? jsonResponse({ items: page1, next_cursor: 'c1' })
        : jsonResponse({ items: page2, next_cursor: null });
    });

    render(<SessionList />, { route: '/chats' });

    await waitFor(() => expect(screen.getAllByTestId('session-row')).toHaveLength(10));
    expect(listCalls).toBe(2);
    const listRequestUrls = fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/api/profiles/default/sessions?'));
    expect(listRequestUrls[1]).toContain('cursor=c1');
  });

  it('filters to running chats or chats that need you', async () => {
    const items = [makeSession(1), makeSession(2), makeSession(3)];
    fetchMock.mockImplementation(async (input) => {
      const path = pathOf(input);
      if (path === '/api/profiles/default/chat/active') {
        return jsonResponse({
          turns: [
            { session_id: 's-1', operation: 'chat', waiting: false },
            { session_id: 's-2', operation: 'chat', waiting: true },
          ],
        });
      }
      if (path === '/api/profiles/default/sessions/count') return jsonResponse({ count: 0 });
      return jsonResponse({ items, next_cursor: null });
    });
    const user = userEvent.setup();
    render(<SessionList />, { route: '/chats' });
    await screen.findByRole('img', { name: 'Running' });
    expect(screen.getAllByTestId('session-row')).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: /^Running/ }));
    expect(screen.getAllByTestId('session-row').map((row) => row.getAttribute('href'))).toEqual(['/chats/s-1']);
    await user.click(screen.getByRole('button', { name: /^Needs you/ }));
    expect(screen.getAllByTestId('session-row').map((row) => row.getAttribute('href'))).toEqual(['/chats/s-2']);
  });

  it('marks running and waiting chats on the source dot', async () => {
    const items = [makeSession(1), makeSession(2), makeSession(3)];
    fetchMock.mockImplementation(async (input) => {
      const path = pathOf(input);
      if (path === '/api/profiles/default/chat/active') {
        return jsonResponse({
          turns: [
            { session_id: 's-1', operation: 'chat', waiting: false },
            { session_id: 's-2', operation: 'chat', waiting: true },
          ],
        });
      }
      if (path === '/api/profiles/default/sessions/count') return jsonResponse({ count: 0 });
      return jsonResponse({ items, next_cursor: null });
    });

    render(<SessionList />, { route: '/chats' });

    const running = await screen.findByRole('img', { name: 'Running' });
    const waiting = screen.getByRole('img', { name: 'Waiting for your input' });
    expect(running).toHaveAttribute('data-status', 'running');
    expect(waiting).toHaveAttribute('data-status', 'waiting');
    expect(running.closest('a')).toHaveAttribute('href', '/chats/s-1');
    expect(waiting.closest('a')).toHaveAttribute('href', '/chats/s-2');
    const idleRow = screen.getAllByTestId('session-row').find((row) => row.getAttribute('href') === '/chats/s-3')!;
    expect(idleRow.querySelector('[data-status]')).toBeNull();
  });

  it('colours the dot by session type, and lets a live state override the type hue', async () => {
    // s-1 is cron, s-2 discord, s-3 subagent (see makeSession).
    const items = [makeSession(1), makeSession(2), makeSession(3)];
    fetchMock.mockImplementation(async (input) => {
      const path = pathOf(input);
      if (path === '/api/profiles/default/chat/active') {
        return jsonResponse({
          turns: [
            { session_id: 's-1', operation: 'chat', waiting: false },
            { session_id: 's-2', operation: 'chat', waiting: true },
          ],
        });
      }
      if (path === '/api/profiles/default/sessions/count') return jsonResponse({ count: 0 });
      return jsonResponse({ items, next_cursor: null });
    });

    render(<SessionList />, { route: '/chats' });

    const running = await screen.findByRole('img', { name: 'Running' });
    const waiting = screen.getByRole('img', { name: 'Waiting for your input' });
    const dotColour = (el: Element) => (el as HTMLElement).style.getPropertyValue('--dot-color');
    expect(dotColour(running)).toBe('var(--astra-primary)');
    expect(dotColour(waiting)).toBe('var(--astra-accent)');
    expect(running.closest('a')).toHaveAttribute('data-run', 'running');
    expect(waiting.closest('a')).toHaveAttribute('data-run', 'waiting');

    const idleRow = screen.getAllByTestId('session-row').find((row) => row.getAttribute('href') === '/chats/s-3')!;
    expect(idleRow).not.toHaveAttribute('data-run');
    expect(dotColour(idleRow.querySelector('span[aria-hidden]')!)).toBe('var(--mantine-color-violet-6)');
  });

  it('shows an empty state', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ items: [], next_cursor: null }));
    render(<SessionList />, { route: '/chats' });
    expect(await screen.findByText('No sessions.')).toBeInTheDocument();
  });

  describe('sub-agent sessions', () => {
    const parent = makeSession(0, { source: 'webui' });

    function mockFetch() {
      fetchMock.mockImplementation(async (input) => {
        const path = pathOf(input);
        if (path === '/api/profiles/default/sessions/count') return jsonResponse({ count: 0 });
        if (path === '/api/profiles/default/sessions') return jsonResponse({ items: [parent], next_cursor: null });
        if (path === '/api/profiles/default/chat/active') return jsonResponse({ turns: [] });
        throw new Error(`unexpected fetch: ${path}`);
      });
    }

    const childFetches = () =>
      fetchMock.mock.calls.filter((c) => {
        const path = pathOf(c[0]);
        return path.endsWith('/children') || path.endsWith('/child-a');
      });

    it('lists the parent as a plain row with no nested children or count badge', async () => {
      mockFetch();
      render(<SessionList selectedId="s-0" />, { route: '/chats/s-0' });

      const rows = await screen.findAllByTestId('session-row');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveAttribute('aria-current', 'page');
      expect(rows[0]).toHaveStyle({ height: `${SESSION_ROW_HEIGHT}px` });
      // Only the pinned header, the row, and nothing nested beneath it.
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.queryByText('Sub-agent child-a')).not.toBeInTheDocument();
      expect(screen.queryByTitle(/sub-agent/i)).not.toBeInTheDocument();
      expect(childFetches()).toHaveLength(0);
    });

    it('renders normally with a sub-agent chat open that is not in the list', async () => {
      mockFetch();
      render(<SessionList selectedId="child-a" />, { route: '/chats/child-a' });

      const rows = await screen.findAllByTestId('session-row');
      expect(rows).toHaveLength(1);
      expect(rows[0]).not.toHaveAttribute('aria-current');
      expect(screen.queryByText('Sub-agent child-a')).not.toBeInTheDocument();
      expect(childFetches()).toHaveLength(0);
    });
  });

  it('shows an archived-count toggle that switches the list to archived sessions', async () => {
    const active = [makeSession(0)];
    const archived = [makeSession(1, { archived: true })];
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/sessions/count')) return jsonResponse({ count: 3 });
      if (url.includes('status=archived')) return jsonResponse({ items: archived, next_cursor: null });
      return jsonResponse({ items: active, next_cursor: null });
    });

    const user = userEvent.setup();
    render(<SessionList />, { route: '/chats' });

    const toggle = await screen.findByText('Show 3 archived');
    await user.click(toggle);

    await screen.findByText('Back to active');
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('status=archived');
  });
  describe('type filter', () => {
    const listUrls = () =>
      fetchMock.mock.calls
        .map((c) => new URL(String(c[0]), 'http://localhost'))
        .filter((u) => u.pathname === '/api/profiles/default/sessions');
    const countUrls = () =>
      fetchMock.mock.calls
        .map((c) => new URL(String(c[0]), 'http://localhost'))
        .filter((u) => u.pathname === '/api/profiles/default/sessions/count');

    beforeEach(() => {
      localStorage.clear();
      fetchMock.mockImplementation(async (input) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname.endsWith('/sessions/count')) {
          // 2 sessions per requested source, so counts are distinguishable by how many were asked for.
          return jsonResponse({ count: 2 * url.searchParams.getAll('source').length });
        }
        if (url.pathname.endsWith('/chat/active')) return jsonResponse({ turns: [] });
        return jsonResponse({ items: [makeSession(1)], next_cursor: null });
      });
    });

    it('hides cron and oneshot by default and says how many are hidden', async () => {
      render(<SessionList />, { route: '/chats' });

      await screen.findAllByTestId('session-row');
      expect(screen.getByRole('radio', { name: 'Chats' })).toHaveAttribute('aria-checked', 'true');
      expect(listUrls()[0]!.searchParams.getAll('source')).toEqual(['webui', 'cli', 'tui', 'discord']);

      // Sub-agents are not "hidden by type": no preset lists them.
      expect(await screen.findByText('4 hidden by type')).toBeInTheDocument();
      const hidden = countUrls().find((u) => u.searchParams.get('status') === 'active');
      expect(hidden!.searchParams.getAll('source')).toEqual(['cron', 'oneshot']);
    });

    it('switches presets; All sends no source filter and hides nothing', async () => {
      const user = userEvent.setup();
      render(<SessionList />, { route: '/chats' });
      await screen.findAllByTestId('session-row');

      await user.click(screen.getByRole('radio', { name: 'Automated' }));
      await waitFor(() => expect(listUrls().at(-1)!.searchParams.getAll('source')).toEqual(['cron', 'oneshot']));

      await user.click(screen.getByRole('radio', { name: 'All' }));
      await waitFor(() => expect(listUrls().at(-1)!.searchParams.has('source')).toBe(false));
      expect(screen.queryByText(/hidden by type/)).not.toBeInTheDocument();
      // All covers every type except sub-agents.
      expect(JSON.parse(localStorage.getItem('astra.profile.default:sessionList.sources')!)).toEqual(
        ['webui', 'cli', 'tui', 'discord', 'cron', 'oneshot'],
      );
    });

    it('lists sub-agents (flat) only when the type is picked in the custom filter', async () => {
      localStorage.setItem('astra.profile.default:sessionList.sources', JSON.stringify(['subagent']));
      render(<SessionList />, { route: '/chats' });

      await screen.findAllByTestId('session-row');
      expect(screen.getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
      expect(listUrls()[0]!.searchParams.getAll('source')).toEqual(['subagent']);
    });

    it('maps an old all-types selection (with subagent) back to the All preset', async () => {
      localStorage.setItem(
        'astra.profile.default:sessionList.sources',
        JSON.stringify(['webui', 'cli', 'tui', 'discord', 'subagent', 'cron', 'oneshot']),
      );
      render(<SessionList />, { route: '/chats' });

      await screen.findAllByTestId('session-row');
      expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
      expect(listUrls()[0]!.searchParams.has('source')).toBe(false);
    });

    it('custom menu toggles a type, clears the preset and marks the funnel active', async () => {
      const user = userEvent.setup();
      render(<SessionList />, { route: '/chats' });
      await screen.findAllByTestId('session-row');

      const funnel = screen.getByRole('button', { name: 'Custom type filter' });
      expect(funnel).toHaveAttribute('aria-pressed', 'false');
      await user.click(funnel);

      const cron = await screen.findByRole('menuitemcheckbox', { name: /cron/ });
      expect(cron).toHaveAttribute('aria-checked', 'false');
      await user.click(cron);

      await waitFor(() =>
        expect(listUrls().at(-1)!.searchParams.getAll('source')).toEqual(['webui', 'cli', 'tui', 'discord', 'cron']),
      );
      // Menu stays open for further toggles.
      expect(screen.getByRole('menuitemcheckbox', { name: /cron/ })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
      expect(funnel).toHaveAttribute('aria-pressed', 'true');
    });

    it('restores a remembered selection and ignores unknown ids', async () => {
      localStorage.setItem('astra.profile.default:sessionList.sources', JSON.stringify(['oneshot', 'nope', 'cron']));
      render(<SessionList />, { route: '/chats' });

      await screen.findAllByTestId('session-row');
      expect(screen.getByRole('radio', { name: 'Automated' })).toHaveAttribute('aria-checked', 'true');
      expect(listUrls()[0]!.searchParams.getAll('source')).toEqual(['cron', 'oneshot']);
    });

    it('shows the empty state without fetching when no type is selected', async () => {
      localStorage.setItem('astra.profile.default:sessionList.sources', '[]');
      render(<SessionList />, { route: '/chats' });

      expect(await screen.findByText('No sessions.')).toBeInTheDocument();
      expect(listUrls()).toHaveLength(0);
    });
  });
});
