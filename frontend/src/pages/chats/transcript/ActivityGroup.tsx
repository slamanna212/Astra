import { Collapse, Text, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { IconAlertTriangle, IconBulb, IconCheck, IconChevronDown, IconChevronRight, IconPlus, IconX } from '@tabler/icons-react';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { ChildSession } from '../../../api/types';
import { StepBar, StepCount } from '../../../components/ui/StepProgress';
import type { StepCounts, StepState } from '../../../components/ui/stepCounts';
import { useNow } from '../../../hooks/useNow';
import { useRememberedDisclosure } from '../../../lib/disclosureMemory';
import {
  errorWord,
  firstLine,
  formatToolDuration,
  shortTarget,
  stepName,
  summarizeToolNames,
  toolArgumentPreview,
  toolCategory,
  toolTitle,
} from '../../../lib/toolDisplay';
import { effectiveStatus, type ActivityBlock, type NoticeItem, type ThoughtItem, type ToolItem, type ToolStatus } from '../../../lib/turnBlocks';
import { ResearchPipeline } from './ResearchPipeline';
import { ToolResultView } from './ToolResultView';
import classes from './Transcript.module.css';

/** The card shows this many rows; earlier ones fold into "+N earlier steps" (DESIGN.md §6.2). */
export const VISIBLE_ROWS = 6;

export type StepCardMode = 'standard' | 'diagnostic';

/** Screen readers get status as words; on screen it lives on the icon only. */
const STATUS_LABEL: Record<ToolStatus, string> = {
  running: 'Running',
  done: 'Done',
  error: 'Failed',
  pending: 'No result',
};

const STEP_STATE: Record<ToolStatus, StepState> = { running: 'running', done: 'done', error: 'failed', pending: 'pending' };

// Rows already shown once. Virtualization remounts rows as they scroll back into view, and only a
// row appearing for the first time while the turn runs should animate in.
const seenRows = new Set<string>();
// When each running call was first seen, so its elapsed time survives a remount.
const runningSince = new Map<string, number>();

function useEntering(key: string, live: boolean): boolean {
  const [entering] = useState(() => live && !seenRows.has(key));
  seenRows.add(key);
  return entering;
}

function LiveElapsed({ itemKey }: { itemKey: string }) {
  const now = useNow(100);
  const [since] = useState(() => {
    const known = runningSince.get(itemKey);
    if (known !== undefined) return known;
    const started = Date.now();
    runningSince.set(itemKey, started);
    return started;
  });
  return <span className={classes.stepDuration} data-running>{(Math.max(0, now - since) / 1000).toFixed(1)}s</span>;
}

/** Status on the icon only: green check, red ×, teal dot for running, hollow for no result. */
function StepGlyph({ status }: { status: ToolStatus | 'thought' }) {
  if (status === 'thought') return <span className={classes.stepGlyph} data-status="thought"><IconBulb size={13} stroke={1.8} /></span>;
  return (
    <span className={classes.stepGlyph} data-status={status} aria-hidden>
      {status === 'done' && <IconCheck size={13} stroke={2.2} />}
      {status === 'error' && <IconX size={13} stroke={2.2} />}
      {status === 'running' && <span className={`${classes.stepDot} astraPulse`} />}
      {status === 'pending' && <span className={classes.stepHollow} />}
    </span>
  );
}

/** One tool call: status icon · tool name · target · duration (or the error word). Opens to its detail. */
export const ToolRow = memo(function ToolRow({
  item,
  status,
  childSessions,
  live = false,
  detailOpen = false,
}: {
  item: ToolItem;
  status: ToolStatus;
  childSessions: ChildSession[];
  live?: boolean;
  /** Diagnostic mode: ARGS and RESULT shown without a click. */
  detailOpen?: boolean;
}) {
  const [open, toggle] = useRememberedDisclosure(`tool:${item.key}`, detailOpen);
  const entering = useEntering(`tool:${item.key}`, live);
  const running = status === 'running';
  const target = shortTarget(item);
  const full = item.preview || toolArgumentPreview(item.arguments);
  const duration = formatToolDuration(item.duration);
  const runningChildren = item.subagents.filter((agent) => agent.status === 'running').length;
  if (!running) runningSince.delete(item.key);
  return (
    <div className={classes.stepRow} data-status={status} data-opened={open || undefined} data-entering={entering || undefined}>
      <UnstyledButton
        className={classes.stepRowButton}
        aria-expanded={open}
        title={item.name ?? undefined}
        onClick={(event) => { event.stopPropagation(); toggle(); }}
      >
        <StepGlyph status={status} />
        <span className={classes.stepName}>
          <VisuallyHidden>{toolTitle(item.name, running)} </VisuallyHidden>
          {stepName(item.name)}
        </span>
        <span className={classes.stepTarget} title={full}>
          {target}
          {item.subagents.length > 0 && (
            <span className={classes.stepAside}>
              {' '}· {runningChildren ? `${runningChildren} running` : `${item.subagents.length} agent${item.subagents.length === 1 ? '' : 's'}`}
            </span>
          )}
        </span>
        <span className={classes.stepMeta}>
          {item.risk && (
            <Tooltip label="Hermes flagged this tool output as potentially risky" withArrow>
              <IconAlertTriangle size={13} className={classes.warn} aria-label="Flagged as risky" />
            </Tooltip>
          )}
          {running
            ? <LiveElapsed itemKey={item.key} />
            : status === 'error'
              ? <span className={classes.stepError}>{errorWord(item.result)}</span>
              : duration && <span className={classes.stepDuration}>{duration}</span>}
          <VisuallyHidden>{STATUS_LABEL[status]}</VisuallyHidden>
        </span>
      </UnstyledButton>
      <Collapse expanded={open}>
        <div className={classes.stepDetail}>{open && <ToolResultView item={item} childSessions={childSessions} />}</div>
      </Collapse>
    </div>
  );
});

export function ThoughtRow({ item, live = false }: { item: ThoughtItem; live?: boolean }) {
  const [open, toggle] = useRememberedDisclosure(`thought:${item.key}`, false);
  const entering = useEntering(`thought:${item.key}`, live);
  return (
    <div className={classes.stepRow} data-kind="thought" data-opened={open || undefined} data-entering={entering || undefined}>
      <UnstyledButton
        className={classes.stepRowButton}
        aria-expanded={open}
        aria-label="Thought"
        onClick={(event) => { event.stopPropagation(); toggle(); }}
      >
        <StepGlyph status="thought" />
        <span className={classes.stepName} data-dim>Thought</span>
        <span className={classes.stepTarget} data-sans>{!open && firstLine(item.text)}</span>
        <span className={classes.stepMeta} />
      </UnstyledButton>
      <Collapse expanded={open}>
        {open && <Text size="sm" className={classes.thoughtBody}>{item.text}</Text>}
      </Collapse>
    </div>
  );
}

/** Consecutive calls to the same tool: `read_file ×63 · 14s`, `· 2 failed` in danger. */
function RunRow({ items, pendingIsRunning, childSessions, detailOpen }: {
  items: ToolItem[];
  pendingIsRunning: boolean;
  childSessions: ChildSession[];
  detailOpen: boolean;
}) {
  const first = items[0]!;
  const [open, toggle] = useRememberedDisclosure(`run:${first.key}`, false);
  const statuses = items.map((item) => effectiveStatus(item, pendingIsRunning));
  const failed = statuses.filter((status) => status === 'error').length;
  const running = statuses.includes('running');
  const total = items.reduce((sum, item) => sum + (item.duration ?? 0), 0);
  const status: ToolStatus = running ? 'running' : failed === items.length ? 'error' : statuses.every((s) => s === 'pending') ? 'pending' : 'done';
  return (
    <div className={classes.stepRow} data-status={status} data-opened={open || undefined}>
      <UnstyledButton className={classes.stepRowButton} aria-expanded={open} onClick={(event) => { event.stopPropagation(); toggle(); }}>
        <StepGlyph status={status} />
        <span className={classes.stepName}>
          <VisuallyHidden>{toolTitle(first.name, running)} </VisuallyHidden>
          {stepName(first.name)}
        </span>
        <span className={classes.stepTarget}>
          ×{items.length}
          {failed > 0 && <span className={classes.stepError}> · {failed} failed</span>}
        </span>
        <span className={classes.stepMeta}>
          <span className={classes.stepDuration} data-running={running || undefined}>{formatToolDuration(total) ?? ''}</span>
        </span>
      </UnstyledButton>
      <Collapse expanded={open}>
        {open && (
          <div className={classes.runChildren}>
            {items.map((item, index) => (
              <ToolRow key={item.key} item={item} status={statuses[index]!} childSessions={childSessions} live={pendingIsRunning} detailOpen={detailOpen} />
            ))}
          </div>
        )}
      </Collapse>
    </div>
  );
}

/** A notice such as "Memory updated": a sand card whose body is clamped to a few lines. */
function NoticeCard({ item, live }: { item: NoticeItem; live: boolean }) {
  const entering = useEntering(`notice:${item.key}`, live);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && !expanded) setOverflows(el.scrollHeight - el.clientHeight > 1);
  }, [item.detail, expanded]);
  return (
    <div className={classes.noticeCard} data-entering={entering || undefined}>
      <div className={classes.noticeLabel}>{item.label}</div>
      {item.detail && (
        <>
          <div ref={bodyRef} className={classes.noticeBody} data-clamped={expanded ? undefined : true}>
            {item.detail}
          </div>
          {(overflows || expanded) && (
            <UnstyledButton
              className={classes.noticeMore}
              onClick={(event) => { event.stopPropagation(); setExpanded((value) => !value); }}
            >
              {expanded ? 'Show less' : 'Show more'}
            </UnstyledButton>
          )}
        </>
      )}
    </div>
  );
}

