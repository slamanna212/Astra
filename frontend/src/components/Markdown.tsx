import { buildUrl } from '../api/client';
import { Citation } from './Citation';
import { Code, Table, Text } from '@mantine/core';
import { isValidElement, lazy, memo, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CODE_PAGE_CHARS } from '../lib/highlightWindow';
import { loadMath, loadedMath, mayContainMath, type MathPlugins } from '../lib/mathPlugins';
import { rehypeFreshText } from '../lib/rehypeFreshText';
import classes from './Markdown.module.css';

type MarkdownNode = {
  type?: string;
  value?: string;
  url?: string;
  alt?: string;
  children?: MarkdownNode[];
};

const MEDIA_TOKEN_RE = /(?:^|(?<=\s))["']?MEDIA:\s*([^\s)\]>`"']+)["']?/g;

function mediaImageUrl(ref: string, sessionId?: string): string {
  if (/^https?:\/\//i.test(ref) || /^data:image\//i.test(ref)) return ref;
  const params = new URLSearchParams({ path: ref });
  if (sessionId) params.set('session_id', sessionId);
  return `${buildUrl('/media')}?${params.toString()}`;
}

function mediaAlt(ref: string): string {
  const clean = ref.split(/[?#]/, 1)[0] ?? ref;
  return clean.split(/[\\/]/).at(-1) || 'Generated image';
}

/** Convert Hermes MEDIA tokens in ordinary prose into mdast image nodes. Code blocks are never
 * visited; an inline-code node is converted only when the whole node is one MEDIA token. */
function remarkHermesMedia(sessionId?: string) {
  return () => (tree: MarkdownNode) => {
    const visit = (node: MarkdownNode) => {
      if (!node.children || node.type === 'code' || node.type === 'image') return;
      const next: MarkdownNode[] = [];
      const children = node.children;
      for (let index = 0; index < children.length; index++) {
        const child = children[index]!;
        // GFM autolink-literal parses `MEDIA:https://…` into text `…MEDIA:` + a link node, so
        // rejoin the bare URL with its prefix before scanning for tokens.
        const linked = children[index + 1];
        if (
          child.type === 'text' &&
          /(?:^|\s)MEDIA:\s*$/.test(child.value ?? '') &&
          linked?.type === 'link' &&
          linked.url &&
          linked.children?.length === 1 &&
          linked.children[0]?.type === 'text' &&
          linked.children[0].value === linked.url
        ) {
          const value = (child.value ?? '').replace(/MEDIA:\s*$/, '');
          if (value) next.push({ type: 'text', value });
          next.push({ type: 'image', url: mediaImageUrl(linked.url, sessionId), alt: mediaAlt(linked.url) });
          index++;
        } else if (child.type === 'text' && child.value?.includes('MEDIA:')) {
          const value = child.value;
          let cursor = 0;
          for (const match of value.matchAll(MEDIA_TOKEN_RE)) {
            const start = match.index ?? 0;
            if (start > cursor) next.push({ type: 'text', value: value.slice(cursor, start) });
            const ref = match[1];
            if (!ref) continue;
            next.push({ type: 'image', url: mediaImageUrl(ref, sessionId), alt: mediaAlt(ref) });
            cursor = start + match[0].length;
          }
          if (cursor < value.length) next.push({ type: 'text', value: value.slice(cursor) });
          if (cursor === 0) next.push(child);
        } else if (child.type === 'inlineCode' && /^MEDIA:\s*\S+$/.test(child.value ?? '')) {
          const ref = (child.value ?? '').replace(/^MEDIA:\s*/, '');
          next.push({ type: 'image', url: mediaImageUrl(ref, sessionId), alt: mediaAlt(ref) });
        } else {
          visit(child);
          next.push(child);
        }
      }
      node.children = next;
    };
    visit(tree);
  };
}

// highlight.js is a genuinely heavy dependency (see CodePreview.tsx) — only fetched once a fenced
// code block actually renders.
const CodePreview = lazy(() => import('./CodePreview'));
const MermaidDiagram = lazy(() => import('./MermaidDiagram'));

function extractCodeBlock(children: ReactNode): { code: string; language: string | null } {
  const child = Array.isArray(children) ? children[0] : children;
  if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
    const className = child.props.className ?? '';
    const language = /language-(\w+)/.exec(className)?.[1] ?? null;
    return { code: String(child.props.children ?? '').replace(/\n$/, ''), language };
  }
  return { code: String(children ?? '').replace(/\n$/, ''), language: null };
}

function MermaidBlock({ code }: { code: string }) {
  return (
    <Suspense fallback={<Code block>{code}</Code>}>
      <MermaidDiagram definition={code} />
    </Suspense>
  );
}

function RichPre({ children }: { children?: ReactNode }) {
  const { code, language } = extractCodeBlock(children);
  if (language?.toLowerCase() === 'mermaid') {
    return <MermaidBlock code={code} />;
  }
  return (
    <Suspense fallback={<Code block>{code.slice(0, CODE_PAGE_CHARS)}</Code>}>
      <CodePreview code={code} language={language} withLanguageLabel />
    </Suspense>
  );
}

// Theme Table styles are inline, so the chat-relative sizes have to come through `styles` too.
// Markdown headers are content ("Monthly cost (USD)"), not UI labels, so they drop the theme's
// mono-caps label treatment and read as normal sans text.
const tableStyles = {
  th: {
    fontFamily: 'var(--astra-font)',
    fontSize: 'calc(var(--astra-chat-font-size, 14px) * 0.9)',
    fontWeight: 600,
    letterSpacing: 'normal',
    textTransform: 'none' as const,
    color: 'var(--astra-text)',
  },
  td: { fontSize: 'calc(var(--astra-chat-font-size, 14px) * 0.93)' },
};

// Deliberately no rehype-raw: rendering raw HTML embedded in markdown from a file/tool source is
// an XSS vector we don't need to take on for a preview pane.
const baseComponents: Components = {
  a: Citation,
  img: ({ alt, ...props }) => (
    <img {...props} alt={alt ?? ''} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
  ),
  table: ({ children, ...props }) => (
    <div className={classes.tableFrame}>
      <Table className={classes.table} withRowBorders={false} styles={tableStyles} {...props}>
        {children}
      </Table>
    </div>
  ),
  thead: Table.Thead,
  tbody: Table.Tbody,
  tr: Table.Tr,
  th: Table.Th,
  td: Table.Td,
  p: ({ children, ...props }) => (
    <Text component="p" style={{ fontSize: 'inherit' }} {...props}>
      {children}
    </Text>
  ),
};

/** While a block is still streaming its code changes every frame: show it plainly rather than
 * re-highlighting (or re-drawing a Mermaid diagram) on each token. */
function PlainPre({ children }: { children?: ReactNode }) {
  const { code } = extractCodeBlock(children);
  return <Code block>{code.slice(0, CODE_PAGE_CHARS)}</Code>;
}

const components: Components = { ...baseComponents, pre: RichPre };
const streamingComponents: Components = { ...baseComponents, pre: PlainPre };

/** Math support (remark-math + KaTeX, ~260 kB) for text that may contain math, fetched on first
 * need. Until it arrives the text renders without math parsing; it re-renders once loaded. */
function useMathPlugins(text: string): MathPlugins | null {
  const needed = mayContainMath(text);
  const [plugins, setPlugins] = useState<MathPlugins | null>(loadedMath);
  useEffect(() => {
    if (!needed || plugins) return;
    let live = true;
    loadMath().then(
      (loaded) => {
        if (live) setPlugins(loaded);
      },
      () => {}, // stays plain text; the next render that needs math retries the fetch
    );
    return () => {
      live = false;
    };
  }, [needed, plugins]);
  return needed ? plugins : null;
}

export const Markdown = memo(function Markdown({
  children,
  sessionId,
  streaming = false,
  chunkStarts,
}: {
  children: string;
  /** Session used to authorize absolute local paths emitted in Hermes MEDIA tokens. */
  sessionId?: string;
  /** The text is still being written; code blocks render unhighlighted until it settles. */
  streaming?: boolean;
  /** While streaming: source offsets where each appended chunk began, so new text can fade in. */
  chunkStarts?: number[];
}) {
  const math = useMathPlugins(children);
  const remarkPlugins = useMemo(
    () => [remarkGfm, ...(math ? [math.remark] : []), remarkHermesMedia(sessionId)],
    [math, sessionId],
  );
  const activeRehypePlugins = useMemo(
    () => [...(math ? [math.rehype] : []), ...(streaming && chunkStarts ? [rehypeFreshText(chunkStarts)] : [])],
    [math, streaming, chunkStarts],
  );
  return (
    <div className={classes.root}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={activeRehypePlugins}
        components={streaming ? streamingComponents : components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
