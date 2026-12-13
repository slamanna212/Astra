import { Button, Text } from '@mantine/core';
import { IconUsersGroup } from '@tabler/icons-react';
import { Link } from 'react-router';
import type { ChildSession } from '../../../api/types';
import { StatusIcon } from '../../../components/ui/StatusIcon';
import { sessionTitle } from '../../../lib/format';
import { formatToolDuration } from '../../../lib/toolDisplay';
import { findDelegatedChildren } from '../../../lib/transcript';
import type { ToolItem } from '../../../lib/turnBlocks';
import { CardFrame } from '../workspace/CardFrame';
import classes from '../workspace/RichCard.module.css';

interface AgentRow {
  key: string;
  status: string;
  goal: string;
  /** Live activity (mono, teal) while running; the summary once done. */
  activity?: string;
  summary?: string;
  meta: string[];
  childId?: string;
}

function AgentRowView({ row }: { row: AgentRow }) {
  return (
    <div className={classes.row} style={{ gridTemplateColumns: '20px minmax(0, 1fr) auto', alignItems: 'start' }} data-status={row.status}>
      <span style={{ paddingTop: 2 }}><StatusIcon status={row.status} /></span>
      <span style={{ minWidth: 0 }}>
        <Text size="sm" fw={500} c="var(--astra-text)" lineClamp={2}>{row.goal}</Text>
        {row.activity && <Text size="xs" ff="monospace" c="var(--astra-primary-text)" truncate="end">{row.activity}</Text>}
        {row.summary && (
          <Text size="xs" c="var(--astra-text-body)" style={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>{row.summary}</Text>
        )}
        {row.meta.length > 0 && <div className={classes.mono}>{row.meta.join(' · ')}</div>}
      </span>
      {row.childId ? (
        <Button
          component={Link}
          to={`/chats/${encodeURIComponent(row.childId)}`}
          size="compact-xs"
          variant="subtle"
          color="gray"
          onClick={(event: React.MouseEvent) => event.stopPropagation()}
        >
          Open
        </Button>
      ) : <span />}
    </div>
  );
}

const DONE = new Set(['completed', 'done', 'success', 'succeeded']);

function goalsFromArguments(args: unknown): string[] {
  let value = args;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return [value as string];
    }
  }
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.tasks)) {
    return record.tasks
      .map((task) => (task && typeof task === 'object' ? (task as Record<string, unknown>).goal : task))
      .filter((goal): goal is string => typeof goal === 'string' && goal.trim() !== '');
  }
  return typeof record.goal === 'string' ? [record.goal] : [];
}

/** Delegated work (DESIGN.md §6.5): one card, a row per subagent, a link into each child chat. */
export function SubagentList({ item, childSessions }: { item: ToolItem; childSessions: ChildSession[] }) {
  if (item.risk) return null;
  const rows = agentRows(item, childSessions);
  if (!rows.length) return null;
  const done = rows.filter((row) => DONE.has(row.status)).length;
  const reported = rows.some((row) => row.summary !== undefined);
  return (
    <CardFrame
      kind="subagents"
      icon={IconUsersGroup}
      title={`Subagents · ${rows.length}`}
      meta={reported ? "Child reports aren't independently verified" : undefined}
      aside={<Text size="xs" ff="monospace" c="dimmed">{done} of {rows.length}</Text>}
      flush
    >
      <div className={classes.list}>
        {rows.map((row) => <AgentRowView key={row.key} row={row} />)}
      </div>
    </CardFrame>
  );
}

function agentRows(item: ToolItem, childSessions: ChildSession[]): AgentRow[] {
  if (item.result && !item.resultTruncated) {
    let parsed: { results?: unknown } | null = null;
    try {
      parsed = JSON.parse(item.result) as { results?: unknown };
    } catch {
      /* Fall back to the live progress events. */
    }
    if (Array.isArray(parsed?.results)) {
      const results = parsed.results.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');
      const tasks = goalsFromArguments(item.arguments);
      if (results.length) {
        return results.slice(0, 10).map((r, i) => {
          const child = childSessions.find((c) => c.id === r.child_session_id || c.id === r.session_id);
          return {
            key: `r${i}`,
            status: String(r.status ?? 'completed'),
            goal: String(r.goal ?? tasks[i] ?? `Agent ${i + 1}`),
            summary: typeof r.summary === 'string' ? r.summary : '',
            meta: [
              typeof r.model === 'string' ? r.model : '',
              typeof r.duration_seconds === 'number' ? `${r.duration_seconds}s` : '',
            ].filter(Boolean),
            childId: child?.id,
          };
        });
      }
    }
  }
  if (item.subagents.length > 0) {
    return item.subagents.map((agent) => ({
      key: agent.id,
      status: agent.status === 'error' ? 'failed' : agent.status === 'done' ? 'completed' : 'running',
      goal: agent.goal,
      activity: agent.status === 'running' ? agent.activity ?? undefined : undefined,
      summary: agent.status !== 'running' ? agent.summary ?? undefined : undefined,
      meta: [
        agent.model ?? '',
        agent.toolCount > 0 ? `${agent.toolCount} tool call${agent.toolCount === 1 ? '' : 's'}` : '',
        formatToolDuration(agent.duration) ?? '',
      ].filter(Boolean),
      childId: agent.childSessionId ?? undefined,
    }));
  }
  const children = item.timestamp !== null ? findDelegatedChildren(childSessions, item.timestamp) : [];
  if (children.length > 0) {
    return children.map((child) => ({
      key: child.id,
      status: 'completed',
      goal: sessionTitle(child),
      meta: child.message_count !== null ? [`${child.message_count} msgs`] : [],
      childId: child.id,
    }));
  }
  return goalsFromArguments(item.arguments).map((goal, index) => ({
    key: `g${index}`,
    status: item.status === 'error' ? 'failed' : item.status === 'done' ? 'completed' : 'queued',
    goal,
    meta: [],
  }));
}