type Row =
  | { kind: 'tool'; key: string; item: ToolItem }
  | { kind: 'run'; key: string; items: ToolItem[] }
  | { kind: 'thought'; key: string; item: ThoughtItem };

/**
 * Thoughts and tool calls in order, with consecutive calls to one tool folded into a run.
 * Command tools (terminal, execute_code, …) never fold: each call keeps its own row so its
 * target preview (the command) stays readable (DESIGN.md §6.2).
 */
function buildRows(block: ActivityBlock): Row[] {
  const rows: Row[] = [];
  for (const item of block.items) {
    if (item.kind === 'notice') continue;
    if (item.kind === 'thought') {
      rows.push({ kind: 'thought', key: item.key, item });
      continue;
    }
    if (toolCategory(item.name) === 'command') {
      rows.push({ kind: 'tool', key: item.key, item });
      continue;
    }
    const last = rows[rows.length - 1];
    if (last?.kind === 'tool' && last.item.name === item.name) {
      rows[rows.length - 1] = { kind: 'run', key: last.key, items: [last.item, item] };
    } else if (last?.kind === 'run' && last.items[0]!.name === item.name) {
      last.items.push(item);
    } else {
      rows.push({ kind: 'tool', key: item.key, item });
    }
  }
  return rows;
}

/** Step counts for an activity group's tool calls. */
function groupCounts(block: ActivityBlock, pendingIsRunning: boolean): { counts: StepCounts; states: StepState[]; seconds: number } {
  const tools = block.items.filter((item): item is ToolItem => item.kind === 'tool');
  const states = tools.map((item) => STEP_STATE[effectiveStatus(item, pendingIsRunning)]);
  return {
    states,
    counts: {
      done: states.filter((s) => s === 'done').length,
      running: states.filter((s) => s === 'running').length,
      failed: states.filter((s) => s === 'failed').length,
      total: states.length,
    },
    seconds: tools.reduce((sum, item) => sum + (item.duration ?? 0), 0),
  };
}

