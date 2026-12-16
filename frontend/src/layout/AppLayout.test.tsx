import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../test/render';

vi.mock('@mantine/spotlight', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mantine/spotlight')>();
  return { ...actual, Spotlight: () => null };
});
vi.mock('../components/SearchSpotlight', () => ({ SearchSpotlight: () => null }));

const profile = {
  name: 'default', title: 'Default', description: '', role: null, avatar_url: null, has_avatar: false,
  model: 'gpt-5', provider: 'codex', is_default: true, hidden: false, section: null, bot_session_id: null,
  running: false, updated_at: 1, preview: null, message_count: 0, unread: false,
};

function fetchMockCalls(): string[] {
  return vi.mocked(fetch).mock.calls.map(([url]) => String(url));
}

function mockApi({ waiting = 0 } = {}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith('/api/bots')) return jsonResponse({ profiles: [profile, { ...profile, name: 'work', title: 'Work', is_default: false }] });
    if (url.startsWith('/api/health')) return jsonResponse({ status: 'ok', version: '0.21.5', state_db: { ok: true } });
    if (url.includes('/chat/active')) {
      return jsonResponse({
        turns: Array.from({ length: waiting }, (_, i) => ({ session_id: `s${i}`, operation: 'chat', waiting: true })),
      });
    }
    return jsonResponse({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('AppLayout', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('groups the nav, keeps Settings out of it, and falls back to New chat', async () => {
    mockApi();
    const { AppLayout } = await import('./AppLayout');
    render(<AppLayout />, { route: '/memories' });
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByText('Work')).toBeInTheDocument();
    expect(within(nav).getByText('Agent')).toBeInTheDocument();
    expect(within(nav).getByText('System')).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New chat/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument();
  });

  it('moves logout and settings into the profile menu', async () => {
    mockApi();
    const { AppLayout } = await import('./AppLayout');
    render(<AppLayout />, { route: '/chats' });
    await userEvent.click(await screen.findByRole('button', { name: /Bot menu: Default/ }));
    expect(await screen.findByRole('menuitem', { name: 'Log out' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Work' })).toBeInTheDocument();
  });

  it('shows a sand dot on Task center only when something needs the user', async () => {
    mockApi({ waiting: 2 });
    const { AppLayout } = await import('./AppLayout');
    render(<AppLayout />, { route: '/chats' });
    expect(await screen.findByTestId('needs-you-dot')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Task center, 2 waiting' })).toBeInTheDocument();
    // The dot reads the shared active-turns poll; the shell never polls the Task center history.
    expect(fetchMockCalls().some((url) => url.includes('/tasks'))).toBe(false);
  });

  it('shows a page-registered context action instead of the fallback', async () => {
    mockApi();
    const { AppLayout } = await import('./AppLayout');
    const { useContextAction } = await import('./contextAction');
    const { IconPlus } = await import('@tabler/icons-react');
    const onClick = vi.fn();
    function Page() {
      useContextAction({ label: 'New skill', icon: IconPlus, onClick });
      return null;
    }
    render(<><AppLayout /><Page /></>, { route: '/skills' });
    await userEvent.click(await screen.findByRole('button', { name: /New skill/ }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /New chat/ })).not.toBeInTheDocument();
  });
});
