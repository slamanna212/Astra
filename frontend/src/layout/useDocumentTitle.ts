import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { countRunStates, useActiveTurns } from '../pages/chats/useActiveTurns';

export const APP_TITLE = 'Astra';

export interface TitleInput {
  /** Current page or open chat name; omitted → just the app name. */
  page?: string | null;
  running: number;
  /** Turns blocked on the user (clarify / approval): the chat list's "Needs you". */
  waiting: number;
  /** Tab is in the background: mark it when something needs the user. */
  hidden?: boolean;
}

/**
 * The browser tab title: `(2 need you · 1 running) Cluster review — Astra`. Needs-you leads
 * because it's the urgent one; zero counts are dropped, and with nothing live it's the plain
 * `Page — Astra`. A hidden tab with something waiting gets a leading `● ` (static, no flashing).
 */
export function formatDocumentTitle({ page, running, waiting, hidden = false }: TitleInput): string {
  const name = page?.trim();
  const base = name ? `${name} — ${APP_TITLE}` : APP_TITLE;
  const parts: string[] = [];
  if (waiting > 0) parts.push(`${waiting} ${waiting === 1 ? 'needs' : 'need'} you`);
  if (running > 0) parts.push(`${running} running`);
  if (!parts.length) return base;
  return `${hidden && waiting > 0 ? '● ' : ''}(${parts.join(' · ')}) ${base}`;
}

function subscribeVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

/**
 * Mounted once in AppLayout. Counts come from the chat list's active-turns query (same key,
 * so no extra request on /chats); this observer keeps polling slowly while the tab is hidden,
 * which is when the title matters.
 */
export function useDocumentTitle(page: string | null | undefined) {
  const runStates = useActiveTurns({ background: true });
  const { running, waiting } = useMemo(() => countRunStates(runStates), [runStates]);
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden, () => false);
  const title = formatDocumentTitle({ page, running, waiting, hidden });
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => () => {
    document.title = APP_TITLE;
  }, []);
}
