import { Modal, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ListGroup, ListRow, StatusBadge, StatusIcon } from '../../components/ui';
import { useNavigate } from 'react-router';
import { createCronJob, listCronJobs } from '../../api/cron';
import { queryKeys } from '../../api/queryKeys';
import { useContextAction } from '../../layout/contextAction';
import type { CronJob } from '../../api/types';
import { useNow } from '../../hooks/useNow';
import { deliveryLabel, humanSchedule, jobStateBadge } from '../../lib/cron';
import { formatRelativeTime } from '../../lib/format';
import { CronForm } from './CronForm';

/** The leading glyph: failing → red ×, paused → sand, otherwise the last run's outcome. */
function rowStatus(job: CronJob): string {
  const state = jobStateBadge(job).label;
  if (job.failure_streak > 0 || state === 'Error') return 'failed';
  if (state === 'Paused') return 'waiting';
  if (state === 'Completed') return 'cancelled';
  return job.last_run_at ? 'completed' : 'queued';
}

/** Only a paused, errored or failing job earns a badge; "Scheduled" on every row is noise. */
function CronRowBadge({ job }: { job: CronJob }) {
  if (job.failure_streak > 0) {
    return <StatusBadge status="failed">{job.failure_streak} failure{job.failure_streak === 1 ? '' : 's'}</StatusBadge>;
  }
  const state = jobStateBadge(job);
  if (state.label === 'Paused') return <StatusBadge status="waiting">Paused</StatusBadge>;
  if (state.label === 'Error') return <StatusBadge status="failed">Error</StatusBadge>;
  return null;
}

function CronRow({ job, active, now }: { job: CronJob; active: boolean; now: number }) {
  const nextRun = job.next_run_at ? Date.parse(job.next_run_at) / 1000 : null;
  return (
    <ListRow
      to={`/cron/${encodeURIComponent(job.id)}`}
      selected={active}
      icon={<StatusIcon status={rowStatus(job)} />}
      title={job.name}
      meta={`${humanSchedule(job)} · ${nextRun ? `next ${formatRelativeTime(nextRun, now)}` : 'no next run'} · ${deliveryLabel(job.deliver)}`}
      trailing={<CronRowBadge job={job} />}
    />
  );
}

export function CronList({ selectedId, search }: { selectedId: string | undefined; search: string }) {
  const now = useNow();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  useContextAction({
    label: 'New scheduled task',
    icon: IconPlus,
    onClick: () => setCreating(true),
    phone: { label: 'New scheduled task', icon: IconPlus, onClick: () => setCreating(true) },
  });
  const query = useQuery({
    queryKey: queryKeys.cron.list(),
    queryFn: ({ signal }) => listCronJobs(signal),
  });
  const create = useMutation({
    mutationFn: createCronJob,
    onSuccess: (job) => {
      setCreating(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.cron.all });
      notifications.show({ color: 'green', message: `Created ${job.name}` });
      void navigate(`/cron/${encodeURIComponent(job.id)}`);
    },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not create task', message: error.message }),
  });

  const filtered = useMemo(() => {
    const items = query.data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((job) => job.name.toLowerCase().includes(q));
  }, [query.data, search]);

  return (
    <>
      {query.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
      {query.isError && <Text size="sm" c="var(--astra-danger)">{query.error.message}</Text>}
      {filtered.length > 0 && (
        <ListGroup label="Scheduled tasks">
          {filtered.map((job) => (
            <CronRow key={job.id} job={job} active={job.id === selectedId} now={now} />
          ))}
        </ListGroup>
      )}
      {query.data && filtered.length === 0 && (
        <Text c="dimmed" size="sm">{search ? 'No tasks match.' : 'No scheduled tasks yet.'}</Text>
      )}
      <Modal opened={creating} onClose={() => setCreating(false)} title="Create scheduled task" size="xl">
        <CronForm submitLabel="Create task" pending={create.isPending} onSubmit={(input) => create.mutate(input)} onCancel={() => setCreating(false)} />
      </Modal>
    </>
  );
}
