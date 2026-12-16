import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useActiveTurnsQuery } from '../pages/chats/useActiveTurns';
import { useUiPreferences } from '../lib/uiPreferences';

function canNotify() {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

/**
 * Settings → Notifications. While Astra isn't in view, tell the user when a chat starts waiting
 * on them (and, at "all", when a turn finishes). Reads the app-wide active-turns poll (shared
 * with the tab title, which keeps it running slowly while the tab is hidden), so notifications
 * add no request of their own. The notification carries no chat content, just where to go.
 */
export function useTurnNotifications() {
  const { notify } = useUiPreferences();
  const navigate = useNavigate();
  const enabled = notify !== 'off' && canNotify();
  const previous = useRef<ReadonlyMap<string, boolean> | null>(null);
  const { runStates, loaded } = useActiveTurnsQuery({ background: true });

  useEffect(() => {
    if (!enabled || !loaded) {
      previous.current = null;
      return;
    }
    const now = new Map([...runStates].map(([id, state]) => [id, state === 'waiting'] as const));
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
  }, [runStates, loaded, enabled, notify, navigate]);
}
