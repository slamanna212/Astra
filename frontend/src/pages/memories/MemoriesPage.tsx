import {
  ActionIcon, Button, Code, Group, SegmentedControl, Stack, Tabs, Text, TextInput, Textarea, Tooltip, UnstyledButton,
} from '@mantine/core';
import { IconArrowUp, IconBrain, IconChevronDown, IconChevronRight, IconFileText, IconFolder, IconSearch } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  getOpenVikingContent, getOpenVikingHealth, getOpenVikingStat, getOpenVikingStatus,
  getOpenVikingTree, getWorkingMemory, saveWorkingMemory, searchOpenViking,
} from '../../api/memory';
import { queryKeys } from '../../api/queryKeys';
import type { OpenVikingNode, OpenVikingSearchHit } from '../../api/types';
import { Markdown } from '../../components/Markdown';
import { ApiError } from '../../api/client';
import { EmptyState, KeyValue, ListGroup, ListRow, Notice, PageBody, PageHeader, Section, StatusBadge } from '../../components/ui';
import classes from './MemoriesPage.module.css';
import { parentVikingUri } from './memoryUri';

const ROOT = 'viking://user/default';
const PAGE_SIZE = 500;

function errorText(error: unknown) {
  return error instanceof ApiError && error.status === 503
    ? 'OpenViking is unreachable or not configured.'
    : 'Could not load OpenViking data.';
}

function nodeName(node: OpenVikingNode) {
  return node.name || node.uri.split('/').filter(Boolean).at(-1) || node.uri;
}

function isDirectory(node: OpenVikingNode) {
  return node.isDir === true || node.is_dir === true || node.type === 'directory' || node.type === 'dir';
}

function displayText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['content', 'text', 'rendered', 'abstract', 'overview']) {
      if (typeof record[key] === 'string') return record[key];
    }
    return JSON.stringify(value, null, 2);
  }
  return String(value);
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}

function NodeRow({ node, selected, onChoose }: { node: OpenVikingNode; selected: boolean; onChoose: () => void }) {
  const [interested, setInterested] = useState(false);
  const listedCount = typeof node.count === 'number' ? node.count : null;
  // Counts cost a request each, so they load only for rows the user points at.
  const stat = useQuery({
    queryKey: queryKeys.openviking.stat(node.uri),
    queryFn: ({ signal }) => getOpenVikingStat(node.uri, signal),
    retry: false,
    staleTime: 60_000,
    enabled: listedCount === null && (interested || selected),
  });
  const count = listedCount ?? (typeof stat.data?.count === 'number' ? stat.data.count : null);
  const directory = isDirectory(node);
  return (
    <div onMouseEnter={() => setInterested(true)} onFocus={() => setInterested(true)}>
      <ListRow
        icon={<span className={classes.nodeIcon}>{directory ? <IconFolder size={16} /> : <IconFileText size={16} />}</span>}
        title={nodeName(node)}
        selected={selected}
        onClick={onChoose}
        trailing={count !== null ? <span className={classes.count}>{count}</span> : undefined}
        ariaLabel={`${directory ? 'Open folder' : 'Open document'} ${nodeName(node)}${count !== null ? `, ${count} indexed` : ''}`}
      />
    </div>
  );
}

function SearchHit({ hit }: { hit: OpenVikingSearchHit }) {
  const title = hit.title || hit.name || hit.uri || 'Untitled result';
  const body = hit.content || hit.text;
  return (
    <ListRow
      title={title}
      meta={
        <>
          {hit.uri && <div className={classes.breakText}>{hit.uri}</div>}
          {body && <Text size="sm" lineClamp={3} c="var(--astra-text-body)" mt={2}>{body}</Text>}
        </>
      }
      trailing={typeof hit.score === 'number' ? <span className={classes.count}>{hit.score.toFixed(3)}</span> : undefined}
    />
  );
}

