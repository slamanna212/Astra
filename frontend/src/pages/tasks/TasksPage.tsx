import { useState } from 'react';
import { Button, Group, SegmentedControl, Text } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconChevronUp, IconListCheck, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { apiFetch } from '../../api/client';
import { taskPath, useConnected } from '../../api/connected';
import { listCronJobs } from '../../api/cron';
import { queryKeys } from '../../api/queryKeys';
import {
  EmptyState, ListGroup, ListRow, Notice, PageBody, PageHeader, Section, StatusIcon, StepBar, StepProgress,
} from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import { saveComposerDraft } from '../../lib/composerDrafts';
import { profileQueryKey } from '../../lib/profileScope';
import { STATUS } from '../../lib/status';
import { TaskIdentity } from '../chats/TurnIdentity';
import { route, type Task } from '../chats/turnIdentity';
import { ConnectedInbox } from './ConnectedInbox';
import { IncidentInbox } from './IncidentInbox';
import classes from './TasksPage.module.css';

type Filter = 'all' | 'chat' | 'browser' | 'scheduled';

/** One Recent row: an Astra turn, or a scheduled job's last run. */
interface RecentRow {
  key: string;
  status: Task['status'];
  title: string;
  detail?: string;
  endedAt: number;
  durationMs: number | null;
  kind: Exclude<Filter, 'all'>;
  task?: Task;
  to: string;
}

const OPERATION: Record<string, string> = {
  chat: '', notification: 'Background result', compact: 'Compaction', regenerate: 'Regenerate',
};

function chatTitle(task: Task) {
  return task.title?.trim() || 'Untitled chat';
}

function kindOf(task: Task): 'chat' | 'browser' {
  return task.step?.startsWith('browser_') ? 'browser' : 'chat';
}

/** `3m 42s`, `1h 04m`, `18s`. */
function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

