import { useState } from 'react';
import { ActionIcon, Box, Button, Drawer, Group, Select, SimpleGrid, Skeleton, Stack, Text, Textarea, TextInput, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowForwardUp, IconChevronLeft, IconChevronRight, IconGitPullRequest, IconLink, IconListCheck, IconSearch } from '@tabler/icons-react';
import { useMutation, useQueries, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { connectedKey, saveConnected, taskPath, useConnected, type ConnectedTask } from '../../../api/connected';
import { queryKeys } from '../../../api/queryKeys';
import { stopChat } from '../../../api/chat';
import { getSession } from '../../../api/sessions';
import { KeyValue, EmptyState, ListGroup, ListRow, Notice, Section, ShortId, StatusBadge, StatusIcon, StepProgress, Surface } from '../../../components/ui';
import { TaskHandoff } from './TaskHandoff';
import { ScopeEditor } from './ScopeEditor';
import { DevelopmentEvidence } from './DevelopmentEvidence';
import { ResearchHistory } from './ResearchHistory';
import { deliveryLabel, itemCounts, itemStatus, kindLabel, TASK_STATUSES, taskStatus } from './taskStatus';

type Props = { session: string; draft: (text: string) => void };
type Pick = (task?: string, item?: string) => void;
type Change = Parameters<typeof saveConnected>[0];
export type Save = UseMutationResult<ConnectedTask, Error, Change>;

export function TaskDrawer({ session, draft }: Props) {
  const [params, setParams] = useSearchParams();
  const phone = useMediaQuery('(max-width: 47.99em)');
  const id = params.get('task');
  const select: Pick = (task, item) => {
    const next = new URLSearchParams(params);
    if (task === undefined) next.delete('task');
    else next.set('task', task);
    if (item) next.set('item', item);
    else next.delete('item');
    setParams(next, { replace: true });
  };
  if (id === null) return null;
  return (
    <Drawer opened onClose={() => select()} position="right" size={phone ? '100%' : 'min(100vw, 620px)'}
      title="Connected tasks" closeButtonProps={{ 'aria-label': 'Close connected tasks' }}>
      <TaskPanel key={id} session={session} id={id} item={params.get('item')} select={select}
        draft={text => { draft(text); select(); }} />
    </Drawer>
  );
}

function progress(task: ConnectedTask) {
  const counts = itemCounts(task);
  return counts ? <StepProgress variant="mini" counts={counts} /> : null;
}

function TaskPanel({ session, draft, id, item, select }: Props & { id: string; item: string | null; select: Pick }) {
  const query = useConnected();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: saveConnected,
    onSuccess: task => {
      client.setQueryData<ConnectedTask[]>(connectedKey, old => [task, ...(old ?? []).filter(t => t.id !== task.id)]);
      void client.invalidateQueries({ queryKey: connectedKey });
    },
  });
  const saveAndOpen = (change: Change) => save.mutate(change, { onSuccess: task => select(task.id) });
  if (query.isPending) {
    return <Stack gap="sm"><Skeleton height={24} width="60%" /><Skeleton height={52} /><Skeleton height={52} /></Stack>;
  }
  if (query.isError) {
    return (
      <Notice status="failed" action={<Button size="xs" variant="subtle" color="red" onClick={() => void query.refetch()}>Retry</Button>}>
        Couldn't load connected tasks.
      </Notice>
    );
  }
  const linked = query.data.filter(t => t.sessions.includes(session));
  const task = id ? linked.find(t => t.id === id) : undefined;
  return (
    <Stack gap="lg" style={{ overflowWrap: 'anywhere' }}>
      {save.isError && <Notice status="failed">Couldn't save. Check the task and try again.</Notice>}
      {id && (
        <Box>
          <Button size="compact-xs" variant="subtle" color="gray" ml={-6} leftSection={<IconChevronLeft size={14} />} onClick={() => select('')}>
            All tasks in this chat
          </Button>
        </Box>
      )}
      {id && !task && <Notice>That task isn't available or isn't linked to this chat.</Notice>}
      {task
        ? <TaskDetail task={task} session={session} item={item} select={select} draft={draft} save={save} />
        : <TaskIndex linked={linked} all={query.data} session={session} select={select} pending={save.isPending} saveAndOpen={saveAndOpen} />}
    </Stack>
  );
}

