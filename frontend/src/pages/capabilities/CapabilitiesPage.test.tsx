import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, render } from '../../test/render';
import CapabilitiesPage from './CapabilitiesPage';
import { usePageContextAction } from '../../layout/contextAction';

/** Stands in for the app header: renders the action the page registered. */
function HeaderAction() {
  const action = usePageContextAction();
  return action ? <button type="button" onClick={action.onClick}>{action.label}</button> : null;
}

afterEach(() => vi.unstubAllGlobals());

const snapshot = {
  warning: null,
  servers: [
    { name: 'atlas', description: 'Maps and places', status: 'lazy', configured: true, reachable: null, registered: true, count: 2, available: false, last_success: null },
    { name: 'orbit', status: 'degraded', configured: true, reachable: false, registered: null, count: 0, available: null, last_success: null },
  ],
  tools: ['tool_search'],
  context: {
    profile: 'default', model: 'demo', workspace: '/workspace', skills: [], memory: ['USER.md (present)'], compression: true,
    sessions: [{ id: 's1', title: 'Homelab restarts', model: 'gpt-5', tools: [], compressions: 2, threshold: 1, context_tokens: 124_000, context_length: 200_000 }],
  },
};

it('shows each check separately, server descriptions and context use, and refreshes from the header action', async () => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(snapshot));
  vi.stubGlobal('fetch', fetcher);
  render(<><CapabilitiesPage /><HeaderAction /></>);
  expect(await screen.findByText('atlas')).toBeInTheDocument();
  expect(screen.getByText('Maps and places')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'available: no' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'reachable: unknown' })).toBeInTheDocument();
  expect(screen.getByText('unreachable')).toBeInTheDocument();
  expect(screen.getByText('demo')).toBeInTheDocument();
  expect(screen.getByText('USER.md')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Homelab restarts/ })).toHaveAttribute('href', '/chats/s1');
  expect(screen.getByRole('img', { name: /62% of/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Refresh MCP/ }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/profiles/default/capabilities/refresh', expect.objectContaining({ method: 'POST' })));
});