function clock(epochSeconds: number) {
  const date = new Date(epochSeconds * 1000);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** The editable checkpoint put in the chat's composer by Resume in chat. Nothing is sent. */
function checkpointDraft(task: Task) {
  return [
    `Resume from checkpoint (turn ${task.turn_id}, event ${task.seq}).`,
    `It stopped: ${task.status}${task.identity?.issue ? ` · ${task.identity.issue}` : ''}. Route: ${route(task)}.`,
    'Check what already ran before repeating anything: the last action may have completed.',
    'Do not repeat external actions or assume approval. Ask me if anything is uncertain.',
    'Next step: ',
  ].join('\n');
}

function NeedsYou({ tasks }: { tasks: Task[] }) {
  return (
    <Section label="Needs you" count={tasks.length}>
      {tasks.length ? (
        <ListGroup label="Needs you">
          {tasks.map((task) => (
            <ListRow
              key={task.turn_id}
              icon={<StatusIcon status="waiting" />}
              title={chatTitle(task)}
              meta={<>Waiting for your answer · {formatElapsed(task.duration_ms)}</>}
              trailing={
                <Group gap={4} wrap="nowrap" className={classes.actions}>
                  <Button size="xs" variant="light" color={STATUS.waiting.color} component={Link} to={`/chats/${encodeURIComponent(task.session_id)}`}>
                    Answer
                  </Button>
                </Group>
              }
            />
          ))}
        </ListGroup>
      ) : (
        <Text size="sm" c="dimmed">Nothing needs you.</Text>
      )}
    </Section>
  );
}

function Running({ tasks }: { tasks: Task[] }) {
  return (
    <Section label="Running" count={tasks.length}>
      {tasks.length ? (
        <ListGroup label="Running">
          {tasks.map((task) => {
            const steps = task.steps ?? { done: 0, failed: 0, running: 0, total: 0 };
            const operation = OPERATION[task.operation];
            return (
              <ListRow
                key={task.turn_id}
                to={`/chats/${encodeURIComponent(task.session_id)}`}
                icon={<StatusIcon status={task.status} />}
                title={
                  <>
                    {chatTitle(task)}
                    {kindOf(task) === 'browser' && <span className={classes.tag}>browser</span>}
                  </>
                }
                meta={
                  <>
                    {steps.total > 0 && <span className={classes.phoneBar}><StepBar counts={steps} /></span>}
                    {operation && <>{operation} · </>}
                    {task.status === 'queued' ? 'Queued' : task.step ? <span className={classes.step}>{task.step}</span> : 'Thinking'}
                    {' · '}{formatElapsed(task.duration_ms)}
                  </>
                }
                trailing={
                  <Group gap="md" wrap="nowrap">
                    {steps.total > 0 && (
                      <>
                        <span className={classes.progress}><StepProgress variant="bar" counts={steps} barWidth={220} /></span>
                        <span className={classes.phoneCount}>{steps.done}/{steps.total}</span>
                      </>
                    )}
                    <IconChevronRight size={16} color="var(--astra-text-dim)" aria-hidden />
                  </Group>
                }
              />
            );
          })}
        </ListGroup>
      ) : (
        <Text size="sm" c="dimmed">Nothing is running.</Text>
      )}
    </Section>
  );
}

function ResumeNotice({ task }: { task: Task }) {
  const navigate = useNavigate();
  return (
    <div className={classes.expand}>
      <Notice
        status="failed"
        action={
          <Button
            size="xs"
            onClick={() => {
              saveComposerDraft(task.session_id, checkpointDraft(task));
              navigate(`/chats/${encodeURIComponent(task.session_id)}`);
            }}
          >
            Resume in chat
          </Button>
        }
      >
        The last action may have run. Nothing was replayed. Resuming prefills the chat with a checkpoint you can edit before sending.
      </Notice>
      <TaskIdentity task={task} />
    </div>
  );
}

function Recent({ rows, selected }: { rows: RecentRow[]; selected: string | null }) {
  const [open, setOpen] = useState<string | null>(selected);
  return (
    <Section label="Recent" note="last 100">
      {rows.length ? (
        <ListGroup label="Recent">
          {rows.map((row) => {
            const stopped = row.task && (row.status === 'failed' || row.status === 'cancelled');
            const expanded = stopped && open === row.key;
            const trailing = (
              <Group gap="lg" wrap="nowrap" className={classes.when}>
                <span className={classes.time}>{clock(row.endedAt)}</span>
                {row.durationMs !== null && <span className={classes.duration}>{formatElapsed(row.durationMs)}</span>}
                {stopped && (expanded ? <IconChevronUp size={14} aria-hidden /> : <IconChevronDown size={14} aria-hidden />)}
              </Group>
            );
            const title = (
              <span className={classes.recentTitle}>
                {row.title}
                {row.detail && <span className={classes.detail}> · {row.detail}</span>}
                {row.kind === 'scheduled' && <span className={classes.tag}>cron</span>}
              </span>
            );
            return (
              <ListRow
                key={row.key}
                icon={<StatusIcon status={row.status} />}
                title={title}
                dimmed={row.status === 'cancelled'}
                trailing={trailing}
                {...(stopped
                  ? { onClick: () => setOpen(expanded ? null : row.key), ariaExpanded: expanded, expanded: expanded ? <ResumeNotice task={row.task!} /> : undefined }
                  : { to: row.to })}
              />
            );
          })}
        </ListGroup>
      ) : (
        <EmptyState icon={<IconListCheck size={18} />}>Finished turns and scheduled runs show up here.</EmptyState>
      )}
    </Section>
  );
}

export default function TasksPage() {
  const [params] = useSearchParams();
  const selected = params.get('task');
  const [filter, setFilter] = useState<Filter>('all');
  useContextAction({ label: 'New chat', icon: IconPlus, to: '/chats/new' });
  const tasks = useQuery({
    queryKey: profileQueryKey(['tasks'] as const),
    queryFn: ({ signal }) => apiFetch<{ active: Task[]; history: Task[] }>('/tasks', { signal }),
    refetchInterval: 5000,
  });
  const cron = useQuery({ queryKey: queryKeys.cron.list(), queryFn: ({ signal }) => listCronJobs(signal), refetchInterval: 60_000 });

  const active = tasks.data?.active ?? [];
  const show = (kind: 'chat' | 'browser') => filter === 'all' || filter === kind;
  const waiting = filter === 'scheduled' ? [] : active.filter((t) => t.status === 'waiting' && show(kindOf(t)));
  const running = filter === 'scheduled' ? [] : active.filter((t) => t.status !== 'waiting' && show(kindOf(t)));

  const turnRows: RecentRow[] = (tasks.data?.history ?? []).map((task) => ({
    key: task.turn_id,
    status: task.status,
    title: chatTitle(task),
    detail: task.status === 'cancelled' ? 'cancelled' : OPERATION[task.operation] || undefined,
    endedAt: task.started_at + task.duration_ms / 1000,
    durationMs: task.duration_ms,
    kind: kindOf(task),
    task,
    to: `/chats/${encodeURIComponent(task.session_id)}`,
  }));
  const cronRows: RecentRow[] = (cron.data?.items ?? [])
    .filter((job) => job.last_run_at)
    .map((job) => ({
      key: `cron-${job.id}`,
      status: job.last_status === 'error' ? 'failed' : 'completed',
      title: job.name ?? job.id,
      detail: job.last_status === 'error' ? job.last_error ?? 'failed' : undefined,
      endedAt: Date.parse(job.last_run_at!) / 1000,
      durationMs: null,
      kind: 'scheduled',
      to: `/cron/${encodeURIComponent(job.id)}`,
    }));
  const recent = [...turnRows, ...cronRows]
    .filter((row) => filter === 'all' || row.kind === filter)
    .sort((a, b) => Number(b.key === selected) - Number(a.key === selected) || b.endedAt - a.endedAt)
    .slice(0, 100);
  const connected = useConnected(Boolean(selected));
  const owner = connected.data?.find(task => task.id === selected);
  if (owner?.sessions[0]) return <Navigate replace to={taskPath(owner.sessions[0], owner.id, params.get('item') || undefined)} />;
  const missing = selected && tasks.data && connected.isSuccess && !owner &&
    !active.some(task => task.turn_id === selected) && !turnRows.some(row => row.key === selected);

  return (
    <PageBody>
      <PageHeader title="Task center" description="What the agent is doing across every chat. Live.">
        <SegmentedControl
          size="xs"
          withItemsBorders={false}
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
          data={[
            { value: 'all', label: 'All' },
            { value: 'chat', label: 'Chat' },
            { value: 'browser', label: 'Browser' },
            { value: 'scheduled', label: 'Scheduled' },
          ]}
          aria-label="Show"
        />
      </PageHeader>
      {tasks.isError && (
        <Notice status="failed" action={<Button size="xs" variant="subtle" color="red" onClick={() => void tasks.refetch()}>Retry</Button>}>
          Couldn't refresh tasks. What's shown may be out of date.
        </Notice>
      )}
      {missing && <Notice>That task is older than the last 100 or no longer available.</Notice>}
      {filter === 'all' || filter === 'chat' ? <IncidentInbox /> : null}
      {tasks.isPending ? (
        <Text size="sm" c="dimmed">Loading tasks…</Text>
      ) : (
        <>
          {filter !== 'scheduled' && <NeedsYou tasks={waiting} />}
          {(filter === 'all' || filter === 'chat') && <ConnectedInbox part="attention" />}
          {filter !== 'scheduled' && <Running tasks={running} />}
          {(filter === 'all' || filter === 'chat') && <ConnectedInbox part="projects" />}
          <Recent rows={recent} selected={selected} />
        </>
      )}
    </PageBody>
  );
}