function TaskDetail({ task, session, item, select, draft, save }: {
  task: ConnectedTask; session: string; item: string | null; select: Pick; draft: (text: string) => void; save: Save;
}) {
  const status = taskStatus(task.outcome || task.status);
  const [preview, setPreview] = useState(false);
  const selected = task.items.find(row => row.ItemId === item);
  const follow = (text: string) => draft(`Continue task ${task.id}\n${text}`);
  return (
    <>
      <Group justify="space-between" align="flex-start" gap="sm" wrap="wrap">
        <Stack gap={6} miw={240} style={{ flex: 1 }}>
          <Text fz={18} fw={600} c="var(--astra-text)" lh={1.3}>{task.title}</Text>
          <Group gap={8} wrap="wrap">
            <StatusBadge status={status.status}>{task.outcome && 'Outcome: '}{status.label}</StatusBadge>
            <Text span size="xs" c="dimmed">{kindLabel(task.kind)}</Text>
            <ShortId id={task.id} label="task id" />
          </Group>
          {task.delivery === 'pr' && task.repo && (
            <Group gap={6} wrap="nowrap">
              <IconGitPullRequest size={14} color="var(--astra-text-dim)" aria-hidden />
              <Text span size="xs" ff="monospace" c="dimmed">{task.repo} → {task.base || 'main'}</Text>
            </Group>
          )}
        </Stack>
        <Group gap="xs">
          <Button size="xs" variant="light" leftSection={<IconArrowForwardUp size={15} />} onClick={() => follow('')}>Continue task</Button>
          {task.handoff && <Button size="xs" variant="light" aria-expanded={preview} onClick={() => setPreview(!preview)}>Handoff</Button>}
        </Group>
      </Group>

      <WorkRecord task={task} />
      {preview && <TaskHandoff task={task} session={session} />}
      {item && !selected && <Notice>That item is no longer in this task.</Notice>}

      {task.items.length > 0 && (
        <Section label="Scope" count={task.items.length} right={progress(task)}>
          <ListGroup label="Scope">
            {task.items.map(row => {
              const state = itemStatus(row);
              return (
                <ListRow key={row.ItemId} icon={<StatusIcon status={state.status} label={state.label} />} title={row.Item}
                  meta={state.label} selected={row === selected} dimmed={state.status === 'completed' && row !== selected}
                  onClick={() => select(task.id, row === selected ? undefined : row.ItemId)} />
              );
            })}
          </ListGroup>
        </Section>
      )}

      <ScopeEditor key={selected?.ItemId ?? 'new'} task={task} row={selected} save={save} />
      {selected?.ItemId && <DevelopmentEvidence task={task} itemId={selected.ItemId} />}
      {task.kind === 'research' && <ResearchHistory task={task} onReference={follow} />}

      <LinkedChats task={task} session={session} item={selected?.ItemId} />
      <CombineTask task={task} save={save} />
      <Details key={JSON.stringify([task.project, task.status, task.title, task.notes])} task={task} save={save} />
    </>
  );
}

function WorkRecord({ task }: { task: ConnectedTask }) {
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: ({ session, id }: { session: string; id: string }) => stopChat(session, id),
    onSettled: () => client.invalidateQueries({ queryKey: connectedKey }),
  });
  const fields = [
    { label: 'Objective', value: task.objective },
    { label: 'Stopping point', value: task.stop },
    { label: 'Delivery', value: deliveryLabel(task.release ?? task.delivery) },
    { label: 'Acceptance checks', value: task.checks?.length ? <ul>{task.checks.map((check, i) => <li key={i}>{check}</li>)}</ul> : null },
  ].filter(field => field.value);
  return <>
    {fields.length > 0 && <Section label="Work record"><Surface><KeyValue items={fields} /></Surface></Section>}
    {task.merges?.map(m => <Group key={m.sha}><ShortId id={m.sha} label="merge commit" /></Group>)}
    {cancel.isError && <Notice status="failed">Could not stop this attempt. Check its current state.</Notice>}
    {!!task.attempts?.length && <Section label="Attempts" count={task.attempts.length}>
      {task.attempts.map((attempt, index) => {
        const state = taskStatus(attempt.state);
        const name = `Attempt ${index + 1}`;
        return <Stack key={attempt.id} gap="xs">
          <ListGroup label={name}>
            <ListRow title={name} to={`/chats/${encodeURIComponent(attempt.session)}`}
              meta={new Date(attempt.started_at * 1000).toLocaleString()} trailing={<StatusBadge status={state.status}>{state.label}</StatusBadge>} />
            {attempt.children.map(child => {
              const childState = taskStatus(child.state);
              return <ListRow key={child.id} title={child.title || 'Child task'} meta="Child report · Parent verification required"
                trailing={<StatusBadge status={childState.status}>{childState.label}</StatusBadge>} />;
            })}
          </ListGroup>
          <Group gap="sm">
            <ShortId id={attempt.id} label="attempt id" />
            {attempt.state === 'running' && <Button size="xs" variant="subtle" disabled={cancel.isPending}
              onClick={() => cancel.mutate(attempt)}>Stop attempt</Button>}
            {['interrupted', 'failed', 'cancelled'].includes(attempt.state) && (
              <Button component={Link} variant="subtle" size="xs" to={`/tasks?task=${encodeURIComponent(attempt.id)}`}>
                Review checkpoint
              </Button>
            )}
          </Group>
          {attempt.activity && <Text size="sm">{attempt.activity}</Text>}
          {attempt.evidence?.map(entry => (
            <Surface key={entry.ItemId}>
              <KeyValue items={[
                { label: 'Item', value: task.items.find(item => item.ItemId === entry.ItemId)?.Item || 'Previous item' },
                ...(entry.SHA ? [{ label: 'Commit', value: <ShortId id={entry.SHA} label="commit" /> }] : []),
                ...['Tests', 'Diff', 'PR', 'External', 'Blockers'].filter(field => entry[field])
                  .map(field => ({ label: field, value: entry[field] })),
              ]} />
            </Surface>
          ))}
        </Stack>;
      })}
    </Section>}
  </>;
}

