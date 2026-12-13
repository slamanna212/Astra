import { useState } from 'react';
import { TaskIdentity } from '../chats/TurnIdentity';
import { route, type Task } from '../chats/turnIdentity';
import { Checkbox, Textarea, Alert, Anchor, Badge, Button, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { apiFetch } from '../../api/client';
import { formatDateTime } from '../../lib/format';
import { profileQueryKey } from '../../lib/profileScope';

const colors = {
  waiting: 'orange', running: 'blue', queued: 'gray', completed: 'teal', failed: 'red', cancelled: 'gray',
};

function Checkpoint({ task }: { task: Task }) {
  const [params] = useSearchParams();
  const [open, setOpen] = useState(params.get('task') === task.turn_id);
  const [reviewed, setReviewed] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState(() => `Resume checkpoint · ${task.operation} ${task.turn_id}
Session: ${task.session_id} · Event: ${task.seq}
Stopped: ${task.status} · ${task.identity?.issue ?? 'No further reason reported'}
Reported route: ${route(task)}
Goal: [confirm original request]
Verified work: [check transcript and artifacts]
Pending or uncertain actions: [verify before repeating]
Next step: [specify one safe action]
Do not repeat external actions or assume approval. Ask before proceeding if uncertain.`);
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setNotice('Copied. Open chat, paste and send when ready.');
    } catch {
      setNotice('Clipboard unavailable. Select and copy the draft manually.');
    }
  }
  return (
    <Stack gap="xs" mt="xs">
      <Button variant="light" size="xs" color="orange" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide checkpoint' : 'Review checkpoint'}
      </Button>
      {open && <>
        <Text size="sm">Check for partial results and side effects in chat. This draft is not saved or sent.</Text>
        <Textarea label="Resume draft" rows={9} value={draft} onChange={e => {
          setDraft(e.currentTarget.value);
          setReviewed(false);
          setNotice('');
        }} />
        <Checkbox checked={reviewed} label="I reviewed the draft and checked what already ran" onChange={e => setReviewed(e.currentTarget.checked)} />
        <Button disabled={!reviewed || !draft.trim()} onClick={copy}>Copy draft</Button>
        {notice && <Text role="status" size="sm">{notice}</Text>}
      </>}
    </Stack>
  );
}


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
              <TaskIdentity task={task} />
              <Text size="xs" ff="monospace" truncate>{task.session_id}</Text>
            </Stack>
            <Anchor component={Link} to={`/chats/${encodeURIComponent(task.session_id)}`} size="sm">
              {task.status === 'waiting' ? 'Respond in chat' : 'Open chat'} →
            </Anchor>
          </Group>
          {(task.status === 'failed' || task.status === 'cancelled') && <Checkpoint task={task} />}
        </Paper>
      ))}
    </Stack>
  );
}

export default function TasksPage() {
  const [params] = useSearchParams();
  const selected = params.get('task');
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
          {selected && ![...data.active, ...data.history].some(t => t.turn_id === selected) && (
            <Alert color="orange">This task is outside recent history or unavailable.</Alert>
          )}
          <TaskGroup name="Waiting" tasks={data.active.filter(t => t.status === 'waiting')} empty="Nothing needs your input." />
          <TaskGroup name="Active" tasks={data.active.filter(t => t.status !== 'waiting')} empty="No running or queued tasks." />
          <TaskGroup name="History" tasks={selected ? [...data.history].sort((a, b) => Number(b.turn_id === selected) - Number(a.turn_id === selected)) : data.history} empty="No finished tasks yet." />
        </>
      )}
    </Stack>
  );
}
