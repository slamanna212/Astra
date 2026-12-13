import { Alert, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, isApiError } from '../../api/client';
import { currentProfile } from '../../lib/profileScope';

type Evidence = boolean | null;
type Snapshot = {
  warning: string | null;
  servers: {
    name: string; status: string; configured: boolean; reachable: Evidence;
    registered: Evidence; count: number; available: Evidence; last_success: string | null;
  }[];
  tools: string[] | null;
  context: {
    profile: string; workspace: string; memory: string[]; skills: string[] | null;
    model: string | null; compression: Evidence;
    sessions: {
      id: string | null; model: string | null; tools: string[];
      compressions: number | null; threshold: number | null;
    }[];
  };
};

const key = ['capabilities', currentProfile] as const;
const label = (value: Evidence) => value == null ? 'Unknown' : value ? 'Yes' : 'No';

function Inventory({ title, names }: { title: string; names: string[] | null }) {
  return (
    <details>
      <summary>{title} · {names?.length ?? 'Unknown'}</summary>
      <Text size="sm" mt="xs">{names?.join(', ') || 'None recorded'}</Text>
    </details>
  );
}

export default function CapabilitiesPage() {
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: key,
    enabled: currentProfile === 'default',
    queryFn: ({ signal }) => apiFetch<Snapshot>('/capabilities', { signal }),
    refetchOnWindowFocus: false,
  });
  const refresh = useMutation({
    mutationFn: () => apiFetch<Snapshot>('/capabilities/refresh', { method: 'POST' }),
    onSuccess: (data) => cache.setQueryData(key, data),
  });
  if (currentProfile !== 'default') return <Alert m="md">Available in the default profile only.</Alert>;
  const data = query.data;
  const context = data?.context;
  return (
    <Stack p="md" style={{ overflowWrap: 'anywhere' }}>
      <Group justify="space-between">
        <Title order={1}>Capabilities</Title>
        <Button loading={refresh.isPending} disabled={query.isFetching} onClick={() => refresh.mutate()}>
          Refresh MCP
        </Button>
      </Group>
      {query.isLoading && <Text>Reading worker state…</Text>}
      {query.isError && <Alert color="red">Could not read capabilities.</Alert>}
      {refresh.isError && <Alert color="orange">{isApiError(refresh.error, 409)
        ? 'Worker busy. Retry after active turns finish.' : 'Refresh failed. Showing the previous snapshot.'}</Alert>}
      {data?.warning && <Alert color="orange">{data.warning}</Alert>}
      {data && context && <>
        <Paper withBorder p="md">
          <Title order={2}>MCP registry</Title>
          <Text size="sm" c="dimmed" my="sm">
            Available means discoverable through tool search for new chats. Last success records a connected
            session observed at startup or refresh, not a tool call. Refresh reconciles added and removed servers.
          </Text>
          {data.servers.length === 0 ? <Text>No MCP servers configured.</Text> : (
            <Table.ScrollContainer minWidth={750}>
              <Table>
                <Table.Thead><Table.Tr>{['Server', 'Configured', 'Reachable', 'Registered', 'Available', 'Last success'].map(
                  (heading) => <Table.Th key={heading}>{heading}</Table.Th>,
                )}</Table.Tr></Table.Thead>
                <Table.Tbody>{data.servers.map((row, index) => (
                  <Table.Tr key={`${row.name}-${index}`}>
                    <Table.Td><strong>{row.name}</strong><Text size="xs" c="dimmed">{row.status}</Text></Table.Td>
                    <Table.Td>{label(row.configured)}</Table.Td>
                    <Table.Td>{label(row.reachable)}</Table.Td>
                    <Table.Td>{label(row.registered)}{row.registered && ` (${row.count})`}</Table.Td>
                    <Table.Td>{label(row.available)}</Table.Td>
                    <Table.Td>{row.last_success ? new Date(row.last_success).toLocaleString() : 'Not observed'}</Table.Td>
                  </Table.Tr>
                ))}</Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Paper>
        <Paper withBorder p="md">
          <Stack gap="xs">
            <Title order={2}>Context inspector</Title>
            <Text>Profile: {context.profile} · Workspace: {context.workspace}</Text>
            <Text>Configured model: <strong>{context.model ?? 'Unknown'}</strong></Text>
            <Text>Compression enabled in config: {label(context.compression)}</Text>
            <Text>Memory sources: {context.memory.join(', ') || 'None observed'}</Text>
            <Text size="sm" c="dimmed">Configuration and file presence do not prove prompt inclusion.</Text>
            <Inventory title="Worker tools" names={data.tools} />
            <Inventory title="Enabled skills" names={context.skills} />
            <Title order={3} mt="sm">Cached chats</Title>
            {!context.sessions.length && <Text>No cached agents in this worker.</Text>}
            {context.sessions.map((s, i) => (
              <Paper withBorder p="sm" key={s.id ?? i}>
                <Text fw={600}>{s.id ?? 'Chat'} · {s.model ?? 'Unknown model'}</Text>
                <Text size="sm">Compressions: {s.compressions ?? 'Unknown'} · Token threshold: {s.threshold ?? 'Unknown'}</Text>
                <Inventory title="Agent tools" names={s.tools} />
              </Paper>
            ))}
          </Stack>
        </Paper>
      </>}
    </Stack>
  );
}
