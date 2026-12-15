import { Box } from '@mantine/core';
import { useMemo } from 'react';
import { Notice } from '../../../components/ui/Notice';
import type { ActivityBlock, ToolItem } from '../../../lib/turnBlocks';

function errorOf(item: ToolItem): string | null {
  if (!item.result || item.resultTruncated) return null;
  try {
    const value = JSON.parse(item.result.replace(/^<untrusted_tool_result[^>]*>[\s\S]*?\n\n/, '').replace(/<\/untrusted_tool_result>\s*$/, '')) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const error = (value as { error?: unknown }).error;
    return typeof error === 'string' ? error : null;
  } catch {
    return null;
  }
}

/**
 * Research failures the step card must say out loud (DESIGN.md §6.6). Search / extract /
 * synthesize progress lives only in the turn's Research sources card, never here as well.
 */
export function ResearchPipeline({ block }: { block: ActivityBlock }) {
  const summary = useMemo(() => {
    let blocked: string | null = null;
    let insufficient: string | null = null;
    for (const item of block.items) {
      if (item.kind !== 'tool' || (item.name !== 'web_search' && item.name !== 'web_extract')) continue;
      const error = errorOf(item);
      if (!error) continue;
      if (/blocked|disabled|private/i.test(error)) blocked = error;
      else if (/insufficient/i.test(error)) insufficient = error;
    }
    return { blocked, insufficient };
  }, [block]);
  return (
    <>
      {summary.blocked && (
        <Box px={14} pb={10}><Notice status="waiting" title="Research blocked">{summary.blocked}. Private or work data never goes to search providers.</Notice></Box>
      )}
      {summary.insufficient && (
        <Box px={14} pb={10}><Notice status="failed" title="Not enough evidence">{summary.insufficient}</Notice></Box>
      )}
    </>
  );
}
