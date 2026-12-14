import { ActionIcon, Button, Code, Group, Loader, Menu, Modal, Pill, Stack, Tabs, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconChevronDown, IconChevronRight, IconCopy, IconDotsVertical, IconEdit, IconPlayerPause, IconPlayerPlay, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { deleteCronJob, getCronJob, pauseCronJob, resumeCronJob, runCronJob, updateCronJob, type CronScriptFieldName } from '../../api/cron';
import { queryKeys } from '../../api/queryKeys';
import type { CronJob } from '../../api/types';
import { deliveryLabel, humanSchedule, jobStateBadge, lastRunBadge, repeatLabel } from '../../lib/cron';
import { formatDateTime } from '../../lib/format';
import { CRON_DETAIL_GROUPS } from './cronDetailFields';
import { CronOutputs } from './CronOutputs';
import classes from './CronDetail.module.css';
import { ScriptField } from './ScriptField';
import { CronForm } from './CronForm';
import { Notice, Section, ShortId, StatusBadge } from '../../components/ui';

const SCRIPT_FIELDS = new Set<string>(['script', 'post_script', 'monitor_script']);
/** jobStateBadge labels → the status map. */
const STATE_STATUS: Record<string, string> = { Scheduled: 'completed', Paused: 'waiting', Error: 'failed', Completed: 'cancelled' };

function isoOrDash(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—';
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : formatDateTime(parsed / 1000);
}

/** A field whose natural shape is JSON stays hidden behind this toggle — mono/raw payloads
    are for debugging, not the primary reading surface. */
function RawJsonToggle({ value }: { value: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <Stack gap={4}>
      <UnstyledButton onClick={() => setOpen((v) => !v)} className={classes.rawJsonToggle}>
        {open ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
        Raw JSON
      </UnstyledButton>
      {open && (
        <Code block fz="xs">
          {JSON.stringify(value, null, 2)}
        </Code>
      )}
    </Stack>
  );
}

function FieldValue({ job, field }: { job: CronJob; field: string }) {
  const value = job[field];

  if (field === 'schedule') {
    return (
      <Stack gap={4}>
        <Text size="sm">{humanSchedule(job)}</Text>
        {value != null && <RawJsonToggle value={value} />}
      </Stack>
    );
  }
  if (field === 'deliver') return <Text size="sm">{deliveryLabel(job.deliver)}</Text>;
  if (field === 'repeat') return <Text size="sm">{repeatLabel(job.repeat)}</Text>;
  if (field === 'next_run_at' || field === 'last_run_at' || field === 'created_at') return <Text size="sm">{isoOrDash(value)}</Text>;
  if (field === 'no_agent' || field === 'attach_to_session') return <Text size="sm">{value ? 'Yes' : 'No'}</Text>;
  if (SCRIPT_FIELDS.has(field)) {
    if (typeof value !== 'string' || !value) return <Text size="sm" c="dimmed">not set</Text>;
    return <ScriptField jobId={job.id} field={field as CronScriptFieldName} filename={value} />;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <Text size="sm" c="dimmed">none</Text>;
    return (
      <Group gap={4}>
        {value.map((item, i) => (
          <Pill key={i} size="sm" className={classes.pill}>
            {String(item)}
          </Pill>
        ))}
      </Group>
    );
  }
  if (value === null || value === undefined || value === '') return <Text size="sm" c="dimmed">—</Text>;
  if (typeof value === 'object') {
    return <RawJsonToggle value={value} />;
  }
  if (typeof value === 'boolean') return <Text size="sm">{value ? 'Yes' : 'No'}</Text>;
  return <Text size="sm">{String(value)}</Text>;
}

function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      {children}
    </>
  );
}

function GroupCard({ title, job, fields }: { title: string; job: CronJob; fields: { key: string; label: string }[] }) {
  return (
    <Section label={title}>
      <div className={`${classes.fieldGrid} ${classes.surface}`}>
        {fields.map((f) => (
          <FieldRow key={f.key} label={f.label}>
            <FieldValue job={job} field={f.key} />
          </FieldRow>
        ))}
      </div>
    </Section>
  );
}

