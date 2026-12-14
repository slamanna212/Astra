import { ActionIcon, Group, Progress, Stack, Text } from '@mantine/core';
import { IconChevronUp } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import { StatusIcon } from './StatusIcon';
import classes from './ui.module.css';
import { SEGMENT_LIMIT, type StepCounts, type StepState } from './stepCounts';

export type { StepCounts, StepState } from './stepCounts';

const SEG_COLOR: Record<StepState, string> = {
  done: 'var(--astra-ok)',
  running: 'var(--astra-primary)',
  failed: 'var(--astra-danger)',
  pending: 'var(--astra-graphite-5)',
};

function orderedStates(counts: StepCounts, states?: StepState[]): StepState[] {
  if (states) return states;
  const pending = Math.max(0, counts.total - counts.done - counts.running - counts.failed);
  return [
    ...Array<StepState>(counts.done).fill('done'),
    ...Array<StepState>(counts.failed).fill('failed'),
    ...Array<StepState>(counts.running).fill('running'),
    ...Array<StepState>(pending).fill('pending'),
  ];
}

/** Above this many segments the bar packs tighter, so it fits narrow phone layouts. */
const DENSE_FROM = 12;

/** The bar alone: segmented at ≤ 24 steps, proportional sections above (DESIGN.md §6.7). */
export function StepBar({ counts, states, width }: { counts: StepCounts; states?: StepState[]; width?: number | string }) {
  const total = Math.max(counts.total, 1);
  if (counts.total <= SEGMENT_LIMIT) {
    const list = orderedStates(counts, states);
    return (
      <div className={classes.segments} data-dense={counts.total > DENSE_FROM || undefined} style={{ width }} aria-hidden>
        {list.map((state, index) => (
          <span key={index} className={classes.segment} data-state={state} style={{ '--seg-color': SEG_COLOR[state] } as CSSProperties} />
        ))}
      </div>
    );
  }
  const pending = Math.max(0, counts.total - counts.done - counts.running - counts.failed);
  const pct = (n: number) => (n / total) * 100;
  const minWidth = (n: number) => (n > 0 ? { minWidth: 3 } : undefined);
  return (
    <Progress.Root size={4} radius={2} style={{ width }} aria-hidden bg="transparent">
      <Progress.Section value={pct(counts.done)} color="green" />
      <Progress.Section value={pct(counts.failed)} color="red" style={minWidth(counts.failed)} />
      <Progress.Section value={pct(counts.running)} color="teal" style={minWidth(counts.running)} />
      <Progress.Section value={pct(pending)} color="graphite.5" />
    </Progress.Root>
  );
}

/** `8 of 11` with mono numbers. The denominator fades in when it grows (keyed on the value). */
export function StepCount({ counts, compact = false }: { counts: StepCounts; compact?: boolean }) {
  return (
    <span className={classes.count}>
      {counts.done}
      <span className={classes.countOf}>{compact ? '/' : ' of '}</span>
      <span key={counts.total} className={classes.total}>{counts.total}</span>
    </span>
  );
}

function Extras({ counts }: { counts: StepCounts }) {
  const parts: ReactNode[] = [];
  if (counts.running > 0) parts.push(<Text key="r" span size="xs" c="teal">{counts.running} running</Text>);
  if (counts.failed > 0) parts.push(<Text key="f" span size="xs" c="red">{counts.failed} failed</Text>);
  if (!parts.length) return null;
  return (
    <Text span size="xs" c="dimmed">
      {parts.flatMap((part, index) => (index ? [' · ', part] : [part]))}
    </Text>
  );
}

export type StepProgressVariant = 'inline' | 'dock' | 'mini' | 'bar';

/**
 * "X of Y steps" (DESIGN.md §5.1).
 * - inline: title + count + bar, inside the live turn.
 * - dock: 36px strip pinned above the composer while running, chevron scrolls to the activity.
 * - mini: 48px bar + `8/11` for list rows.
 * - bar: count + bar, for step-card headers and task rows.
 */
export function StepProgress({
  counts,
  states,
  variant = 'inline',
  title,
  elapsed,
  onJump,
  barWidth,
}: {
  counts: StepCounts;
  states?: StepState[];
  variant?: StepProgressVariant;
  title?: ReactNode;
  /** Mono elapsed time shown on the dock's right. */
  elapsed?: ReactNode;
  /** Dock chevron: scroll to the activity. */
  onJump?: () => void;
  barWidth?: number | string;
}) {
  const label = `${counts.done} of ${counts.total} steps${counts.running ? `, ${counts.running} running` : ''}${counts.failed ? `, ${counts.failed} failed` : ''}`;
  if (variant === 'mini') {
    return (
      <span className={classes.mini} role="img" aria-label={label}>
        <span className={classes.miniBar}><StepBar counts={counts} states={states} /></span>
        <StepCount counts={counts} compact />
      </span>
    );
  }
  if (variant === 'bar') {
    return (
      <Stack gap={6} aria-label={label} w={barWidth ?? 220}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <StepCount counts={counts} />
          <Extras counts={counts} />
        </Group>
        <StepBar counts={counts} states={states} />
      </Stack>
    );
  }
  if (variant === 'dock') {
    return (
      <div className={classes.dock} role="status" aria-label={label}>
        <StatusIcon status={counts.running ? 'running' : 'completed'} />
        <StepCount counts={counts} />
        <span className={classes.dockBar}><StepBar counts={counts} states={states} /></span>
        {(counts.running > 0 || counts.failed > 0) && <Extras counts={counts} />}
        {elapsed && <Text span size="xs" ff="monospace" c="dimmed">{elapsed}</Text>}
        {onJump && (
          <ActionIcon variant="subtle" color="gray" size={24} aria-label="Show activity" onClick={onJump}>
            <IconChevronUp size={14} />
          </ActionIcon>
        )}
      </div>
    );
  }
  return (
    <div className={classes.inline} aria-label="Task progress">
      <Group justify="space-between" gap="xs" wrap="nowrap" mb={8}>
        {title ? <Text size="sm" fw={600} truncate>{title}</Text> : <span />}
        <StepCount counts={counts} />
      </Group>
      <StepBar counts={counts} states={states} />
      <Text size="xs" c="dimmed" mt={6}>
        {counts.done} of {counts.total} steps
        {counts.running > 0 && <> · <Text span size="xs" c="teal">{counts.running} running</Text></>}
        {counts.failed > 0 && <> · <Text span size="xs" c="red">{counts.failed} failed</Text></>}
      </Text>
    </div>
  );
}
