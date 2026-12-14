import { Button, Skeleton, Text } from '@mantine/core';
import { taskPath, useConnected, type ConnectedTask } from '../../api/connected';
import { ListGroup, ListRow, Notice, Section, StatusIcon } from '../../components/ui';

export function ConnectedInbox() {
  const query = useConnected();
  if (query.isPending) return <Skeleton height={64} />;
  if (query.isError) return <Notice status="failed" action={<Button variant="subtle" onClick={() => void query.refetch()}>Retry</Button>}>Couldn't load connected tasks.</Notice>;
  const projects = new Map<string, ConnectedTask[]>();
  const attention = [];
  for (const task of query.data) {
    const session = task.sessions[0];
    if (!session) continue;
    const group = projects.get(task.project) ?? [];
    group.push(task);
    projects.set(task.project, group);
    if (task.status === 'done') continue;
    const blocked = task.items.filter(item => item.Status === 'blocked' || item.Blockers || item.Attention);
    for (const item of blocked) {
      attention.push(<ListRow key={`${task.id}:${item.ItemId}`} title={item.Item} meta={`${item.Attention || 'Blocked'} · ${task.title}`}
        icon={<StatusIcon status="blocked" />} to={taskPath(session, task.id, item.ItemId)} />);
    }
    if (!blocked.length && ['review', 'blocked', 'interrupted'].includes(task.status)) {
      attention.push(<ListRow key={task.id} title={task.title} meta={task.status}
        icon={<StatusIcon status="waiting" />} to={taskPath(session, task.id)} />);
    }
  }
  return (
    <>
      <Section label="Attention inbox" count={attention.length}>
        {attention.length ? <ListGroup>{attention}</ListGroup> : <Text size="sm" c="dimmed">No tasks need attention.</Text>}
      </Section>
      <Section label="Connected tasks" count={query.data.length}>
        {!projects.size && <Text size="sm" c="dimmed">Open Connected tasks in a chat to track work here.</Text>}
        {Array.from(projects, ([project, tasks]) => (
          <Section key={project} label={project || 'No project'} count={tasks.length}>
            <ListGroup>
              {tasks.map(task => <ListRow key={task.id} title={task.title} to={taskPath(task.sessions[0]!, task.id)}
                icon={<StatusIcon status={task.status} />} meta={`${task.kind} · ${task.status} · ${task.sessions.length} ${task.sessions.length === 1 ? 'chat' : 'chats'}`} />)}
            </ListGroup>
          </Section>
        ))}
      </Section>
    </>
  );
}
