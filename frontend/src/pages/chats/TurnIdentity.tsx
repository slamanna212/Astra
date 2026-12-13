import { Anchor, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { apiFetch } from '../../api/client';
import { profileQueryKey } from '../../lib/profileScope';
import { route, type Task } from './turnIdentity';

export function TurnIdentity({ sessionId, running }: { sessionId: string; running: boolean }) {
  // SSE running transitions refresh the bounded summary without a second stream or timer.
  const { data, isFetching, isError } = useQuery({
    queryKey: profileQueryKey(['turn-identity', sessionId, running] as const),
    queryFn: ({ signal }) => apiFetch<{ active: Task[]; history: Task[] }>('/tasks', { signal }),
    select: rows => (running ? rows.active : rows.history)?.find(t => t.session_id === sessionId && t.operation !== 'compact'),
    staleTime: 0,
    retry: false,
  });
  const task = isFetching || isError ? undefined : data;
  return (
    <Text size="xs" c="dimmed" aria-live="polite">
      {running ? 'Agent' : 'Last turn'}: {task ? <TaskIdentity task={task} /> : 'not reported'}
      {task && (task.status === 'failed' || task.status === 'cancelled') && <>
        {' · '}{task.status} · <Anchor size="xs" component={Link} to={`/tasks?task=${encodeURIComponent(task.turn_id)}`}>Review checkpoint</Anchor>
      </>}
    </Text>
  );
}

export function TaskIdentity({ task }: { task: Task }) {
  const id = task.identity;
  const changed = (id?.requested_model && id.model && id.requested_model !== id.model) ||
    (id?.requested_provider && id.provider && id.requested_provider !== id.provider);
  const limits = Object.entries(id?.quota ?? {}).map(([key, [left, total]]) =>
    `${left} of ${total} ${key.replace('_', '/')} remaining`);
  return (
    <Text component="span" size="xs" style={{ overflowWrap: 'anywhere' }}>
      {changed && `Model changed: ${id?.requested_provider ?? '?'} / ${id?.requested_model ?? '?'} → `}
      {route(task)} · Quota: {limits.join(', ') || 'not reported'}
      {id?.issue && ` · ${id.issue} reported`}
    </Text>
  );
}