function groupTitle(tools: ToolItem[], pendingIsRunning: boolean): string {
  const runningTool = [...tools].reverse().find((item) => effectiveStatus(item, pendingIsRunning) === 'running');
  if (runningTool) return toolTitle(runningTool.name, true);
  return summarizeToolNames(tools.map((item) => item.name));
}

function RowView({ row, pendingIsRunning, childSessions, detailOpen }: {
  row: Row;
  pendingIsRunning: boolean;
  childSessions: ChildSession[];
  detailOpen: boolean;
}) {
  if (row.kind === 'thought') return <ThoughtRow item={row.item} live={pendingIsRunning} />;
  if (row.kind === 'run') return <RunRow items={row.items} pendingIsRunning={pendingIsRunning} childSessions={childSessions} detailOpen={detailOpen} />;
  return (
    <ToolRow
      item={row.item}
      status={effectiveStatus(row.item, pendingIsRunning)}
      childSessions={childSessions}
      live={pendingIsRunning}
      detailOpen={detailOpen}
    />
  );
}

/**
 * One step card per activity group (DESIGN.md §6.2): a header with status, title, `X of Y` and
 * the step bar, then tool rows. Live groups and the newest turn's groups start open and stay open
 * (never auto-collapsed); older saved groups load as one line in Standard (failed rows stay
 * visible) and open fully in Diagnostic.
 */