function SearchResults({ data }: { data: Awaited<ReturnType<typeof searchOpenViking>> }) {
  if (data.mode === 'fast') {
    const groups = [
      ['Memories', data.result.memories], ['Resources', data.result.resources], ['Skills', data.result.skills],
    ] as const;
    if (data.result.total === 0 || groups.every(([, hits]) => !hits?.length)) {
      return <Text size="sm" c="dimmed">No indexed matches for this actor.</Text>;
    }
    return (
      <Stack gap="md">
        {groups.filter(([, hits]) => hits?.length).map(([label, hits]) => (
          <Section key={label} label={label} count={hits.length}>
            <ListGroup label={label}>{hits.map((hit, index) => <SearchHit key={hit.uri || `${label}-${index}`} hit={hit} />)}</ListGroup>
          </Section>
        ))}
      </Stack>
    );
  }
  const { entries = [], rendered, digest, stats } = data.result;
  if (!entries.length && !rendered && !digest) return <Text size="sm" c="dimmed">No context was found for this actor.</Text>;
  return (
    <Stack gap="md">
      {digest && <Section label="Digest"><div className={classes.surface}><Text size="sm">{digest}</Text></div></Section>}
      {rendered && <Section label="Rendered context"><div className={classes.surface}><Markdown>{rendered}</Markdown></div></Section>}
      {entries.length > 0 && (
        <Section label="Entries" count={entries.length}>
          <ListGroup label="Entries">{entries.map((hit, index) => <SearchHit key={hit.uri || `entry-${index}`} hit={hit} />)}</ListGroup>
        </Section>
      )}
      {stats && <Code block className={classes.statusCode}>{JSON.stringify(stats, null, 2)}</Code>}
    </Stack>
  );
}

/** Every OpenViking status field is backend-opaque (typed `unknown`) — this reduces whatever
    shape shows up to one short tile value; the exact payload stays behind the card's Raw JSON
    toggle for debugging. */
function summarizeStatusValue(value: unknown): string {
  if (isEmpty(value)) return '—';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value.length > 40 ? `${value.slice(0, 40)}…` : value;
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  const record = value as Record<string, unknown>;
  for (const key of ['count', 'total', 'length', 'size']) {
    if (typeof record[key] === 'number') return String(record[key]);
  }
  const keys = Object.keys(record);
  return keys.length === 0 ? '—' : `${keys.length} field${keys.length === 1 ? '' : 's'}`;
}

type Level = 'abstract' | 'overview' | 'document';

