import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getActiveTurns } from '../../api/chat';
import { queryKeys } from '../../api/queryKeys';

export type RunState = 'running' | 'waiting';

/** Poll cadence for the chat list's live dots. The payload is a few bytes of in-memory state;
    TanStack pauses interval refetches while the tab is hidden and refetches on focus. */
const ACTIVE_POLL_MS = 3_000;
/** Slower cadence a `background` observer keeps while the tab is hidden (the tab title). */
const BACKGROUND_POLL_MS = 10_000;

/**
 * session id → run state, for every turn the backend is running. Idle sessions are absent.
 * `background: true` keeps polling (slowly) while the tab is hidden; same query key, so every
 * observer shares one cache entry and the chat list's chips and the tab title agree.
 */
export function useActiveTurns(options: { background?: boolean } = {}): ReadonlyMap<string, RunState> {
  return useActiveTurnsQuery(options).runStates;
}

/** {@link useActiveTurns} plus whether the first poll has answered (an empty map before then
    means "unknown", not "nothing running"). */
export function useActiveTurnsQuery({ background = false }: { background?: boolean } = {}): {
  runStates: ReadonlyMap<string, RunState>;
  loaded: boolean;
} {
  const { data, isSuccess } = useQuery({
    queryKey: queryKeys.chat.active(),
    queryFn: ({ signal }) => getActiveTurns(signal),
    refetchInterval: background
      ? () => (typeof document !== 'undefined' && document.hidden ? BACKGROUND_POLL_MS : ACTIVE_POLL_MS)
      : ACTIVE_POLL_MS,
    refetchIntervalInBackground: background,
  });
  const runStates = useMemo(
    () => new Map((data?.turns ?? []).map((t) => [t.session_id, t.waiting ? 'waiting' : 'running'] as const)),
    [data],
  );
  return { runStates, loaded: isSuccess };
}

/** Running / needs-you totals (the chat list's filter chips, the tab title). */
export function countRunStates(runStates: ReadonlyMap<string, RunState>): { running: number; waiting: number } {
  let running = 0;
  let waiting = 0;
  for (const state of runStates.values()) {
    if (state === 'running') running += 1;
    else if (state === 'waiting') waiting += 1;
  }
  return { running, waiting };
}