export const ActivityGroup = memo(function ActivityGroup({
  block,
  pendingIsRunning,
  childSessions,
  mode = 'standard',
  latestTurn = false,
}: {
  block: ActivityBlock;
  /** Calls without a result are still executing (the newest turn while a turn runs). */
  pendingIsRunning: boolean;
  childSessions: ChildSession[];
  mode?: StepCardMode;
  /** Groups of the newest turn start open, so the live card doesn't collapse when history takes over. */
  latestTurn?: boolean;
}) {
  const tools = block.items.filter((item): item is ToolItem => item.kind === 'tool');
  const notices = block.items.filter((item): item is NoticeItem => item.kind === 'notice');
  const rows = buildRows(block);
  const { counts, states, seconds } = groupCounts(block, pendingIsRunning);
  const live = counts.running > 0 || (pendingIsRunning && counts.total > counts.done + counts.failed);
  const diagnostic = mode === 'diagnostic';
  const [open, toggle] = useRememberedDisclosure(`group:${block.key}:${mode}`, live || diagnostic || latestTurn, true);
  const [showAll, setShowAll] = useState(false);
  const noticeCards = notices.map((item) => <NoticeCard key={item.key} item={item} live={pendingIsRunning} />);

  if (!rows.length) return noticeCards.length ? <div className={classes.activityStack}>{noticeCards}</div> : null;

  // Thoughts alone: no step header, just the rows.
  if (!tools.length) {
    return (
      <div className={classes.activityStack}>
        <div className={classes.stepCard}>
          {rows.map((row) => <RowView key={row.key} row={row} pendingIsRunning={pendingIsRunning} childSessions={childSessions} detailOpen={false} />)}
        </div>
        {noticeCards}
      </div>
    );
  }

  const expanded = open || live;
  const hidden = diagnostic || showAll ? 0 : Math.max(0, rows.length - VISIBLE_ROWS);
  const visible = rows.slice(hidden);
  const failedRows = rows.filter((row) => row.kind !== 'thought' && (row.kind === 'tool'
    ? effectiveStatus(row.item, pendingIsRunning) === 'error'
    : row.items.some((item) => effectiveStatus(item, pendingIsRunning) === 'error')));
  const headerStatus = counts.running > 0 || live ? 'running' : counts.failed === counts.total ? 'error' : 'done';
  const names = [...new Set(tools.map((item) => stepName(item.name)))];

  return (
    <div className={classes.activityStack}>
      <div className={classes.stepCard} data-open={expanded || undefined} aria-label="Tool steps">
        {expanded ? (
          live ? (
            <div className={classes.stepHeader} data-static>
              <StepGlyph status={headerStatus} />
              <span className={`${classes.stepTitle} ${classes.shimmer}`}>{groupTitle(tools, pendingIsRunning)}</span>
              <StepCount counts={counts} />
              <span className={classes.stepHeaderBar}><StepBar counts={counts} states={states} /></span>
            </div>
          ) : (
            <UnstyledButton
              className={classes.stepHeader}
              aria-expanded
              onClick={(event) => { event.stopPropagation(); toggle(); }}
            >
              <StepGlyph status={headerStatus} />
              <span className={classes.stepTitle}>{groupTitle(tools, pendingIsRunning)}</span>
              <StepCount counts={counts} />
              <span className={classes.stepHeaderBar}><StepBar counts={counts} states={states} /></span>
              <IconChevronDown size={14} className={classes.stepChevron} data-opened />
            </UnstyledButton>
          )
        ) : (
          <UnstyledButton
            className={classes.stepSummary}
            aria-expanded={false}
            onClick={(event) => { event.stopPropagation(); toggle(); }}
          >
            <StepGlyph status={headerStatus} />
            <VisuallyHidden>{groupTitle(tools, pendingIsRunning)}: </VisuallyHidden>
            <span className={classes.stepSummaryCount}>{counts.total} step{counts.total === 1 ? '' : 's'}</span>
            <span className={classes.stepSummaryNames}>{names.join(', ')}</span>
            {counts.failed > 0 && <span className={classes.stepError}>{counts.failed} failed</span>}
            {seconds > 0 && <span className={classes.stepDuration}>{formatToolDuration(seconds)}</span>}
            <IconChevronRight size={14} className={classes.stepChevron} />
          </UnstyledButton>
        )}
        <ResearchPipeline block={block} />
        {expanded && hidden > 0 && (
          <UnstyledButton className={classes.stepEarlier} onClick={(event) => { event.stopPropagation(); setShowAll(true); }}>
            <IconPlus size={12} /> {hidden} earlier step{hidden === 1 ? '' : 's'}
          </UnstyledButton>
        )}
        {expanded
          ? visible.map((row) => <RowView key={row.key} row={row} pendingIsRunning={pendingIsRunning} childSessions={childSessions} detailOpen={diagnostic} />)
          : failedRows.map((row) => <RowView key={row.key} row={row} pendingIsRunning={pendingIsRunning} childSessions={childSessions} detailOpen={false} />)}
      </div>
      {noticeCards}
    </div>
  );
});

