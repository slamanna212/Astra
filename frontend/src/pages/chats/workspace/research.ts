import type { Root, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import type { Card, Row } from './cards';

const limit = 1000;
const stages = ['Listed', 'Discovered', 'Failed', 'Extracted'];

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 1200) : '';
}

export function sourceUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 1200 || !/^https?:\/\/[^/]/i.test(value) || /[\s\\\p{Cc}\p{Cf}]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function key(url: URL) {
  return url.href.split('#')[0]!;
}

function add(rows: Map<string, Row>, item: unknown, tool?: string, failed = false) {
  if (!object(item)) return;
  const raw = item.url ?? item.URL ?? item.Url;
  const url = sourceUrl(raw);
  if (!url || typeof raw !== 'string') return;
  const id = key(url);
  const previous = rows.get(id);
  if (!previous && rows.size >= limit) return;
  const row: Row = previous ?? { url: raw, Stage: 'Listed' };
  const title = text(item.title ?? item.Title);
  if (title) row.title ||= title;
  const provider = text(item.provider ?? item.Provider).toLowerCase();
  if (['exa', 'degoog', 'firecrawl'].includes(provider)) row.provider ||= provider;
  const state = text(item.Stage ?? item.stage ?? item.status ?? item.quality);
  const count = text(typeof item.characters === 'number' ? String(item.characters) : item.characters);
  const content = typeof item.content === 'string' ? item.content.trim() : '';
  const size = /^[1-9]\d{0,9}$/.test(count) ? count : content ? String(content.length) : '';
  let stage = 'Listed';
  if (failed || item.error || item.success === false || item.usable === false || /fail|wall|short|reject|block|error/i.test(state)) {
    stage = 'Failed';
  } else if (tool === 'web_search' || (!tool && /^discovered$/i.test(state))) {
    stage = 'Discovered';
  } else if (size || /^(extracted|read)$/i.test(state)) {
    stage = 'Extracted';
    if (size) row.characters = size;
  }
  if (stages.indexOf(stage) > stages.indexOf(row.Stage!)) row.Stage = stage;
  const excerpt = text(item.excerpt ?? item.description) || text(content);
  if (excerpt && stage !== 'Failed' && (stage === 'Extracted' || !row.excerpt)) row.excerpt = excerpt;
  rows.set(id, row);
}

function card(rows: Map<string, Row>): Card | null {
  return rows.size ? { kind: 'sources', title: 'Research sources', rows: [...rows.values()] } : null;
}

export function adaptResearch(name: string, data: unknown): Card | null {
  if ((name !== 'web_search' && name !== 'web_extract') || !object(data)) return null;
  const rows = new Map<string, Row>();
  for (const list of [object(data.data) && data.data.web, data.results, data.sources, data.url && [data]]) {
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, limit)) add(rows, item, name, data.success === false || !!data.error);
  }
  return card(rows);
}

export function mergeResearch(cards: Card[], answer: string): Card | null {
  const rows = new Map<string, Row>();
  for (const source of cards) {
    if (source?.kind !== 'sources' || !Array.isArray(source.rows)) continue;
    for (const item of source.rows.slice(0, limit)) add(rows, item);
  }
  if (rows.size && answer && answer.length <= 128000) cite(rows, answer);
  return card(rows);
}

// Parse the answer, not tool snippets. A bare [n] has no trustworthy URL mapping.
function cite(rows: Map<string, Row>, answer: string) {
  let tree: Root;
  try {
    tree = fromMarkdown(answer, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  } catch {
    return;
  }
  const definitions = new Map<string, string>();
  const blocks: RootContent[] = [];
  function collect(node: Root | RootContent, depth = 0) {
    if (depth > 64) return;
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if (node.type === 'paragraph' || node.type === 'tableCell' || node.type === 'heading') blocks.push(node);
    else if ('children' in node) for (const child of node.children) collect(child, depth + 1);
  }
  collect(tree);
  let number = 0;
  for (const block of blocks) {
    let plain = '';
    const links: { row: Row; offset: number; label: string }[] = [];
    function visit(node: RootContent, depth = 0) {
      if (depth > 64) return;
      const offset = plain.length;
      if (node.type === 'text' || node.type === 'inlineCode') plain += node.value;
      if (node.type === 'break') plain += '\n';
      if ('children' in node) for (const child of node.children) visit(child, depth + 1);
      if (node.type !== 'link' && node.type !== 'linkReference') return;
      const url = sourceUrl(node.type === 'link' ? node.url : definitions.get(node.identifier));
      const row = url && rows.get(key(url));
      const label = plain.slice(offset).trim();
      if (row && label) links.push({ row, offset, label });
    }
    visit(block);
    for (const { row, offset, label } of links) {
      if (!row.Citation) {
        number++;
        row.Citation = /^\d{1,3}$/.test(label) ? label : String(number);
      }
      const before = plain.slice(Math.max(0, offset - 300), offset);
      const after = plain.slice(offset, offset + 300);
      const claim = (before.split(/(?<=[.!?])\s+(?=\S)|\n/).pop() + after.split(/(?<=[.!?])\s+|\n/)[0]!).trim();
      if (claim !== label && !row.Claim?.includes(claim)) row.Claim = text([row.Claim, claim].filter(Boolean).join('\n'));
    }
  }
}
