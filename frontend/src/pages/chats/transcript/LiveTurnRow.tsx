import { Box, Button, Group, Stack, Text } from '@mantine/core';
import { Notice } from '../../../components/ui/Notice';
import { StepProgress } from '../../../components/ui/StepProgress';
import { useMemo, useState, type ReactNode } from 'react';
import { deriveLiveStatus, type LiveTurn } from '../../../lib/liveTurn';
import { buildLiveBlocks, type ActivityBlock, type TurnBlock } from '../../../lib/turnBlocks';
import { AssistantFrame, BlockView, type BlockContext } from './AssistantBlockRow';
import { LiveStatusLine } from './LiveBits';
import classes from './Transcript.module.css';

/** Saved activity that the live turn continues, shown as one group with the live steps. */
function mergeLeading(blocks: TurnBlock[], leading: ActivityBlock | null): TurnBlock[] {
  if (!leading) return blocks;
  const first = blocks[0];
  if (first?.kind === 'activity') {
    return [{ ...leading, items: [...leading.items, ...first.items] }, ...blocks.slice(1)];
  }
  return [leading, ...blocks];
}

/** The inline "X of Y steps" (DESIGN.md §5.1): Clean mode only, where step cards fold to one line. */
function TaskProgress({ blocks, title }: { blocks: TurnBlock[]; title?: string }) {
  const tools = blocks.flatMap((block) => block.kind === 'activity'
    ? block.items.filter((item) => item.kind === 'tool') : []);
  if (!tools.length) return null;
  const done = tools.filter((item) => item.status === 'done').length;
  const failed = tools.filter((item) => item.status === 'error').length;
  const running = tools.length - done - failed;
  return <StepProgress counts={{ done, failed, running, total: tools.length }} title={title} />;
}

export function LiveTurnRow({
  turn,
  context,
  avatar = true,
  leading = null,
  prompts,
  onRetry,
}: {
  turn: LiveTurn;
  context: BlockContext;
  /** False when this turn continues saved blocks that already carry the avatar. */
  avatar?: boolean;
  /** The saved turn's trailing activity group, when the live steps extend it. */
  leading?: ActivityBlock | null;
  /** Questions or approvals Hermes is waiting on, answered in place. */
  prompts?: ReactNode;
  onRetry?: () => void;
}) {
  const liveBlocks = useMemo(() => buildLiveBlocks(turn), [turn]);
  const blocks = useMemo(() => mergeLeading(liveBlocks, leading), [liveBlocks, leading]);
  const status = prompts && turn.state === 'running'
    ? { label: 'Waiting for your answer', tone: 'active' as const }
    : deriveLiveStatus(turn, liveBlocks);
  const active = turn.state === 'running' || turn.state === 'sending' || turn.state === 'reconnecting';
  const lastIndex = blocks.length - 1;
  // The bubble rises in only when it first appears as the message is sent. Returning to a chat
  // mid-turn (or the virtualizer remounting the row) shows it in place.
  const [bubbleEntering] = useState(() => turn.state === 'sending');
  return (
    <Stack gap="sm" aria-label="Current turn">
      {turn.userText !== null && (
        <Group justify="flex-end">
          <Box className={`${classes.userBubble} ${classes.userText}`} data-entering={bubbleEntering || undefined}>{turn.userText}</Box>
        </Group>
      )}
      <AssistantFrame avatar={avatar}>
        <Stack gap={8} aria-label="Current turn activity">
          {blocks.map((block, index) => (
            <BlockView
              key={block.key}
              block={block}
              context={context}
              pendingIsRunning={active}
              streaming={active && index === lastIndex && block.kind === 'text'}
            />
          ))}
          {turn.state === 'failed' && blocks.length === 0 && (
            <Text size="sm" c="dimmed">Response could not be completed.</Text>
          )}
          {context.activityDisplayMode === 'clean' && <TaskProgress blocks={blocks} title={status.label} />}
        {prompts}
          <LiveStatusLine status={status} startedAt={turn.startedAt} />
          {turn.state === 'unreconciled' && onRetry && (
            <Notice status="waiting" action={<Button size="xs" variant="light" color="sand" onClick={onRetry}>Retry</Button>}>
              This reply came from the live stream and isn't confirmed in saved history yet.
            </Notice>
          )}
        </Stack>
      </AssistantFrame>
    </Stack>
  );
}