/** Clean mode: one summary line for the group (`11 steps · 1 failed · 12.4s ›`) that opens the card. */
export function CleanSummary({ block, pendingIsRunning, childSessions }: {
  block: ActivityBlock;
  pendingIsRunning: boolean;
  childSessions: ChildSession[];
}) {
  const [open, toggle] = useRememberedDisclosure(`clean:${block.key}`, false);
  const { counts, seconds } = groupCounts(block, pendingIsRunning);
  if (!counts.total) return null;
  if (open) {
    return (
      <div>
        <ActivityGroup block={block} pendingIsRunning={pendingIsRunning} childSessions={childSessions} mode="standard" />
        <UnstyledButton className={classes.cleanLine} onClick={toggle} aria-expanded>
          Hide steps
        </UnstyledButton>
      </div>
    );
  }
  const running = counts.running > 0;
  return (
    <UnstyledButton className={classes.cleanLine} onClick={toggle} aria-expanded={false} aria-label={`${counts.total} steps, show details`}>
      <StepGlyph status={running ? 'running' : counts.failed === counts.total ? 'error' : 'done'} />
      <span>{counts.total} step{counts.total === 1 ? '' : 's'}</span>
      {counts.failed > 0 && <span className={classes.stepError}>· {counts.failed} failed</span>}
      {seconds > 0 && <span className={classes.stepDuration}>· {formatToolDuration(seconds)}</span>}
      <IconChevronRight size={12} />
    </UnstyledButton>
  );
}