function LinkedChats({ task, session, item }: { task: ConnectedTask; session: string; item?: string }) {
  const details = useQueries({
    queries: task.sessions.map(chat => ({
      queryKey: queryKeys.sessions.detail(chat),
      queryFn: ({ signal }: { signal: AbortSignal }) => getSession(chat, signal),
      staleTime: 60_000,
      retry: false,
    })),
  });
  return (
    <Section label="Linked chats" count={task.sessions.length}>
      <ListGroup label="Linked chats">
        {task.sessions.map((chat, index) => {
          const here = chat === session;
          return (
            <ListRow key={chat} title={details[index]?.data?.title || 'Untitled chat'} to={here ? undefined : taskPath(chat, task.id, item)}
              meta={here ? 'This chat' : 'Open with this task'} trailing={here ? undefined : <IconChevronRight size={16} aria-hidden />} />
          );
        })}
      </ListGroup>
    </Section>
  );
}

function CombineTask({ task, save }: { task: ConnectedTask; save: Save }) {
  const [source, setSource] = useState<string | null>(null);
  const { data } = useConnected();
  const others = data?.filter(t => t.id !== task.id && t.status !== 'running' && t.kind !== 'incident') ?? [];
  const duplicate = others.find(t => t.id === source);
  if (!others.length || task.status === 'running' || task.kind === 'incident') return null;
  return (
    <Section label="Combine duplicates">
      <Surface>
        <Stack gap="sm">
          <Select searchable clearable label="Duplicate task" placeholder="Find another task" value={source} onChange={setSource}
            data={others.map(t => ({ value: t.id, label: [t.title, t.project, t.id.slice(0, 8)].filter(Boolean).join(' · ') }))} />
          {duplicate && <>
            <Notice>Move the scope ({duplicate.items.length}), notes and linked chats ({duplicate.sessions.length}) from “{duplicate.title}” into “{task.title}”. The duplicate will no longer appear separately.</Notice>
            <Group justify="flex-end">
              <Button size="xs" variant="subtle" color="gray" onClick={() => setSource(null)}>Cancel</Button>
              <Button size="xs" variant="light" loading={save.isPending}
                onClick={() => save.mutate({ id: task.id, combine: duplicate.id }, { onSuccess: () => setSource(null) })}>Confirm combine</Button>
            </Group>
          </>}
        </Stack>
      </Surface>
    </Section>
  );
}

