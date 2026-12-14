import { useState } from 'react';
import { Button, Group, Skeleton, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../api/client';
import { Notice, Section, StepProgress } from '../../components/ui';
import { currentProfile, profileQueryKey } from '../../lib/profileScope';

const key = profileQueryKey(['incidents']);
type Incident = {
  updated: number;
  status: string;
  incident: {
    query: string;
    count: number;
    alerts: Record<string, number>;
    checks: string[];
    diagnosis: string;
    revision: string;
    proof: { at: number; success: boolean } | null;
  };
};

export function IncidentInbox() {
  const inbox = useQuery({
    queryKey: key,
    enabled: currentProfile === 'default',
    queryFn: ({ signal }) => apiFetch<Incident | null>('/incidents', { signal }),
    refetchInterval: 60_000,
  });
  if (currentProfile !== 'default') return null;
  if (inbox.isPending) return <Skeleton height={32} />;
  if (inbox.isError) return <Notice status="failed" action={<Button size="xs" onClick={() => void inbox.refetch()}>Retry</Button>}>Could not load incidents.</Notice>;
  if (!inbox.data?.incident) return null;
  return <Report key={inbox.data.updated} task={inbox.data} />;
}

function Report({ task }: { task: Incident }) {
  const client = useQueryClient();
  const data = task.incident;
  const [diagnosis, setDiagnosis] = useState(data.diagnosis);
  const [revision, setRevision] = useState(data.revision);
  const save = useMutation({
    mutationFn: (verify: boolean) => apiFetch<Incident>('/incidents', {
      method: 'POST', body: { updated: task.updated, diagnosis, revision, verify },
    }),
    onSuccess: (result) => {
      client.setQueryData(key, result);
      void client.invalidateQueries({ queryKey: profileQueryKey(['connected']) });
    },
  });
  const resolved = task.status === 'done' && data.proof?.success;
  const latest = Math.max(...Object.values(data.alerts));
  return (
    <Section label="DeGoog search" note={resolved ? 'Resolved' : 'Open incident'}>
      <Stack gap="xs" style={{ overflowWrap: 'anywhere' }}>
        <Text size="sm">{data.count} {data.count === 1 ? 'alert' : 'alerts'} · Last reported {new Date(latest * 1000).toLocaleString()}</Text>
        <Text size="sm">{data.checks.join(' · ')}</Text>
        <Text size="sm" c="dimmed">Control query: {data.query}</Text>
        {data.proof && <Text size="sm">{resolved ? 'Verified' : 'Verification failed'} · {new Date(data.proof.at * 1000).toLocaleString()}</Text>}
        {resolved ? <Text size="sm">{diagnosis} · Fix: {revision}</Text> : <>
          <Textarea label="Diagnosis" maxLength={500} value={diagnosis} disabled={save.isPending} onChange={e => setDiagnosis(e.currentTarget.value)} />
          <TextInput label="Fix revision" maxLength={128} value={revision} disabled={save.isPending} onChange={e => setRevision(e.currentTarget.value)} />
          <Group gap="xs">
            <Button size="xs" variant="light" disabled={!diagnosis.trim() || save.isPending} onClick={() => save.mutate(false)}>Save notes</Button>
            <Button size="xs" disabled={!diagnosis.trim() || !revision.trim() || save.isPending} onClick={() => save.mutate(true)}>Verify and resolve</Button>
          </Group>
          {save.isPending && save.variables && <StepProgress counts={{ running: 1, done: 0, failed: 0, total: 1 }} title="Checking search results" />}
          {save.isError && <Notice status="failed">Could not save. Refresh to check for newer alerts.</Notice>}
        </>}
      </Stack>
    </Section>
  );
}

export default IncidentInbox;