export default function MemoriesPage() {
  const [uri, setUri] = useState(ROOT);
  const [file, setFile] = useState<string | null>(null);
  const [contentOffset, setContentOffset] = useState(0);
  const [level, setLevel] = useState<Level>('abstract');
  const [treeFilter, setTreeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'fast' | 'deep'>('fast');
  const [working, setWorking] = useState('memory');
  const [draft, setDraft] = useState<string | null>(null);
  const [showRawStatus, setShowRawStatus] = useState(false);
  const [tab, setTab] = useState<string | null>('inspector');
  const queryClient = useQueryClient();
  const tree = useQuery({ queryKey: queryKeys.openviking.tree(uri), queryFn: ({ signal }) => getOpenVikingTree(uri, signal) });
  const content = useQuery({
    queryKey: queryKeys.openviking.content(file ?? '', contentOffset),
    queryFn: ({ signal }) => getOpenVikingContent(file!, contentOffset, PAGE_SIZE, signal),
    enabled: !!file,
  });
  const health = useQuery({ queryKey: queryKeys.openviking.health(), queryFn: ({ signal }) => getOpenVikingHealth(signal), retry: false, refetchInterval: 30_000 });
  const status = useQuery({ queryKey: queryKeys.openviking.status(), queryFn: ({ signal }) => getOpenVikingStatus(signal), retry: false, enabled: health.isSuccess });
  const workingFiles = useQuery({ queryKey: ['memory', 'files'], queryFn: ({ signal }) => getWorkingMemory(signal) });
  const save = useMutation({ mutationFn: () => saveWorkingMemory(working, draft ?? workingFiles.data?.files[working] ?? ''), onSuccess: () => { setDraft(null); queryClient.invalidateQueries({ queryKey: ['memory', 'files'] }); } });
  const runSearch = useMutation({ mutationFn: () => searchOpenViking({ query: search, mode, target_uri: mode === 'fast' ? uri : undefined }) });
  const choose = (node: OpenVikingNode) => {
    if (isDirectory(node)) { setUri(node.uri); setFile(null); setTreeFilter(''); }
    else { setFile(node.uri); setLevel('abstract'); }
    setContentOffset(0);
  };
  const workingValue = draft ?? workingFiles.data?.files[working] ?? '';
  const documentText = displayText(content.data?.content);
  const treeItems = useMemo(() => {
    const items = tree.data?.items ?? [];
    const q = treeFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter((node) => nodeName(node).toLowerCase().includes(q));
  }, [tree.data, treeFilter]);
  const fileLabel = working === 'soul' ? 'SOUL.md' : working === 'user' ? 'USER.md' : 'MEMORY.md';

  let levelText = '';
  if (content.data) levelText = level === 'document' ? documentText : displayText(content.data[level]);

  return (
    <PageBody maw={1200}>
      <Tabs value={tab} onChange={setTab} keepMounted={false} classNames={{ list: classes.tabs }}>
        <PageHeader
          title="Memories"
          description="What this bot remembers: indexed OpenViking memory and its working files."
          below={
            <Tabs.List>
              <Tabs.Tab value="inspector">Indexed memory</Tabs.Tab>
              <Tabs.Tab value="working">Working memory</Tabs.Tab>
            </Tabs.List>
          }
        >
          {health.data && <StatusBadge status="completed">OpenViking live</StatusBadge>}
        </PageHeader>

        <Tabs.Panel value="inspector" pt="md">
          <Stack gap="lg">
            {health.isError && (
              <Notice status="failed" title="OpenViking unreachable">
                {errorText(health.error)} Working memory files still work.
              </Notice>
            )}
            <div className={classes.root}>
              <Section
                label="Browse"
                right={
                  <Tooltip label="Up one level">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="sm"
                      aria-label="Up one level"
                      disabled={uri === 'viking://'}
                      onClick={() => { setUri(parentVikingUri(uri)); setFile(null); setContentOffset(0); setTreeFilter(''); }}
                    >
                      <IconArrowUp size={14} />
                    </ActionIcon>
                  </Tooltip>
                }
              >
                <div className={classes.breakText}>{uri}</div>
                <TextInput
                  size="sm"
                  placeholder="Filter this folder…"
                  leftSection={<IconSearch size={14} />}
                  value={treeFilter}
                  onChange={(e) => setTreeFilter(e.currentTarget.value)}
                  aria-label="Filter this folder"
                />
                {tree.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
                {tree.isError && <Text size="sm" c="var(--astra-danger)">{errorText(tree.error)}</Text>}
                {tree.data?.items.length === 0 && <Text size="sm" c="dimmed">This folder is empty.</Text>}
                {tree.data && tree.data.items.length > 0 && treeItems.length === 0 && (
                  <Text size="sm" c="dimmed">Nothing here matches “{treeFilter}”.</Text>
                )}
                {treeItems.length > 0 && (
                  <div className={classes.tree}>
                    <ListGroup label="Folder contents">
                      {treeItems.map((node) => <NodeRow key={node.uri} node={node} selected={file === node.uri} onChoose={() => choose(node)} />)}
                    </ListGroup>
                  </div>
                )}
              </Section>

              <Stack gap="lg" miw={0}>
                <Section
                  label={file ? nodeName({ name: '', uri: file }) : 'Document'}
                  right={file && content.data ? (
                    <SegmentedControl
                      size="xs"
                      withItemsBorders={false}
                      aria-label="Detail level"
                      value={level}
                      onChange={(value) => setLevel(value as Level)}
                      data={[{ value: 'abstract', label: 'Abstract' }, { value: 'overview', label: 'Overview' }, { value: 'document', label: 'Full text' }]}
                    />
                  ) : undefined}
                >
                  <div className={classes.surface}>
                    {!file && (
                      <EmptyState icon={<IconBrain size={18} />}>Pick a document to read its abstract, overview or full text.</EmptyState>
                    )}
                    {content.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
                    {content.isError && <Text size="sm" c="var(--astra-danger)">{errorText(content.error)}</Text>}
                    {content.data && (levelText
                      ? (level === 'document' ? <Markdown>{levelText}</Markdown> : <Text size="sm">{levelText}</Text>)
                      : <Text size="sm" c="dimmed">This {level === 'document' ? 'page' : level} is empty.</Text>)}
                    {content.data && level === 'document' && (
                      <Group justify="space-between" mt="md">
                        <Button size="xs" variant="subtle" disabled={contentOffset === 0} onClick={() => setContentOffset(Math.max(0, contentOffset - PAGE_SIZE))}>Previous page</Button>
                        <Text size="xs" c="dimmed" ff="monospace">items {contentOffset + 1}–{contentOffset + PAGE_SIZE}</Text>
                        <Button size="xs" variant="subtle" disabled={!documentText || content.data.hasMore === false} onClick={() => setContentOffset(contentOffset + PAGE_SIZE)}>Next page</Button>
                      </Group>
                    )}
                  </div>
                </Section>

                <Section label="Search">
                  <Group gap="xs" wrap="wrap">
                    <TextInput
                      className={classes.search}
                      value={search}
                      onChange={(e) => setSearch(e.currentTarget.value)}
                      placeholder="Search this actor’s memories"
                      aria-label="Search memories"
                      onKeyDown={(e) => e.key === 'Enter' && search.trim() && runSearch.mutate()}
                    />
                    <SegmentedControl
                      size="xs"
                      withItemsBorders={false}
                      value={mode}
                      onChange={(v) => setMode(v as 'fast' | 'deep')}
                      data={[{ label: 'Fast', value: 'fast' }, { label: 'Deep context', value: 'deep' }]}
                      aria-label="Search mode"
                    />
                    <Button variant="light" leftSection={<IconSearch size={14} />} onClick={() => runSearch.mutate()} loading={runSearch.isPending} disabled={!search.trim()}>
                      Search
                    </Button>
                  </Group>
                  <Text size="xs" c="dimmed">
                    Fast searches this folder; Deep context searches everything indexed for this actor. Archived chats may be browsable but not searchable.
                  </Text>
                  {runSearch.isError && <Notice status="failed">{errorText(runSearch.error)}</Notice>}
                  {runSearch.data && <SearchResults data={runSearch.data} />}
                </Section>

                {health.isSuccess && (
                  <Section
                    label="OpenViking status"
                    right={status.data && (
                      <UnstyledButton onClick={() => setShowRawStatus((v) => !v)} className={classes.rawJsonToggle} aria-expanded={showRawStatus}>
                        {showRawStatus ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                        Raw JSON
                      </UnstyledButton>
                    )}
                  >
                    {status.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
                    {status.isError && <Notice>OpenViking is live, but its status details couldn't be loaded.</Notice>}
                    {status.data && (
                      <div className={classes.surface}>
                        <KeyValue
                          cols={4}
                          items={([['Queue depth', status.data.queue], ['Lock conflicts', status.data.lock], ['Vector database', status.data.vikingdb], ['Model usage', status.data.models], ['Retrieval quality', status.data.retrieval], ['Memory census', status.data.memories], ['Recent tasks', status.data.tasks], ['System', status.data.system]] as const)
                            .map(([label, value]) => ({ label, value: summarizeStatusValue(value) }))}
                        />
                      </div>
                    )}
                    {status.data && showRawStatus && <Code block className={classes.statusCode}>{JSON.stringify(status.data, null, 2)}</Code>}
                  </Section>
                )}
              </Stack>
            </div>
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="working" pt="md">
          <Section
            label="Working memory"
            right={
              <SegmentedControl
                size="xs"
                withItemsBorders={false}
                aria-label="File"
                value={working}
                onChange={(v) => { setWorking(v); setDraft(null); }}
                data={[{ value: 'memory', label: 'MEMORY.md' }, { value: 'user', label: 'USER.md' }, { value: 'soul', label: 'SOUL.md' }]}
              />
            }
          >
            <Text size="sm" c="dimmed">These Hermes files are separate from indexed OpenViking memory.</Text>
            {workingFiles.isLoading ? <Text size="sm" c="dimmed">Loading…</Text> : workingFiles.isError ? (
              <Notice status="failed">Couldn't load the working-memory files.</Notice>
            ) : (
              <>
                <Textarea
                  minRows={18}
                  autosize
                  aria-label={fileLabel}
                  value={workingValue}
                  onChange={(e) => setDraft(e.currentTarget.value)}
                  classNames={{ input: classes.editor }}
                />
                <Group justify="flex-end">
                  {draft !== null && <Button variant="subtle" color="gray" onClick={() => setDraft(null)}>Discard changes</Button>}
                  <Button onClick={() => save.mutate()} loading={save.isPending} disabled={draft === null}>Save {fileLabel}</Button>
                </Group>
                {save.isError && <Notice status="failed">The file couldn't be saved. Hermes configuration may have it disabled.</Notice>}
              </>
            )}
          </Section>
        </Tabs.Panel>
      </Tabs>
    </PageBody>
  );
}