function Details({ task, save }: { task: ConnectedTask; save: Save }) {
  const [project, setProject] = useState(task.project);
  const [status, setStatus] = useState(task.status);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [title, setTitle] = useState(task.title);
  const dirty = title.trim() && (title.trim() !== task.title || notes.trim() !== (task.notes ?? '') ||
    project.trim() !== task.project || status !== task.status);
  return (
    <Section label="Details">
      <Surface>
        <form onSubmit={e => {
          e.preventDefault();
          if (!dirty) return;
          save.mutate({ id: task.id, ...(title.trim() !== task.title && { title: title.trim() }),
            ...(notes.trim() !== (task.notes ?? '') && { notes: notes.trim() }),
            ...(project.trim() !== task.project && { project: project.trim() }), ...(status !== task.status && { status }) });
        }}>
          <Stack gap="sm">
            <TextInput label="Task title" maxLength={256} value={title} onChange={e => setTitle(e.currentTarget.value)} />
            <Textarea label="Task notes" autosize minRows={2} maxLength={4000} value={notes} onChange={e => setNotes(e.currentTarget.value)} />
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
              <TextInput label="Project" maxLength={256} value={project} onChange={e => setProject(e.currentTarget.value)} />
              <Select label="Status" data={TASK_STATUSES} value={status} allowDeselect={false} onChange={value => value && setStatus(value)} />
            </SimpleGrid>
            <Group justify="flex-end">
              <Button size="xs" variant="light" type="submit" disabled={!dirty} loading={save.isPending}>Save changes</Button>
            </Group>
          </Stack>
        </form>
      </Surface>
    </Section>
  );
}

function TaskIndex({ linked, all, session, select, pending, saveAndOpen }: {
  linked: ConnectedTask[]; all: ConnectedTask[]; session: string; select: Pick; pending: boolean; saveAndOpen: (change: Change) => void;
}) {
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [objective, setObjective] = useState('');
  const [checks, setChecks] = useState('');
  const [search, setSearch] = useState('');
  const others = all.filter(t => !t.sessions.includes(session) &&
    `${t.project} ${t.title}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <Section label="In this chat" count={linked.length}>
        {linked.length ? (
          <ListGroup label="Tasks in this chat">
            {linked.map(t => {
              const status = taskStatus(t.outcome || t.status);
              return (
                <ListRow key={t.id} icon={<StatusIcon status={status.status} label={status.label} />} title={t.title}
                  meta={[kindLabel(t.kind), t.project, status.label, t.stop].filter(Boolean).join(' · ')}
                  trailing={progress(t)} onClick={() => select(t.id)} />
              );
            })}
          </ListGroup>
        ) : (
          <EmptyState icon={<IconListCheck size={18} />} title="No tasks in this chat">
            Substantial work becomes a task on its own. Create one below, or link this chat to existing work.
          </EmptyState>
        )}
      </Section>

      <Section label="New task">
        <Surface>
          <form onSubmit={e => {
            e.preventDefault();
            if (title.trim()) saveAndOpen({
              session, title: title.trim(), project: project.trim(),
              ...(objective.trim() && { objective: objective.trim() }),
              ...(checks.trim() && { checks: checks.split('\n').map(line => line.trim()).filter(Boolean) }),
            });
          }}>
            <Stack gap="sm">
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                <TextInput label="Task title" maxLength={256} value={title} onChange={e => setTitle(e.currentTarget.value)} />
                <TextInput label="Project" placeholder="Optional" maxLength={256} value={project} onChange={e => setProject(e.currentTarget.value)} />
              </SimpleGrid>
              <Textarea label="Objective" autosize maxLength={4000} value={objective} onChange={e => setObjective(e.currentTarget.value)} />
              <Textarea label="Acceptance checks" description="One per line" autosize value={checks} onChange={e => setChecks(e.currentTarget.value)} />
              <Group justify="flex-end">
                <Button size="xs" variant="light" type="submit" disabled={!title.trim()} loading={pending}>Create task</Button>
              </Group>
            </Stack>
          </form>
        </Surface>
      </Section>

      {all.length > linked.length && (
        <Section label="Link existing task" count={others.length}>
          <TextInput aria-label="Find task" placeholder="Search tasks or projects" leftSection={<IconSearch size={14} />}
            value={search} onChange={e => setSearch(e.currentTarget.value)} />
          {others.length ? (
            <ListGroup label="Other tasks">
              {others.slice(0, 30).map(t => (
                <ListRow key={t.id} icon={<StatusIcon status={taskStatus(t.outcome || t.status).status} label={taskStatus(t.outcome || t.status).label} />} title={t.title}
                  meta={[kindLabel(t.kind), t.project, t.stop].filter(Boolean).join(' · ')}
                  trailing={
                    <Tooltip label="Link this chat">
                      <ActionIcon variant="subtle" color="gray" size={32} disabled={pending} aria-label="Link this chat"
                        onClick={() => saveAndOpen({ id: t.id, session })}>
                        <IconLink size={16} />
                      </ActionIcon>
                    </Tooltip>
                  } />
              ))}
            </ListGroup>
          ) : <Text size="xs" c="dimmed">No tasks match “{search.trim()}”.</Text>}
        </Section>
      )}
    </>
  );
}
