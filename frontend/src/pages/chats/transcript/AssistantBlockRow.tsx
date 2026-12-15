import { Badge, Box, Group } from '@mantine/core';
import { memo, useState, type ReactNode } from 'react';
import type { ReasoningEffort } from '../../../api/chat';
import type { ChildSession, Message } from '../../../api/types';
import { BrandMark } from '../../../components/BrandMark';
import { Markdown } from '../../../components/Markdown';
import { StreamingMarkdown } from '../../../components/StreamingMarkdown';
import type { ActivityDisplayMode } from '../../../lib/uiPreferences';
import type { BlockEntry, TurnBlock } from '../../../lib/turnBlocks';
import { SubagentList } from './SubagentCard';
import { TurnChoices, WorkspaceResults } from '../workspace/Workspace';
import { ActivityGroup, CleanSummary } from './ActivityGroup';
import { ContentParts } from './ContentParts';
import { ThinkingBlock } from './LiveBits';
import { MessageActions } from './MessageActions';
import classes from './Transcript.module.css';

export interface BlockContext {
  sessionId: string;
  childSessions: ChildSession[];
  activityDisplayMode: ActivityDisplayMode;
}

/** One block of an assistant turn, identical whether it came from the stream or saved history. */
const SavedMarkdown = memo(function SavedMarkdown({ text, sessionId }: { text: string; sessionId: string }) {
  return <Markdown sessionId={sessionId}>{text}</Markdown>;
});

export function BlockView({
  block,
  context,
  pendingIsRunning,
  streaming = false,
  latestTurn = false,
}: {
  block: TurnBlock;
  context: BlockContext;
  pendingIsRunning: boolean;
  /** The text block the model is still writing: re-parse only its last block, with a caret. */
  streaming?: boolean;
  /** The block belongs to the newest turn (its step cards start open). */
  latestTurn?: boolean;
}) {
  if (block.kind === 'text') {
    if (streaming) return <StreamingMarkdown text={block.text} sessionId={context.sessionId} />;
    return <SavedMarkdown sessionId={context.sessionId} text={block.text} />;
  }
  if (block.kind === 'parts') return <ContentParts parts={block.parts} />;
  const children = block.kind === 'activity' && <>
    {block.items.map(item => item.kind === 'tool' && item.name === 'delegate_task' && <SubagentList key={item.key} item={item} childSessions={context.childSessions} />)}
    <WorkspaceResults block={block} />
  </>;
  if (context.activityDisplayMode === 'clean') {
    if (block.kind === 'thinking') return null;
    return <><CleanSummary block={block} pendingIsRunning={pendingIsRunning} childSessions={context.childSessions} />{children}</>;
  }
  if (block.kind === 'thinking') return <ThinkingBlock text={block.text} thoughtKey={block.thoughtKey} />;
  return (
    <>
      <ActivityGroup
        block={block}
        pendingIsRunning={pendingIsRunning}
        childSessions={context.childSessions}
        mode={context.activityDisplayMode === 'diagnostic' ? 'diagnostic' : 'standard'}
        latestTurn={latestTurn}
      />
      {children}
    </>
  );
}

const ENDINGS: Record<string, { label: string; color: string }> = {
  length: { label: 'Cut off at the output limit', color: 'sand' },
  max_tokens: { label: 'Cut off at the output limit', color: 'sand' },
  content_filter: { label: 'Stopped by a content filter', color: 'red' },
  interrupted: { label: 'Stopped', color: 'graphite' },
  cancelled: { label: 'Stopped', color: 'graphite' },
  canceled: { label: 'Stopped', color: 'graphite' },
  error: { label: 'Ended with an error', color: 'red' },
};

/** A turn that did not end normally says so where the reader's eye lands: at its end. */
export function TurnEnding({ finishReason }: { finishReason: string | null }) {
  const ending = finishReason ? ENDINGS[finishReason] : undefined;
  if (!ending) return null;
  return <Badge size="sm" variant="light" color={ending.color} radius="sm" className={classes.endChip}>{ending.label}</Badge>;
}

/** Avatar gutter + content column shared by saved blocks and the live turn. */
export function AssistantFrame({ avatar, children }: { avatar: boolean; children: ReactNode }) {
  return (
    <Group align="flex-start" gap={10} wrap="nowrap" className={classes.assistantFrame}>
      <Box className={classes.avatarGutter}>{avatar && <BrandMark size={24} />}</Box>
      <Box className={classes.assistantContent}>{children}</Box>
    </Group>
  );
}

export const AssistantBlockRow = memo(function AssistantBlockRow({
  entry,
  last,
  context,
  highlighted,
  running,
  model,
  provider,
  reasoningEffort,
  sessionTokens,
  sessionCostUsd,
}: {
  entry: BlockEntry;
  /** Overrides `entry.last` while a live turn continues this one. */
  last: boolean;
  context: BlockContext;
  highlighted: boolean;
  running: boolean;
  model?: string | null;
  provider?: string | null;
  reasoningEffort?: ReasoningEffort | null;
  sessionTokens?: number;
  sessionCostUsd?: number | null;
}) {
  const [revealed, setRevealed] = useState(false);
  const actionMessage: Message | null = last ? entry.actionMessage : null;
  return (
    <div
      className={`${classes.messageInteractive} ${highlighted ? classes.highlighted : ''}`}
      data-revealed={revealed || undefined}
      tabIndex={actionMessage ? 0 : undefined}
      onClick={actionMessage ? () => setRevealed((value) => !value) : undefined}
      onKeyDown={actionMessage ? (event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          setRevealed((value) => !value);
        }
      } : undefined}
    >
      <AssistantFrame avatar={entry.first}>
        <BlockView block={entry.block} context={context} pendingIsRunning={running && entry.latestTurn} latestTurn={entry.latestTurn} />
        {/* Next-step choices follow the whole answer; a live continuation renders them instead. */}
        {last && entry.turnActivity && <TurnChoices blocks={entry.turnActivity} />}
        {actionMessage && (
          <>
            <TurnEnding finishReason={actionMessage.finish_reason} />
            <MessageActions
              sessionId={context.sessionId}
              message={actionMessage}
              running={running}
              model={model}
              provider={provider}
              reasoningEffort={reasoningEffort}
              align="left"
              sessionTokens={sessionTokens}
              sessionCostUsd={sessionCostUsd}
            />
          </>
        )}
      </AssistantFrame>
    </div>
  );
});
