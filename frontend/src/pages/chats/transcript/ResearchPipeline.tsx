import { Box } from '@mantine/core';
import { useMemo } from 'react';
import { Notice } from '../../../components/ui/Notice';
import type { ActivityBlock, ToolItem } from '../../../lib/turnBlocks';
import classes from './Transcript.module.css';

interface ResearchResult {
  success?: boolean;
  error?: string;
  metrics?: Record<string, number>;
  sources?: { url?: string; provider?: string }[];
}

function parse(item: ToolItem): ResearchResult | null {
  if (!item.result || item.resultTruncated) return null;
  try {
    const value = JSON.parse(item.result.replace(/^<untrusted_tool_result[^>]*>[\s\S]*?\n\n/, '').replace(/<\/untrusted_tool_result>\s*$/, '')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as ResearchResult : null;
  } catch {
    return null;
  }
}

/**
 * Research turns add a SEARCH · EXTRACT · SYNTHESIZE pipeline under the step card header
 * (DESIGN.md §6.6), from the metrics web_search and web_extract report.
 */
export function ResearchPipeline({ block }: { block: ActivityBlock }) {
  const summary = useMemo(() => {
    const tools = block.items.filter((item): item is ToolItem => item.kind === 'tool' && (item.name === 'web_search' || item.name === 'web_extract'));
    if (!tools.length) return null;
    let found = 0;
    let exa = 0;
    let weak = false;
    let read = 0;
    let rejected = 0;
    let searched = false;
    let extracted = false;
    const urls = new Set<string>();
    let blocked: string | null = null;
    let insufficient: string | null = null;
    for (const item of tools) {
      const result = parse(item);
      if (!result) continue;
      const metrics = result.metrics ?? {};
      if (result.error) {
        if (/blocked|disabled|private/i.test(result.error)) blocked = result.error;
        else if (/insufficient/i.test(result.error)) insufficient = result.error;
      }
      for (const source of result.sources ?? []) if (source.url) urls.add(source.url);
      if (item.name === 'web_search') {
        searched = true;
        found += metrics.usable ?? 0;
        weak ||= Boolean(metrics.weak);
        exa += (result.sources ?? []).filter((source) => source.provider === 'exa').length;
      } else {
        extracted = true;
        read += metrics.usable ?? 0;
        rejected += metrics.rejected ?? 0;
      }
    }
    return { found, exa, weak, read, rejected, searched, extracted, sources: urls.size, blocked, insufficient };
  }, [block]);
  if (!summary) return null;
  return (
    <>
      <div className={classes.pipeline} aria-label="Research pipeline">
        <div className={classes.pipelineStage} data-active={summary.searched || undefined}>
          <div className={classes.pipelineLabel}>1 · Search</div>
          <div className={classes.pipelineValue}>DeGoog · {summary.found} relevant</div>
          {summary.weak && summary.exa > 0 && <div className={classes.pipelineWarn}>Weak, so Exa was added · +{summary.exa}</div>}
        </div>
        <div className={classes.pipelineStage} data-active={summary.extracted || undefined}>
          <div className={classes.pipelineLabel}>2 · Extract</div>
          <div className={classes.pipelineValue}>
            {summary.extracted ? <>Firecrawl · {summary.read}/{summary.read + summary.rejected}</> : 'Not run'}
          </div>
          {summary.rejected > 0 && <div className={classes.pipelineBad}>{summary.rejected} rejected</div>}
        </div>
        <div className={classes.pipelineStage} data-active={summary.sources > 0 || undefined}>
          <div className={classes.pipelineLabel}>3 · Synthesize</div>
          <div className={classes.pipelineValue}>{summary.sources} source{summary.sources === 1 ? '' : 's'}</div>
        </div>
      </div>
      {summary.blocked && (
        <Box px={14} pb={10}><Notice status="waiting" title="Research blocked">{summary.blocked}. Private or work data never goes to search providers.</Notice></Box>
      )}
      {summary.insufficient && (
        <Box px={14} pb={10}><Notice status="failed" title="Not enough evidence">{summary.insufficient}</Notice></Box>
      )}
    </>
  );
}
