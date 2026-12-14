import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { getActiveTurns } from '../api/chat';
import { profileQueryKey } from '../lib/profileScope';
import { useUiPreferences } from '../lib/uiPreferences';

const POLL_MS = 5_000;

function canNotify() {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

/**
 * Settings → Notifications. While Astra isn't in view, tell the user when a chat starts waiting
 * on them (and, at "all", when a turn finishes). Polls only while turned on and permitted; the
 * notification carries no chat content, just where to go.
 */
export function useTurnNotifications() {
  const { notify } = useUiPreferences();
  const navigate = useNavigate();
  const enabled = notify !== 'off' && canNotify();
  const previous = useRef<Map<string, boolean> | null>(null);
  const { data } = useQuery({
    queryKey: profileQueryKey(['notify', 'active'] as const),
    queryFn: ({ signal }) => getActiveTurns(signal),
    enabled,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
  });

  useEffect(() => {
    if (!enabled || !data) return;
    const now = new Map(data.turns.map((t) => [t.session_id, t.waiting] as const));
    const before = previous.current;
    previous.current = now;
    if (!before || !document.hidden) return;
    const show = (title: string, body: string, sessionId: string) => {
      const note = new Notification(title, { body, tag: `astra-${sessionId}` });
      note.onclick = () => {
        window.focus();
        navigate(`/chats/${encodeURIComponent(sessionId)}`);
        note.close();
      };
    };
    for (const [id, waiting] of now) {
      if (waiting && !before.get(id)) show('A chat needs you', 'Open Astra to answer or approve.', id);
    }
    if (notify === 'all') {
      for (const id of before.keys()) if (!now.has(id)) show('A turn finished', 'Open Astra to see the result.', id);
    }
  }, [data, enabled, notify, navigate]);
}
