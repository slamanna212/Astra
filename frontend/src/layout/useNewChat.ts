import { useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { createSession } from '../api/sessions';
import { queryKeys } from '../api/queryKeys';

/** Create an empty chat and open it: the header's fallback context action (DESIGN.md §2.3). */
export function useNewChat() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => createSession({}),
    onSuccess: (session) => {
      markEntering(session.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all });
      void navigate(`/chats/${encodeURIComponent(session.id)}`);
    },
    onError: (error: Error) => notifications.show({ color: 'red', title: 'Could not start a chat', message: error.message }),
  });
}

/* The chat just created slides into the session list once; cleared after the animation so a
   virtualizer remount does not replay it. */
let entering: string | null = null;
const listeners = new Set<() => void>();
function markEntering(id: string) {
  entering = id;
  listeners.forEach((listener) => listener());
  window.setTimeout(() => {
    if (entering !== id) return;
    entering = null;
    listeners.forEach((listener) => listener());
  }, 1500);
}

export function useEnteringSession(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => entering,
    () => null,
  );
}
