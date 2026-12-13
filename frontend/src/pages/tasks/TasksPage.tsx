import { Alert, Anchor, Badge, Button, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { apiFetch } from '../../api/client';
import { formatDateTime } from '../../lib/format';
import { profileQueryKey } from '../../lib/profileScope';

const colors = {
  waiting: 'orange', running: 'blue', queued: 'gray', completed: 'teal', failed: 'red', cancelled: 'gray',
};

type Task = {
  turn_id: string;
  session_id: string;
  operation: string;
  status: keyof typeof colors;
  started_at: number;
  duration_ms: number;
};

function TaskGroup({ name, tasks, empty }: { name: string; tasks: Task[]; empty: string }) {
  return (
    <Stack component="section" aria-label={name} gap="xs">
      <Group gap="xs">
        <Title order={3} size="h4">{name}</Title>
        <Badge variant="light" color="gray">{tasks.length}</Badge>
      </Group>
      {!tasks.length && <Text size="sm" c="dimmed">{empty}</Text>}
      {tasks.map((task) => (
        <Paper key={task.turn_id} withBorder p="sm">
          <Group justify="space-between" gap="xs">
            <Stack gap={4} miw={0} flex={1}>
              <Group gap="xs">
                <Badge color={colors[task.status]} variant="light">{task.status}</Badge>
                <Text size="sm" fw={600}>{task.operation}</Text>
              </Group>
              <Text size="xs" c="dimmed">
                Started {formatDateTime(task.started_at)} · {(task.duration_ms / 1000).toFixed(1)} s
              </Text>
              <Text size="xs" ff="monospace" truncate>{task.session_id}</Text>
            </Stack>
            <Anchor component={Link} to={`/chats/${encodeURIComponent(task.session_id)}`} size="sm">
              {task.status === 'waiting' ? 'Respond in chat' : 'Open chat'} →
            </Anchor>
          </Group>
        </Paper>
      ))}
    </Stack>
  );
}

export default function TasksPage() {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: profileQueryKey(['tasks'] as const),
    queryFn: ({ signal }) => apiFetch<{ active: Task[]; history: Task[] }>('/tasks', { signal }),
    refetchInterval: 5000,
  });
  return (
    <Stack p="md" gap="lg" maw={1000} mx="auto" w="100%">
      <Group justify="space-between">
        <div>
          <Title order={2}>Task center</Title>
          <Text size="sm" c="dimmed">Updates every 5 seconds · Last 100 finished turns</Text>
        </div>
        <Button variant="light" loading={isFetching} onClick={() => void refetch()}>Refresh</Button>
      </Group>
      {isPending && <Loader aria-label="Loading tasks" />}
      {isError && <Alert color="red">Could not refresh tasks. Displayed results may be stale.</Alert>}
      {data && (
        <>
          <TaskGroup name="Waiting" tasks={data.active.filter(t => t.status === 'waiting')} empty="Nothing needs your input." />
          <TaskGroup name="Active" tasks={data.active.filter(t => t.status !== 'waiting')} empty="No running or queued tasks." />
          <TaskGroup name="History" tasks={data.history} empty="No finished tasks yet." />
        </>
      )}
    </Stack>
  );
}
