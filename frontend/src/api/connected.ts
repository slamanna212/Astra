import { useQuery } from '@tanstack/react-query';
import { profileQueryKey } from '../lib/profileScope';
import { apiFetch } from './client';

export type ConnectedTask = {
  id: string;
  title: string;
  kind: string;
  status: string;
  project: string;
  sessions: string[];
  repo: string;
  base: string;
  delivery: string;
  release?: string;
  merges?: { head: string; sha: string; url: string }[];
  objective?: string;
  checks?: string[];
  stop?: string;
  outcome?: string;
  attempts?: {
    id: string; session: string; state: string; started_at: number;
    activity?: string; evidence?: Record<string, string>[];
    children: { id: string; state: string; title: string }[];
  }[];
  items: Record<string, string>[];
  updated: number;
  notes?: string;
  handoff?: string;
};

export const connectedKey = profileQueryKey(['connected']);
export function useConnected(enabled = true) {
  return useQuery({
    queryKey: connectedKey,
    queryFn: async ({ signal }) => {
      const data = await apiFetch<{ tasks: ConnectedTask[] }>('/connected', { signal });
      return data.tasks;
    },
    enabled,
    refetchInterval: enabled ? 30000 : false,
  });
}

type Change = {
  id: string; session?: string; project?: string; status?: string; title?: string; notes?: string;
  add_item?: string; edit_item?: { ItemId: string } & Record<string, string>; combine?: string;
}
  | { id?: never; session: string; title: string; project?: string; objective?: string; checks?: string[] };

export function saveConnected({ id, ...body }: Change) {
  return id
    ? apiFetch<ConnectedTask>(`/connected/${encodeURIComponent(id)}`, { method: 'PATCH', body })
    : apiFetch<ConnectedTask>('/connected', { method: 'POST', body });
}

export function taskPath(session: string, task: string, item?: string) {
  const params = new URLSearchParams({ task });
  if (item) params.set('item', item);
  return `/chats/${encodeURIComponent(session)}?${params}`;
}
