import { Anchor, Button, Skeleton, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { apiFetch } from '../../../api/client';
import type { ConnectedTask } from '../../../api/connected';

type Snapshot = {
  url: string;
  state: string;
  head: string;
  ci: string;
  stale: boolean | null;
  baseChanged: boolean;
};

function PullRequest({ task, row }: { task: ConnectedTask; row: Record<string, string> }) {
  const [snapshot, setSnapshot] = useState<Snapshot | 'loading' | 'error' | null>(null);
  async function refresh() {
    setSnapshot('loading');
    try {
      setSnapshot(await apiFetch<Snapshot>(`/development/${encodeURIComponent(task.id)}/refresh`, {
        query: { item: row.ItemId },
      }));
    } catch {
      setSnapshot('error');
    }
  }
  return (
    <Stack gap={4} aria-live="polite">
      <Text size="xs" ff="monospace" c="dimmed">PR {row.PR}</Text>
      <Button size="compact-xs" variant="subtle" disabled={snapshot === 'loading'} onClick={refresh}>
        Refresh PR and CI
      </Button>
      {snapshot === 'loading' && <Skeleton height={18} />}
      {snapshot === 'error' && <Text size="xs">Refresh failed. Check the PR and repository access.</Text>}
      {snapshot && typeof snapshot === 'object' && (
        <>
          <Anchor size="xs" href={snapshot.url} target="_blank" rel="noopener noreferrer">
            PR {snapshot.state} · Head CI: {snapshot.ci}
          </Anchor>
          <Text size="xs" ff="monospace" c="dimmed">Head {snapshot.head}</Text>
          {snapshot.baseChanged && <Text size="xs">Target branch differs from the plan.</Text>}
          <Text size="xs" fw={600}>
            {snapshot.stale == null || !row.SHA ? 'No recorded SHA to compare.'
              : snapshot.stale || row.SHA !== snapshot.head ? 'Stale evidence: PR head changed.'
              : 'Recorded SHA matches PR head.'}
          </Text>
        </>
      )}
    </Stack>
  );
}

export function DevelopmentEvidence({ task, itemId }: { task: ConnectedTask; itemId?: string | null }) {
  if (!['development', 'plan'].includes(task.kind)) return null;
  const items = task.items.filter(row => !itemId || row.ItemId === itemId);
  return (
    <Stack gap="xs" style={{ overflowWrap: 'anywhere' }}>
      <Text size="sm" fw={600}>Reported development evidence</Text>
      {!items.length && <Text c="dimmed" size="xs">No item evidence recorded.</Text>}
      {items.map(row => (
        <Stack key={row.ItemId} gap={4}>
          <Text size="sm" fw={600}>{row.Item}</Text>
          {['Diff', 'Tests', 'Blockers', 'External'].map(field => (
            <div key={field}>
              <Text size="xs" c="dimmed">{field === 'External' ? 'Outside the repository' : field}</Text>
              <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
                {row[field] || (field === 'Blockers' && row.Status === 'blocked' ? row.Detail || 'Blocked' : 'Not reported')}
              </Text>
            </div>
          ))}
          {row.SHA && <Text size="xs" ff="monospace" c="dimmed">Recorded {row.SHA}</Text>}
          {row.PR && task.repo ? (
            <PullRequest key={JSON.stringify([task.id, task.updated, row.PR, row.SHA])} task={task} row={row} />
          ) : <Text size="xs" c="dimmed">{task.delivery === 'local' ? 'Local delivery' : 'No linked repository PR'}</Text>}
        </Stack>
      ))}
    </Stack>
  );
}
