import { Stack, Text } from '@mantine/core';
import { IconFileText } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getCronJobOutput, listCronJobOutput } from '../../api/cron';
import { queryKeys } from '../../api/queryKeys';
import { Markdown } from '../../components/Markdown';
import { formatBytes, formatDateTime } from '../../lib/format';
import { EmptyState, ListGroup, ListRow, Notice, StatusIcon } from '../../components/ui';
import classes from './CronDetail.module.css';

function runSeconds(stamp: string): number {
  return Date.parse(stamp.replace(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})$/, '$1T$2:$3:$4')) / 1000;
}

function statusForRun(runTimestamp: string, executions: { claimed_at: string | null; status: string }[]): string | null {
  // Runs and executions.db rows aren't joined by id — correlate loosely by nearest claimed_at
  // within a few seconds of the run's filename timestamp (`YYYY-MM-DD_HH-MM-SS`).
  const runMs = Date.parse(runTimestamp.replace(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})$/, '$1T$2:$3:$4'));
  if (Number.isNaN(runMs)) return null;
  let best: { status: string; diff: number } | null = null;
  for (const ex of executions) {
    if (!ex.claimed_at) continue;
    const diff = Math.abs(Date.parse(ex.claimed_at) - runMs);
    if (diff < 15_000 && (!best || diff < best.diff)) best = { status: ex.status, diff };
  }
  return best?.status ?? null;
}

export function CronOutputs({ jobId }: { jobId: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const listQuery = useQuery({
    queryKey: queryKeys.cron.output(jobId, null),
    queryFn: ({ signal }) => listCronJobOutput(jobId, { limit: 100 }, signal),
  });
  const contentQuery = useQuery({
    queryKey: queryKeys.cron.outputContent(jobId, selected ?? ''),
    queryFn: ({ signal }) => getCronJobOutput(jobId, selected ?? '', signal),
    enabled: !!selected,
  });

  if (listQuery.isLoading) return <Text size="sm" c="dimmed">Loading…</Text>;
  if (listQuery.isError) return <Notice status="failed">{listQuery.error.message}</Notice>;
  const runs = listQuery.data?.items ?? [];
  const executions = listQuery.data?.executions ?? [];

  if (runs.length === 0) {
    return <EmptyState icon={<IconFileText size={18} />} title="No runs yet">Each run's output shows up here.</EmptyState>;
  }

  return (
    <div className={classes.outputs}>
      <div className={classes.runList}>
        <ListGroup label="Runs">
          {runs.map((run) => {
            const status = run.timestamp ? statusForRun(run.timestamp, executions) : null;
            return (
              <ListRow
                key={run.filename}
                onClick={() => setSelected(run.filename)}
                selected={run.filename === selected}
                icon={<StatusIcon status={status ?? 'queued'} />}
                title={run.timestamp ? formatDateTime(runSeconds(run.timestamp)) : run.filename}
                meta={<span className={classes.mono}>{formatBytes(run.size_bytes)}{status ? ` · ${status}` : ''}</span>}
              />
            );
          })}
        </ListGroup>
      </div>
      <div className={classes.surface}>
        {!selected && <Text c="dimmed" size="sm">Pick a run to read its output.</Text>}
        {selected && contentQuery.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
        {selected && contentQuery.isError && <Notice status="failed">{contentQuery.error.message}</Notice>}
        {selected && contentQuery.data && (
          <Stack gap="sm">
            {contentQuery.data.truncated && <Notice>This output was truncated.</Notice>}
            <Markdown>{contentQuery.data.content}</Markdown>
          </Stack>
        )}
      </div>
    </div>
  );
}
