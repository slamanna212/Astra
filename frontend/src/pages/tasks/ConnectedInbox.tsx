import { Button, Group, Skeleton } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { taskPath, useConnected, type ConnectedTask } from '../../api/connected';
import { ListGroup, ListRow, Notice, Section, StatusIcon, StepProgress } from '../../components/ui';
import { formatRelativeTime } from '../../lib/format';
import { attentionReason, itemCounts, itemStatus, kindLabel, taskStatus } from '../chats/workspace/taskStatus';

const chevron = <IconChevronRight size={16} color="var(--astra-text-dim)" aria-hidden />;

function trailing(task: ConnectedTask) {
  const counts = itemCounts(task);
  return (
    <Group gap="md" wrap="nowrap">
      {counts ? <StepProgress variant="mini" counts={counts} /> : <span>{formatRelativeTime(task.updated)}</span>}
      {chevron}
    </Group>
  );
}

/**
 * Connected tasks on the Task center: what needs the user, then tasks grouped by project.
 * `part` lets the page place the two halves around its live sections.
 */
export function ConnectedInbox({ part }: { part?: 'attention' | 'projects' }) {
  const query = useConnected();
  if (query.isPending) return part === 'projects' ? null : <Skeleton height={52} />;
  if (query.isError) {
    if (part === 'projects') return null;
    return (
      <Notice status="failed" action={<Button size="xs" variant="subtle" color="red" onClick={() => void query.refetch()}>Retry</Button>}>
        Couldn't load connected tasks.
      </Notice>
    );
  }
  const projects = new Map<string, ConnectedTask[]>();
  const attention: ReactNode[] = [];
  for (const task of query.data) {
    const session = task.sessions[0];
    if (!session) continue;
    projects.set(task.project, [...(projects.get(task.project) ?? []), task]);
    const outcome = task.outcome || task.status;
    if (outcome === 'done') continue;
    const flagged = task.items.filter(attentionReason);
    for (const item of flagged) {
      const state = itemStatus(item);
      attention.push(
        <ListRow key={`${task.id}:${item.ItemId}`} icon={<StatusIcon status="waiting" label={state.label} />} title={item.Item}
          meta={[state.label, task.title, task.stop].filter(Boolean).join(' · ')} trailing={chevron} to={taskPath(session, task.id, item.ItemId)} />,
      );
    }
    const attentionState = task.status === 'blocked' ? task.status : outcome;
    if (!flagged.length && ['review', 'needs_review', 'blocked'].includes(attentionState)) {
      const status = taskStatus(attentionState);
      attention.push(
        <ListRow key={task.id} icon={<StatusIcon status={status.status} label={status.label} />} title={task.title}
          meta={[status.label, task.stop, task.project].filter(Boolean).join(' · ')} trailing={chevron} to={taskPath(session, task.id)} />,
      );
    }
  }
  const named = [...projects].sort(([a], [b]) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b));
  return (
    <>
      {part !== 'projects' && attention.length > 0 && (
        <Section label="Needs attention" count={attention.length}>
          <ListGroup label="Needs attention">{attention}</ListGroup>
        </Section>
      )}
      {part !== 'attention' && named.map(([project, tasks]) => (
        <Section key={project} label={project || 'No project'} count={tasks.length}>
          <ListGroup label={project || 'No project'}>
            {tasks.map(task => {
              const status = taskStatus(task.outcome || task.status);
              const chats = task.sessions.length;
              return (
                <ListRow key={task.id} icon={<StatusIcon status={status.status} label={status.label} />} title={task.title}
                  dimmed={(task.outcome || task.status) === 'done'} to={taskPath(task.sessions[0]!, task.id)} trailing={trailing(task)}
                  meta={`${kindLabel(task.kind)} · ${status.label}${task.stop ? ` · ${task.stop}` : ''} · ${chats} ${chats === 1 ? 'chat' : 'chats'}`} />
              );
            })}
          </ListGroup>
        </Section>
      ))}
    </>
  );
}
