import { useState } from 'react';
import { Button, Drawer, Group, NativeSelect, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { connectedKey, saveConnected, taskPath, useConnected, type ConnectedTask } from '../../../api/connected';
import { ListGroup, ListRow, Notice, Section, ShortId, StatusBadge, Surface } from '../../../components/ui';
import { DevelopmentEvidence } from './DevelopmentEvidence';
import { ResearchHistory } from './ResearchHistory';

type Props = { session: string; draft: (text: string) => void };
export function TaskDrawer({ session, draft }: Props) {
  const [params, setParams] = useSearchParams();
  const phone = useMediaQuery('(max-width: 47.99em)');
  const id = params.get('task');
  const select = (task?: string, item?: string) => {
    const next = new URLSearchParams(params);
    if (task === undefined) next.delete('task');
    else next.set('task', task);
    if (item) next.set('item', item);
    else next.delete('item');
    setParams(next, { replace: true });
  };
  if (id === null) return null;
  return (
    <Drawer opened onClose={() => select()} position="right" size={phone ? '100%' : 560} title="Connected tasks">
      <TaskPanel key={id} session={session} id={id} item={params.get('item')} select={select}
        draft={text => { draft(text); select(); }} />
    </Drawer>
  );
}

function TaskPanel({ session, draft, id, item, select }: Props & {
  id: string; item: string | null; select: (task: string, item?: string) => void;
}) {
  const query = useConnected();
  const client = useQueryClient();
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const save = useMutation({
    mutationFn: saveConnected,
    onSuccess: task => {
      client.setQueryData<ConnectedTask[]>(connectedKey, old => [task, ...(old ?? []).filter(t => t.id !== task.id)]);
      void client.invalidateQueries({ queryKey: connectedKey });
    },
  });
  const saveAndOpen = (change: Parameters<typeof saveConnected>[0]) =>
    save.mutate(change, { onSuccess: task => select(task.id) });
  if (query.isPending) return <Skeleton height={120} />;
  if (query.isError) return <Notice status="failed" action={<Button onClick={() => void query.refetch()}>Retry</Button>}>Cannot load tasks.</Notice>;
  const linked = query.data.filter(t => t.sessions.includes(session));
  const others = query.data.filter(t => !t.sessions.includes(session) &&
    `${t.project} ${t.title}`.toLowerCase().includes(search.trim().toLowerCase()));
  const task = linked.find(t => t.id === id);
  const selected = task?.items.find(row => row.ItemId === item);
  const itemId = selected?.ItemId;
  const follow = (text: string) => draft(`Continue task ${id}\n${text}`);
  return (
    <Stack style={{ overflowWrap: 'anywhere' }}>
      {save.isError && <Notice status="failed">Could not save. Check the task and try again.</Notice>}
      {id && <Button variant="subtle" h={44} onClick={() => select('')}>All tasks in this chat</Button>}
      {id && !task && <Notice>Task unavailable or not linked to this chat.</Notice>}
      {task ? (
        <>
          <Text fw={600} fz={18}>{task.title}</Text>
          <Group gap="xs">
            <StatusBadge status={task.status}>{task.status}</StatusBadge>
            <Text size="xs" c="dimmed">{task.kind}</Text><ShortId id={id} />
          </Group>
          {task.delivery && <Text ff="monospace" size="xs">{task.delivery === 'pr' ? `PR target · ${task.repo} → ${task.base}` : task.delivery}</Text>}
          <Button variant="light" h={44} onClick={() => follow('')}>Continue task</Button>
          {item && !selected && <Notice>Item no longer available.</Notice>}
          {task.items.length > 0 && <Section label="Scope" count={task.items.length}>
            <ListGroup>{task.items.map(row => (
              <ListRow key={row.ItemId} title={row.Item} meta={row.Status} selected={row === selected}
                onClick={() => select(id, row.ItemId)} expanded={row === selected && row.Detail} />
            ))}</ListGroup>
          </Section>}
          {itemId && <DevelopmentEvidence task={task} itemId={itemId} />}
          {task.kind === 'research' && <ResearchHistory task={task} onReference={follow} />}
          <Section label="Linked chats">
            <ListGroup>{task.sessions.map((chat, index) => (
              <ListRow key={chat} title={session === chat ? 'This chat' : `Chat ${index + 1}`}
                meta={<span style={{ fontFamily: 'var(--astra-font-mono)' }}>{chat.slice(0, 12)}</span>}
                to={chat === session ? undefined : taskPath(chat, id, itemId)} />
            ))}</ListGroup>
          </Section>
          <Surface>
            <form key={JSON.stringify([task.project, task.status])} onSubmit={e => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const project = String(data.get('project')).trim();
              const status = String(data.get('status'));
              if (project === task.project && status === task.status) return;
              save.mutate({ id, ...(project !== task.project && { project }), ...(status !== task.status && { status }) });
            }}>
              <Stack gap="xs">
                <TextInput label="Project" name="project" defaultValue={task.project} maxLength={256} />
                <NativeSelect label="Status" name="status" defaultValue={task.status}
                  data={['open', 'running', 'blocked', 'review', 'interrupted', 'done']} />
                <Button variant="light" type="submit" h={44} loading={save.isPending}>Save changes</Button>
              </Stack>
            </form>
          </Surface>
        </>
      ) : (
        <>
          <Section label="This chat" count={linked.length}>
            {linked.length ? <ListGroup>{linked.map(t => <ListRow key={t.id} title={t.title}
              meta={[t.project, t.status].filter(Boolean).join(' · ')} onClick={() => select(t.id)} />)}</ListGroup>
              : <Text size="sm" c="dimmed">Create a task or link this chat to existing work.</Text>}
          </Section>
          <Section label="New task">
            <Surface>
              <Stack gap="xs">
                <TextInput label="Task title" maxLength={256} value={title} onChange={e => setTitle(e.currentTarget.value)} />
                <TextInput label="Project" maxLength={256} value={project} onChange={e => setProject(e.currentTarget.value)} />
                <Button variant="light" h={44} disabled={!title.trim()} loading={save.isPending}
                  onClick={() => saveAndOpen({ session, title: title.trim(), project: project.trim() })}>Create task</Button>
              </Stack>
            </Surface>
          </Section>
          {query.data.length > linked.length && <Section label="Link existing task">
            <TextInput aria-label="Find task" placeholder="Search tasks or projects" value={search} onChange={e => setSearch(e.currentTarget.value)} />
            <ListGroup>{others.slice(0, 30).map(t => <ListRow key={t.id} title={t.title} meta={t.project || t.kind}
              trailing={<Button h={44} variant="subtle" disabled={save.isPending} onClick={() => saveAndOpen({ id: t.id, session })}>Link this chat</Button>} />)}</ListGroup>
            {!others.length && <Text size="sm">No matching tasks.</Text>}
          </Section>}
        </>
      )}
    </Stack>
  );
}
