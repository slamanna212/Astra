import { ActionIcon } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useMemo } from 'react';
import { StepProgress } from '../../components/ui/StepProgress';
import type { QueuedTurnMessage } from '../../lib/busyTurnQueue';
import { liveStepCounts, type LiveTurn } from '../../lib/liveTurn';
import classes from './ChatComposer.module.css';

/** Scroll the transcript to the live turn's activity. */
function jumpToActivity() {
  const target = document.querySelector('[aria-label="Current turn activity"]');
  target?.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

/**
 * Inside the composer card, above the input (DESIGN.md §6.3): queued messages as chips, then the
 * StepProgress dock, the composer's only running indicator.
 */
export function ComposerTop({ queued, onUnqueue, turn, running, dock }: {
  queued: QueuedTurnMessage[];
  onUnqueue: (id: string) => void;
  turn: LiveTurn | null;
  running: boolean;
  dock: boolean;
}) {
  const counts = useMemo(() => (running && dock ? liveStepCounts(turn) : null), [running, dock, turn]);
  if (!queued.length && !counts) return null;
  return (
    <>
      {queued.map((message) => (
        <div key={message.id} className={classes.queuedChip}>
          <span className={classes.queuedLabel}>QUEUED</span>
          <span className={classes.queuedText}>{message.text}</span>
          <ActionIcon size={22} variant="subtle" color="gray" aria-label="Remove queued message" onClick={() => onUnqueue(message.id)}>
            <IconX size={13} />
          </ActionIcon>
        </div>
      ))}
      {counts && <StepProgress variant="dock" counts={counts} onJump={jumpToActivity} />}
    </>
  );
}
