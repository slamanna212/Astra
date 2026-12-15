import { useState } from 'react';
import { Button, Group, Skeleton, Stack, Text } from '@mantine/core';
import { IconExternalLink, IconRefresh } from '@tabler/icons-react';
import { apiFetch } from '../../../api/client';
import type { ConnectedTask } from '../../../api/connected';
import { KeyValue, Notice, Section, ShortId, StatusBadge, Surface, type KeyValueItem } from '../../../components/ui';

type Snapshot = {
  url: string;
  state: string;
  head: string;
  ci: string;
  stale: boolean | null;
  baseChanged: boolean;
};
type Row = Record<string, string>;

const CI: Record<string, { status: string; label: string }> = {
  success: { status: 'completed', label: 'CI passed' },
  failure: { status: 'failed', label: 'CI failed' },
  error: { status: 'failed', label: 'CI failed' },
  pending: { status: 'running', label: 'CI running' },
};

function reported(value: string | undefined) {
  return value?.trim() ? <span style={{ whiteSpace: 'pre-wrap' }}>{value}</span> : <Text span size="sm" c="dimmed">Not reported</Text>;
}

/** Per-item evidence the agent recorded, plus an on-request read of the PR and its head CI. */
export function DevelopmentEvidence({ task, itemId }: { task: ConnectedTask; itemId?: string | null }) {
  const row = task.items.find(r => r.ItemId === itemId);
  if (!row) return null;
  const linked = Boolean(row.PR && task.repo);
  return (
    <Evidence key={JSON.stringify([task.id, task.updated, row.ItemId, row.PR, row.SHA])} task={task} row={row} linked={linked} />
  );
}

function Evidence({ task, row, linked }: { task: ConnectedTask; row: Row; linked: boolean }) {
  const [snapshot, setSnapshot] = useState<Snapshot | 'loading' | 'error' | null>(null);
  async function refresh() {
    setSnapshot('loading');
    try {
      setSnapshot(await apiFetch<Snapshot>(`/development/${encodeURIComponent(task.id)}/refresh`, { query: { item: row.ItemId } }));
    } catch {
      setSnapshot('error');
    }
  }
  const live = snapshot && typeof snapshot === 'object' ? snapshot : null;
  const stale = live && row.SHA && (live.stale || row.SHA !== live.head);
  const blocker = row.Blockers || (row.Status === 'blocked' ? row.Detail || 'Blocked' : '');
  const items: KeyValueItem[] = [
    ...(row.Detail ? [{ label: 'Detail', value: reported(row.Detail), wide: true }] : []),
    { label: 'Changes', value: reported(row.Diff), wide: true },
    { label: 'Tests', value: reported(row.Tests) },
    { label: 'Blockers', value: reported(blocker) },
    { label: 'Recorded commit', value: row.SHA ? <ShortId id={row.SHA} label="commit sha" /> : reported('') },
    {
      label: 'Pull request',
      value: linked
        ? <Text span size="sm" ff="monospace">{task.repo}#{row.PR}</Text>
        : <Text span size="sm" c="dimmed">{task.delivery === 'local' ? 'Local delivery' : 'No linked PR'}</Text>,
    },
    { label: 'Outside the repository', value: reported(row.External), wide: true },
  ];
  return (
    <Section label="Evidence" right={linked && (
      <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconRefresh size={13} />}
        loading={snapshot === 'loading'} onClick={refresh}>
        Refresh PR and CI
      </Button>
    )}>
      <Stack gap="sm" aria-live="polite">
        {snapshot === 'error' && <Notice status="failed">Couldn't read the PR. Check the repository access and try again.</Notice>}
        {stale && live && (
          <Notice status="waiting">
            Stale evidence: the PR head is now <Text span ff="monospace" size="sm">{live.head.slice(0, 8)}</Text>. Re-run the tests before relying on it.
          </Notice>
        )}
        {live?.baseChanged && <Notice status="waiting">The PR targets a different branch than the plan.</Notice>}
        <Surface>
          <Stack gap="md">
            <KeyValue items={items} />
            {snapshot === 'loading' && <Skeleton height={22} width={240} />}
            {live && (
              <Group gap={8} wrap="wrap">
                <StatusBadge status={CI[live.ci]?.status ?? 'queued'}>{CI[live.ci]?.label ?? `CI ${live.ci || 'unknown'}`}</StatusBadge>
                <StatusBadge status={live.state === 'merged' ? 'completed' : live.state === 'closed' ? 'cancelled' : 'queued'}>
                  PR {live.state}
                </StatusBadge>
                {!stale && row.SHA && <StatusBadge status="completed">Matches PR head</StatusBadge>}
                {!row.SHA && <StatusBadge status="queued">No commit to compare</StatusBadge>}
                <Button component="a" href={live.url} target="_blank" rel="noopener noreferrer" size="compact-xs" variant="subtle"
                  color="gray" rightSection={<IconExternalLink size={12} />} ml="auto">
                  Open PR
                </Button>
              </Group>
            )}
          </Stack>
        </Surface>
      </Stack>
    </Section>
  );
}
