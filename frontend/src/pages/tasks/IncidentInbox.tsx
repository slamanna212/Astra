import { useState } from 'react';
import { Button, Group, Skeleton, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../api/client';
import { KeyValue, Notice, Section, StatusBadge, StatusIcon, StepProgress, Surface } from '../../components/ui';
import { formatRelativeTime } from '../../lib/format';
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

const mono = (text: string) => <Text span size="sm" ff="monospace">{text}</Text>;
const stamp = (at: number) => new Date(at * 1000).toLocaleString();

/** The open DeGoog incident, if any. Default profile only: the monitor belongs to it. */
export function IncidentInbox() {
  const inbox = useQuery({
    queryKey: key,
    enabled: currentProfile === 'default',
    queryFn: ({ signal }) => apiFetch<Incident | null>('/incidents', { signal }),
    refetchInterval: 60_000,
  });
  if (currentProfile !== 'default') return null;
  if (inbox.isPending) return <Skeleton height={52} />;
  if (inbox.isError) {
    return (
      <Notice status="failed" action={<Button size="xs" variant="subtle" color="red" onClick={() => void inbox.refetch()}>Retry</Button>}>
        Couldn't load incidents.
      </Notice>
    );
  }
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
    onSuccess: result => {
      client.setQueryData(key, result);
      void client.invalidateQueries({ queryKey: profileQueryKey(['connected']) });
    },
  });
  const resolved = task.status === 'done' && Boolean(data.proof?.success);
  const latest = Math.max(...Object.values(data.alerts));
  const facts = [
    { label: 'Alerts', value: <Text span size="sm">{data.count} · latest {formatRelativeTime(latest)}</Text> },
    { label: 'Control query', value: mono(data.query) },
    { label: 'Failing checks', value: mono(data.checks.join(' · ') || '—'), wide: true },
  ];
  return (
    <Section label="Incident" count={1} right={<StatusBadge status={resolved ? 'completed' : 'failed'}>{resolved ? 'Resolved' : 'Open'}</StatusBadge>}>
      {data.proof && !data.proof.success && (
        <Notice status="failed">Verification failed {stamp(data.proof.at)}. The control query still doesn't return results, so the incident stays open.</Notice>
      )}
      <Surface>
        <Stack gap="md" style={{ overflowWrap: 'anywhere' }}>
          <Group gap={10} wrap="wrap">
            <StatusIcon status={resolved ? 'completed' : 'failed'} />
            <Text size="sm" fw={600} c="var(--astra-text)">DeGoog search</Text>
            <Text span size="xs" c="dimmed">Repeat alerts are grouped here until search works again</Text>
          </Group>
          <KeyValue items={resolved ? [
            ...facts,
            { label: 'Diagnosis', value: diagnosis, wide: true },
            { label: 'Fix revision', value: mono(revision) },
            { label: 'Verified', value: <Text span size="sm" ff="monospace">{stamp(data.proof!.at)}</Text> },
          ] : facts} />
          {!resolved && (
            <>
              <Textarea label="Diagnosis" autosize minRows={2} maxLength={500} value={diagnosis} disabled={save.isPending}
                onChange={e => setDiagnosis(e.currentTarget.value)} />
              <TextInput label="Fix revision" description="Commit or image the fix shipped in" maxLength={128} value={revision}
                disabled={save.isPending} onChange={e => setRevision(e.currentTarget.value)} styles={{ input: { fontFamily: 'var(--astra-font-mono)' } }} />
              {save.isPending && save.variables && <StepProgress counts={{ running: 1, done: 0, failed: 0, total: 1 }} title="Running the control query" />}
              {save.isError && <Notice status="failed">Couldn't save. Refresh to check for newer alerts.</Notice>}
              <Group justify="flex-end" gap="xs">
                <Button size="xs" variant="subtle" disabled={!diagnosis.trim() || save.isPending} onClick={() => save.mutate(false)}>Save notes</Button>
                <Button size="xs" variant="light" disabled={!diagnosis.trim() || !revision.trim() || save.isPending} onClick={() => save.mutate(true)}>
                  Verify and resolve
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Surface>
    </Section>
  );
}

export default IncidentInbox;
