import { Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconCalendar } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { apiFetch, buildUrl } from '../../api/client';
import { EmptyState, ListGroup, ListRow, Notice, Section, SplitPage, StatusIcon, Surface } from '../../components/ui';
import { profileQueryKey } from '../../lib/profileScope';

type Row = {
  id: string; title: string; detail: string; kind: string; target: string; at: number; children?: Row[];
};
const sections = [
  ['needs', 'Needs you', 'waiting'],
  ['recent', 'Since you last checked', 'completed'],
  ['day', 'Your day', 'queued'],
  ['status', 'Status', 'failed'],
] as const;
type Snapshot = Record<typeof sections[number][0], Row[]> & {
  seen_at: number; as_of: number; errors: { source: string; message: string }[];
};
const key = profileQueryKey(['today']);

function findRow(rows: Row[], id: string): Row | undefined {
  for (const row of rows) {
    if (row.id === id) return row;
    const child = row.children && findRow(row.children, id);
    if (child) return child;
  }
}

function rowStatus(row: Row, fallback: string) {
  switch (row.detail.toLowerCase()) {
    case 'failed': case 'error': case 'delivery_failed': case 'delivery failed': return 'failed';
    case 'cancelled': case 'interrupted': return 'cancelled';
    case 'blocked': case 'review': case 'overdue': return 'waiting';
    default: return fallback;
  }
}

function Rows({ rows, status }: { rows: Row[]; status: string }) {
  const { item } = useParams();
  return <ListGroup>{rows.map(row => (
    <ListRow key={row.id} title={row.title} meta={row.detail} selected={row.id === item}
      icon={<StatusIcon status={rowStatus(row, status)} />} to={`/today/${encodeURIComponent(row.id)}`}
      expanded={row.children?.length ? <Rows rows={row.children} status={status} /> : null} />
  ))}</ListGroup>;
}

function Summary({ rows, status }: { rows: Row[]; status: string }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <Rows rows={expanded ? rows : rows.slice(0, 5)} status={status} />
    {!expanded && rows.length > 5 && <Button variant="subtle" mih={44} onClick={() => setExpanded(true)}>Show all ({rows.length})</Button>}
  </>;
}

function Detail({ row }: { row: Row }) {
  const owner = row.target.split(/[/?#]/)[1];
  const label = owner === 'tasks' ? 'task' : owner === 'chats' ? 'chat' : row.kind.replaceAll('_', ' ');
  return <Stack gap="md" p={{ base: 'md', sm: 'lg' }} style={{ overflowWrap: 'anywhere' }}>
    <Title order={3}>{row.title}</Title>
    <Text size="xs" ff="monospace" c="dimmed">{new Date(row.at * 1000).toLocaleString()}</Text>
    <Surface>{row.detail}</Surface>
    <Button component={Link} to={row.target} variant="light" w="fit-content" mih={44}>Open {label}</Button>
  </Stack>;
}

export default function TodayPage() {
  const { item } = useParams();
  const { data, isError, refetch } = useQuery({ queryKey: key,
    queryFn: ({ signal }) => apiFetch<Snapshot>('/today', { signal }),
  });
  const client = useQueryClient();
  const seen = useMutation({
    mutationFn: (seen_at: number) => apiFetch('/today/seen', { method: 'PUT', body: { seen_at } }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const stream = new EventSource(buildUrl('/today/stream'));
    stream.addEventListener('error', () => setOffline(true));
    stream.addEventListener('message', event => {
      try {
        const next: Snapshot = JSON.parse(event.data);
        if (!sections.every(([name]) => Array.isArray(next[name])) || !Array.isArray(next.errors)) throw new Error();
        setOffline(false);
        client.setQueryData<Snapshot>(key, old => old && old.as_of > next.as_of ? old : next);
      } catch {
        setOffline(true);
      }
    });
    return () => stream.close();
  }, [client]);
  const row = data && item ? findRow(sections.flatMap(([name]) => data[name]), item) : undefined;
  const displayed = new Set<string>();
  const list = data && <>
    {offline && <Notice status="failed">Live updates interrupted. Reconnecting…</Notice>}
    {data.errors.map(error => <Notice key={error.source} status="failed">{error.source}: {error.message}</Notice>)}
    {sections.map(([name, label, status]) => {
      const rows = data[name].filter(row => !displayed.has(row.id) && displayed.add(row.id));
      return <Section key={name} label={label} count={rows.length}>
      {rows.length ? <Summary rows={rows} status={status} /> :
        <Text size="sm" c="dimmed">{data.errors.length ? 'Partial results only.' : name === 'needs' ? 'Nothing needs you.' : 'No updates.'}</Text>}
      {name === 'recent' && rows.length > 0 && <>
        {seen.isError && <Notice status="failed">Could not mark updates as seen. Try again.</Notice>}
        <Button variant="subtle" mih={44} loading={seen.isPending} onClick={() => seen.mutate(data.as_of)}>Mark as seen</Button>
      </>}
    </Section>;
    })}</>;
  return <SplitPage title="Today" listLabel="Today briefing" hasSelection={Boolean(item && data)}
    list={isError ? <Notice status="failed" action={<Button variant="subtle" onClick={() => void refetch()}>Retry</Button>}>
      Could not load Today.
    </Notice> : list ?? <Skeleton height={96} />}>
    {row ? <Detail row={row} /> : <EmptyState icon={<IconCalendar size={18} />} title={item ? 'Item unavailable' : 'No item selected'}>
      Choose an item from Today to see its details.
    </EmptyState>}
  </SplitPage>;
}
