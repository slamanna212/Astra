import { useMemo, useState } from 'react';
import { Anchor, Button, Group, Modal, SegmentedControl, Select, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconChevronLeft, IconFileText, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { apiFetch, buildUrl } from '../../api/client';
import { Markdown } from '../../components/Markdown';
import { EmptyState, Notice } from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import { formatBytes, formatRelativeTime } from '../../lib/format';
import { DiffView } from './ReviewDiff';
import { ROOT, createdAt, diffLines, extension, fileName, type Revision } from './types';
import classes from './Deliverables.module.css';

/** All revisions of one file in one chat, newest first. */
interface Artifact {
  key: string;
  path: string;
  session: string | null;
  title: string | null;
  revisions: Revision[];
}

function group(rows: Revision[]): Artifact[] {
  const map = new Map<string, Artifact>();
  for (const row of rows) {
    const key = `${row.session ?? ''}\0${row.path}`;
    const item = map.get(key) ?? { key, path: row.path, session: row.session ?? null, title: row.session_title ?? null, revisions: [] };
    item.revisions.push(row);
    map.set(key, item);
  }
  for (const item of map.values()) item.revisions.sort((a, b) => b.version - a.version);
  return [...map.values()].sort((a, b) => createdAt(b.revisions[0]!) - createdAt(a.revisions[0]!));
}

function chatName(item: { session: string | null; title: string | null }) {
  return item.title ?? (item.session ? 'Untitled chat' : 'No chat');
}

function SaveRevision({ opened, onClose, session, onSaved }: { opened: boolean; onClose: () => void; session: string; onSaved: (row: Revision) => void }) {
  const [path, setPath] = useState('');
  const save = useMutation({
    mutationFn: () => apiFetch<Revision>(ROOT, { method: 'POST', body: { path: path.trim(), session: session || null, task: null } }),
    onSuccess: (row) => {
      setPath('');
      onSaved(row);
      onClose();
    },
  });
  return (
    <Modal opened={opened} onClose={onClose} title="Save revision" centered>
      <Stack>
        <Text size="sm" c="dimmed">
          Saves an immutable copy of a workspace text file (up to 256 KiB). Saving the same file again adds a version.
        </Text>
        <TextInput
          label="Workspace file"
          placeholder="reports/notes.md"
          value={path}
          onChange={(event) => setPath(event.currentTarget.value)}
          data-autofocus
        />
        {save.error && <Notice status="failed">{save.error.message}</Notice>}
        <Group justify="flex-end">
          <Button variant="subtle" color="gray" onClick={onClose}>Cancel</Button>
          <Button disabled={!path.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save revision</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function Viewer({ item, onBack, initial }: { initial?: string; item: Artifact; onBack?: () => void }) {
  const [version, setVersion] = useState(initial ?? item.revisions[0]!.id);
  const [compare, setCompare] = useState(false);
  const revision = item.revisions.find((r) => r.id === version) ?? item.revisions[0]!;
  const previous = item.revisions.find((r) => r.version < revision.version);
  const text = useQuery({ queryKey: [ROOT, revision.id], queryFn: () => apiFetch<{ text: string }>(`${ROOT}/${revision.id}`) });
  const before = useQuery({
    queryKey: [ROOT, previous?.id],
    enabled: compare && !!previous,
    queryFn: () => apiFetch<{ text: string }>(`${ROOT}/${previous!.id}`),
  });
  const lines = useMemo(
    () => (compare && text.data && before.data ? diffLines(before.data.text, text.data.text) : null),
    [compare, text.data, before.data],
  );
  const ext = extension(item.path);
  let body;
  if (text.error) body = <Notice status="failed">{text.error.message}</Notice>;
  else if (!text.data) body = <Text size="sm" c="dimmed">Loading…</Text>;
  else if (lines) body = <DiffView file={{ path: `${fileName(item.path)} v${previous!.version} → v${revision.version}`, status: 'modified', lines }} />;
  else if (ext === 'MD') body = <Markdown>{text.data.text}</Markdown>;
  else {
    let shown = text.data.text;
    if (ext === 'JSON') {
      try {
        shown = JSON.stringify(JSON.parse(shown), null, 2);
      } catch {
        // Not valid JSON: show it as saved.
      }
    }
    body = <pre className={classes.source}>{shown}</pre>;
  }
  return (
    <div className={classes.viewer}>
      <div className={classes.viewerHead}>
        {onBack && (
          <UnstyledButton className={classes.back} onClick={onBack} aria-label="All artifacts">
            <IconChevronLeft size={16} />
          </UnstyledButton>
        )}
        <div className={classes.viewerTitle}>
          <div className={classes.name}>{fileName(item.path)}</div>
          <div className={classes.meta}>
            {item.session ? (
              <>From <Anchor component={Link} to={`/chats/${encodeURIComponent(item.session)}`} size="xs">{chatName(item)}</Anchor></>
            ) : (
              item.path
            )}
            {' · '}saved {formatRelativeTime(createdAt(revision))}
            {revision.size != null && <> · {formatBytes(revision.size)}</>}
          </div>
        </div>
        <Group gap={8} wrap="nowrap">
          {item.revisions.length > 1 && (
            <SegmentedControl
              size="xs"
              withItemsBorders={false}
              value={revision.id}
              onChange={(id) => setVersion(id)}
              data={[...item.revisions].reverse().map((r) => ({ value: r.id, label: `v${r.version}` }))}
              aria-label="Version"
            />
          )}
          {previous && (
            <Button size="xs" variant="light" aria-pressed={compare} onClick={() => setCompare(!compare)}>
              {compare ? 'Show file' : `Compare v${previous.version}`}
            </Button>
          )}
          <Button size="xs" variant="subtle" component="a" href={buildUrl(`${ROOT}/${revision.id}/download`)}>Download</Button>
        </Group>
      </div>
      <div className={classes.document}>{body}</div>
    </div>
  );
}

export function ArtifactsTab({ active }: { active: boolean }) {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const phone = useMediaQuery('(max-width: 48em)');
  const session = params.get('session') ?? '';
  const [selected, select] = useState<string | null>();
  const initial = selected === undefined ? params.get('revision') ?? undefined : undefined;
  const [saving, setSaving] = useState(false);
  useContextAction(active ? { label: 'Save revision', icon: IconPlus, onClick: () => setSaving(true) } : null);

  const list = useQuery({ queryKey: [ROOT, 'list'], queryFn: () => apiFetch<Revision[]>(ROOT) });
  const all = useMemo(() => group(list.data ?? []), [list.data]);
  const chats = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of all) if (item.session) seen.set(item.session, chatName(item));
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [all]);
  const items = session ? all.filter((item) => item.session === session) : all;
  const current = initial ? items.find(item => item.revisions.some(r => r.id === initial)) : items.find((item) => item.key === selected) ?? (phone ? undefined : items[0]);

  const saved = (row: Revision) => {
    void queryClient.invalidateQueries({ queryKey: [ROOT, 'list'] });
    select(`${row.session ?? ''}\0${row.path}`);
  };
  const modal = <SaveRevision opened={saving} onClose={() => setSaving(false)} session={session} onSaved={saved} />;

  if (list.error) return <>{modal}<Notice status="failed">{list.error.message}</Notice></>;
  if (list.isPending) return <Text size="sm" c="dimmed">Loading artifacts…</Text>;
  if (!all.length) {
    return (
      <>
        {modal}
        <EmptyState
          icon={<IconFileText size={18} />}
          title="No artifacts yet"
          action={<Button size="xs" variant="light" onClick={() => setSaving(true)}>Save revision</Button>}
        >
          Save a workspace file to keep an immutable copy you can compare and download.
        </EmptyState>
      </>
    );
  }
  if (phone && current) return <>{modal}<Viewer key={initial ?? current.key} initial={initial} item={current} onBack={() => select(null)} /></>;

  return (
    <div className={classes.split}>
      {modal}
      <div className={classes.sideList}>
        {chats.length > 1 && (
          <Select
            size="sm"
            placeholder="All chats"
            clearable
            data={chats}
            value={session || null}
            onChange={(value) => {
              const next = new URLSearchParams(params);
              if (value) next.set('session', value);
              else next.delete('session');
              setParams(next, { replace: true });
            }}
            aria-label="Chat"
          />
        )}
        <div className={classes.fileList} role="list" aria-label="Artifacts">
          {items.map((item) => {
            const latest = item.revisions[0]!;
            return (
              <UnstyledButton
                key={item.key}
                role="listitem"
                className={classes.fileRow}
                data-selected={item.key === current?.key || undefined}
                onClick={() => select(item.key)}
              >
                <span className={classes.fileTile}>{extension(item.path)}</span>
                <span className={classes.fileMain}>
                  <span className={classes.name}>{fileName(item.path)}</span>
                  <span className={classes.meta}>
                    {chatName(item)}
                    {phone && <> · v{latest.version}</>} · {formatRelativeTime(createdAt(latest))}
                  </span>
                </span>
                {!phone && <span className={classes.version}>v{latest.version}</span>}
              </UnstyledButton>
            );
          })}
          {!items.length && <Text size="sm" c="dimmed" p="md">No artifacts from this chat.</Text>}
        </div>
      </div>
      {current && <Viewer key={initial ?? current.key} initial={initial} item={current} />}
    </div>
  );
}
