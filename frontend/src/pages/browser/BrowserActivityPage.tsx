import { Alert, Badge, Button, Card, Group, Loader, ScrollArea, Stack, Table, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { API_BASE, apiFetch } from '../../api/client';

type Activity = {
  id: string;
  session_id: string;
  turn_id: string;
  state: string;
  active: boolean;
  steps: number;
  started: number;
  events: { step: number; state: string; ms: number }[];
};

function Viewer({ id, mode }: { id: string; mode: 'preview' | 'table' }) {
  const view = useQuery({
    queryKey: [API_BASE, 'browser-activity', id, mode],
    queryFn: ({ signal }) => apiFetch<{ boxes?: [number,number,number,number,number][]; rows?: string[][] }>(`/browser-activity/${id}/${mode}`, { signal }),
    refetchInterval: mode === 'preview' ? 2000 : false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  });
  if (view.isError) return <Alert color="yellow">Page protected or unavailable. Only managed Chromium supports viewing.</Alert>;
  if (!view.data) return <Loader size="sm" />;
  if (mode === 'table') return view.data.rows?.length ? (
    <ScrollArea mah={360}><Table striped><Table.Tbody>
      {view.data.rows.map((row, i) => <Table.Tr key={i}>{row.map((cell, j) => <Table.Td key={j}>{cell}</Table.Td>)}</Table.Tr>)}
    </Table.Tbody></Table></ScrollArea>
  ) : <Text>No eligible table rows found.</Text>;
  return <Stack gap="xs">
    <Text size="sm">Live layout · text and images hidden for privacy</Text>
    <svg viewBox="0 0 800 450" role="img" aria-label="Live page layout" style={{ width: '100%', maxHeight: 380, background: 'var(--mantine-color-default-hover)' }}>
      {view.data.boxes?.map(([x,y,w,h,kind], i) => <rect key={i} x={800*x} y={450*y} width={800*w} height={450*h} rx={3} fill={kind === 1 ? 'var(--mantine-primary-color-filled)' : 'currentColor'} opacity={kind === 0 ? .16 : .45} />)}
    </svg>
  </Stack>;
}

function BrowserCard({ item }: { item: Activity }) {
  const [mode, setMode] = useState<'preview' | 'table' | null>(null);
  const protectedPage = ['login required', 'handoff'].includes(item.state);
  return <Card withBorder><Stack gap="sm">
    <Group justify="space-between">
      <Group gap="xs"><Badge color={item.active ? 'teal' : 'gray'}>{item.active ? 'Active' : 'Ended'}</Badge>
        <Text fw={600}>{item.state}</Text><Text c="dimmed" size="sm">Task {item.turn_id.slice(0,8)} · Step {item.steps} · {new Date(item.started * 1000).toLocaleTimeString()}</Text>
      </Group>
      <Button variant="subtle" component={Link} to={`/chats/${encodeURIComponent(item.session_id)}`}>Open chat</Button>
    </Group>
    {protectedPage && <Alert color="yellow">Use the secure sign-in prompt or approve on your device. Never paste credentials into chat.</Alert>}
    {['timeout', 'disconnected'].includes(item.state) && <Alert color="orange">Check whether the last action succeeded before restarting in chat. Nothing was replayed.</Alert>}
    <Group gap="xs">{item.events.map(e => <Text size="xs" c="dimmed" key={e.step}>#{e.step} {e.state} · {e.ms} ms</Text>)}</Group>
    {item.active && !protectedPage && <>
      <Group gap="xs">
        <Button size="xs" variant="light" onClick={() => setMode(mode === 'preview' ? null : 'preview')}>{mode === 'preview' ? 'Hide preview' : 'Live preview'}</Button>
        <Button size="xs" variant="default" onClick={() => setMode(mode === 'table' ? null : 'table')}>{mode === 'table' ? 'Hide table' : 'Extract table'}</Button>
      </Group>
      {mode && <Viewer key={mode} id={item.id} mode={mode} />}
    </>}
  </Stack></Card>;
}

export default function BrowserActivityPage() {
  const activity = useQuery({
    queryKey: [API_BASE, 'browser-activity'],
    queryFn: ({ signal }) => apiFetch<Activity[]>('/browser-activity', { signal }),
    refetchInterval: 3000,
  });
  return <ScrollArea h="100%"><Stack p="md">
    <Title order={2}>Browser activity</Title>
    <Text c="dimmed">Current and recent browser tasks in this profile. Preview starts only when requested.</Text>
    {activity.isPending && <Loader />}
    {activity.isError && <Alert color="red">Browser activity unavailable.</Alert>}
    {activity.data?.length === 0 && <Text>No browser steps yet.</Text>}
    {activity.data?.map(item => <BrowserCard key={item.id} item={item} />)}
  </Stack></ScrollArea>;
}