export default function CronDetail() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: queryKeys.cron.detail(jobId ?? ''),
    queryFn: ({ signal }) => getCronJob(jobId ?? '', signal),
    enabled: !!jobId,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.cron.all });
  const update = useMutation({
    mutationFn: (input: Parameters<typeof updateCronJob>[1]) => updateCronJob(jobId ?? '', input),
    onSuccess: () => { setEditing(false); refresh(); notifications.show({ color: 'green', message: 'Scheduled task saved' }); },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not save task', message: error.message }),
  });
  const run = useMutation({
    mutationFn: () => runCronJob(jobId ?? ''),
    onSuccess: () => notifications.show({ color: 'green', message: 'Run accepted' }),
    onError: (error) => notifications.show({ color: 'red', title: 'Could not run task', message: error.message }),
  });
  const toggle = useMutation({
    mutationFn: () => query.data?.enabled ? pauseCronJob(jobId ?? '', 'Paused from Astra') : resumeCronJob(jobId ?? ''),
    onSuccess: refresh,
    onError: (error) => notifications.show({ color: 'red', title: 'Could not change task state', message: error.message }),
  });
  const remove = useMutation({
    mutationFn: () => deleteCronJob(jobId ?? ''),
    onSuccess: () => { refresh(); notifications.show({ color: 'green', message: 'Scheduled task deleted' }); void navigate('/cron'); },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not delete task', message: error.message }),
  });

  if (query.isLoading) return <div className={classes.root}><Text size="sm" c="dimmed">Loading…</Text></div>;
  if (query.isError) return <div className={classes.root}><Notice status="failed">{query.error.message}</Notice></div>;
  const job = query.data;
  if (!job) return null;

  const state = jobStateBadge(job);
  const lastRun = lastRunBadge(job);

  return (
    <div className={classes.root}>
      <Group justify="space-between" align="flex-start" mb="md" wrap="wrap">
        <div className={classes.title}>
          <h2 className={classes.name}>{job.name}</h2>
          <Group gap={8} wrap="wrap">
            <StatusBadge status={STATE_STATUS[state.label] ?? 'queued'}>{state.label}</StatusBadge>
            {lastRun && <StatusBadge status={lastRun.color === 'red' ? 'failed' : lastRun.color === 'green' ? 'completed' : 'queued'}>Last run {lastRun.label === 'OK' ? 'ok' : lastRun.label.toLowerCase()}</StatusBadge>}
            <ShortId id={job.id} label="task id" />
          </Group>
        </div>
        <Group gap="xs">
          <Button size="xs" variant="light" leftSection={<IconPlayerPlay size={15} />} onClick={() => run.mutate()} loading={run.isPending}>Run now</Button>
          <Tooltip label="Edit">
            <ActionIcon variant="subtle" color="gray" onClick={() => setEditing(true)} aria-label="Edit task">
              <IconEdit size={17} stroke={1.7} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={job.enabled ? 'Pause' : 'Resume'}>
            <ActionIcon variant="subtle" color="gray" onClick={() => toggle.mutate()} loading={toggle.isPending} aria-label={job.enabled ? 'Pause task' : 'Resume task'}>
              {job.enabled ? <IconPlayerPause size={17} stroke={1.7} /> : <IconPlayerPlay size={17} stroke={1.7} />}
            </ActionIcon>
          </Tooltip>
          <Menu position="bottom-end" shadow="md" width={190}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="More task actions">
                <IconDotsVertical size={17} stroke={1.7} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Task</Menu.Label>
              <Menu.Item
                leftSection={<IconCopy size={15} />}
                onClick={() => {
                  void navigator.clipboard.writeText(job.id);
                  notifications.show({ color: 'teal', message: 'Task ID copied' });
                }}
              >
                Copy task ID
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="red"
                leftSection={remove.isPending ? <Loader size={14} /> : <IconTrash size={15} />}
                onClick={() => { if (window.confirm(`Delete “${job.name}”? This cannot be undone.`)) remove.mutate(); }}
              >
                Delete task
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      {(job.last_error || job.failure_streak > 0) && (
        <Notice status="failed" title={job.failure_streak > 1 ? `Failed ${job.failure_streak} times in a row` : 'Last run failed'} mb="md">
          {job.last_error ?? 'No error message was recorded.'}
        </Notice>
      )}
      {job.last_delivery_error && (
        <Notice mb="md" title="Delivery failed">{job.last_delivery_error}</Notice>
      )}
      {!job.enabled && job.paused_reason && <Notice mb="md">Paused: {job.paused_reason}</Notice>}
      <Tabs defaultValue="details" keepMounted={false} classNames={{ list: classes.tabs }}>
        <Tabs.List mb="md">
          <Tabs.Tab value="details">Details</Tabs.Tab>
          <Tabs.Tab value="outputs">Outputs</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="details">
          <Stack gap="lg">
            {CRON_DETAIL_GROUPS.map((group) => (
              <GroupCard key={group.title} title={group.title} job={job} fields={group.fields} />
            ))}
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="outputs">
          <CronOutputs jobId={job.id} />
        </Tabs.Panel>
      </Tabs>
      <Modal opened={editing} onClose={() => setEditing(false)} title={`Edit ${job.name}`} size="xl">
        <CronForm key={job.id} job={job} submitLabel="Save changes" pending={update.isPending} onSubmit={(input) => update.mutate(input)} onCancel={() => setEditing(false)} />
      </Modal>
    </div>
  );
}
