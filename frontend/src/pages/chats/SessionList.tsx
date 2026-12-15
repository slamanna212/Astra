import { ActionIcon, Badge, Button, Center, Group, Loader, Menu, Stack, Text, UnstyledButton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconArchive,
  IconArrowLeft,
  IconCopy,
  IconDotsVertical,
  IconEyeOff,
  IconPencil,
  IconPin,
  IconPinFilled,
  IconStarFilled,
  IconTrash,
} from '@tabler/icons-react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { type CSSProperties, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getChildSessions } from '../../api/messages';
import { queryKeys } from '../../api/queryKeys';
import { useEnteringSession } from '../../layout/useNewChat';
import { countArchivedSessions, countSessions, deleteSession, getSession, listSessions, SESSION_PAGE_SIZE, updateSession } from '../../api/sessions';
import type { ChildSession, SessionStatus, SessionSummary } from '../../api/types';
import { KNOWN_SOURCES, presetFor, sourceColor } from '../../lib/sources';
import { useNow } from '../../hooks/useNow';
import { formatCompactAge, formatCount, formatDateTime, formatGroupDate, sessionTitle } from '../../lib/format';
import { STATUS } from '../../lib/status';
import classes from './SessionList.module.css';
import { PresetControl, TypeFilterMenu } from './SessionTypeFilter';
import { type RunState, useActiveTurns } from './useActiveTurns';
import { useSourceSelection } from './useSourceSelection';

export const SESSION_ROW_HEIGHT = 44;
/** Nested sub-agent row: title only, no age/type dot. */
export const SESSION_CHILD_ROW_HEIGHT = 30;
/** Date/"Pinned" section header row. */
export const SESSION_GROUP_HEADER_HEIGHT = 28;
/** Start fetching the next page when the last rendered row is within this many rows of the end. */
const LOAD_MORE_THRESHOLD = 10;

/** The row's own overflow menu: same actions as the conversation header, minus Download —
    there's no room in a 44px row for a separate download trigger, and downloading a
    conversation you haven't opened yet is a rare enough need to live in the header only. */
function SessionRowMenu({ session, active }: { session: SessionSummary; active: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const patch = useMutation({
    mutationFn: (body: Parameters<typeof updateSession>[1]) => updateSession(session.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.sessions.detail(session.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.lists() });
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteSession(session.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all });
      if (active) navigate('/chats', { replace: true });
    },
  });

  const stop = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <Menu position="bottom-end" shadow="md" width={200} withinPortal>
      <Menu.Target>
        <ActionIcon
          size={26}
          variant="subtle"
          color="gray"
          className={classes.rowMenuTrigger}
          aria-label="Conversation actions"
          onClick={stop}
        >
          <IconDotsVertical size={15} stroke={1.7} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={stop}>
        <Menu.Label>Conversation</Menu.Label>
        <Menu.Item
          leftSection={<IconPencil size={15} />}
          onClick={() => {
            const title = window.prompt('Conversation title', session.title ?? '');
            if (title !== null) patch.mutate({ title });
          }}
        >
          Rename
        </Menu.Item>
        <Menu.Item
          leftSection={session.pinned ? <IconPinFilled size={15} color="var(--astra-accent)" /> : <IconPin size={15} />}
          onClick={() => patch.mutate({ pinned: !session.pinned })}
        >
          {session.pinned ? 'Unpin' : 'Pin'}
        </Menu.Item>
        <Menu.Item leftSection={<IconArchive size={15} />} onClick={() => patch.mutate({ archived: !session.archived })}>
          {session.archived ? 'Unarchive' : 'Archive'}
        </Menu.Item>
        <Menu.Item leftSection={<IconEyeOff size={15} />} onClick={() => patch.mutate({ hidden: !session.hidden })}>
          {session.hidden ? 'Unhide' : 'Hide from list'}
        </Menu.Item>
        <Menu.Item
          leftSection={<IconCopy size={15} />}
          onClick={() => {
            void navigator.clipboard.writeText(session.id);
            notifications.show({ color: 'teal', message: 'Session ID copied' });
          }}
        >
          Copy session ID
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          color="red"
          leftSection={remove.isPending ? <Loader size={14} /> : <IconTrash size={15} />}
          onClick={() => {
            if (window.confirm('Delete this conversation and its messages? This cannot be undone.')) remove.mutate();
          }}
        >
          Delete conversation
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

type RunFilter = 'all' | RunState;
const RUN_FILTERS: { value: RunFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'running', label: 'Running' },
  { value: 'waiting', label: 'Needs you' },
];

const RUN_STATE_LABEL: Record<RunState, string> = {
  running: 'Running',
  waiting: 'Waiting for your input',
};

const SessionRow = memo(function SessionRow({
  session,
  active,
  now,
  runState,
  entering = false,
}: {
  session: SessionSummary;
  active: boolean;
  now: number;
  runState?: RunState;
  /** Just created here: slides in at the top of the list. */
  entering?: boolean;
}) {
  const lastActivity = session.last_activity_at ?? session.started_at;
  const showStatus = session.archived || session.hidden;
  return (
    <UnstyledButton
      component={Link}
      to={`/chats/${encodeURIComponent(session.id)}`}
      className={classes.row}
      data-run={runState}
      // Pixel height (not a Mantine rem prop) so it matches the virtualizer's pixel math.
      style={{ height: SESSION_ROW_HEIGHT }}
      data-active={active || undefined}
      data-new={entering || undefined}
      aria-current={active ? 'page' : undefined}
      data-testid="session-row"
    >
      {/* The source dot doubles as the live-turn signal. A live state always wins over the type hue:
          teal with an expanding ring while running, sand with a steady halo when the turn is
          blocked on an approval or clarify answer. */}
      {runState ? (
        <span
          className={classes.dot}
          data-run={runState}
          data-status={runState}
          role="img"
          aria-label={RUN_STATE_LABEL[runState]}
          title={RUN_STATE_LABEL[runState]}
          style={{ '--dot-color': STATUS[runState].token } as CSSProperties}
        />
      ) : (
        <span
          className={classes.dot}
          style={{ '--dot-color': `var(--mantine-color-${sourceColor(session.source)}-6)` } as CSSProperties}
          title={session.source || undefined}
          aria-hidden
        />
      )}
      {session.pinned && (
        <span role="img" aria-label="Pinned" title="Pinned" className={classes.pinIcon}>
          <IconStarFilled size={11} color="var(--astra-accent)" aria-hidden />
        </span>
      )}
      <Text
        size="sm"
        fw={400}
        truncate="end"
        className={classes.title}
        c={active ? 'var(--astra-text)' : 'var(--astra-text-body)'}
      >
        {sessionTitle(session)}
      </Text>
      {session.child_count > 0 && (
        <Badge size="xs" variant="light" color="graphite" title={`${session.child_count} sub-agent session(s)`}>
          {session.child_count}
        </Badge>
      )}
      {showStatus && (
        <span className={classes.statusIcons}>
          {session.archived && (
            <span role="img" aria-label="Archived" title="Archived">
              <IconArchive size={12} color="var(--astra-text-dim)" aria-hidden />
            </span>
          )}
          {session.hidden && (
            <span role="img" aria-label="Hidden" title="Hidden">
              <IconEyeOff size={12} color="var(--astra-text-dim)" aria-hidden />
            </span>
          )}
        </span>
      )}
      <span className={classes.trailingSlot}>
        <Text component="span" className={classes.age} title={formatDateTime(lastActivity)}>
          {formatCompactAge(lastActivity, now)}
        </Text>
        <span className={classes.rowMenuSlot}>
          <SessionRowMenu session={session} active={active} />
        </span>
      </span>
    </UnstyledButton>
  );
});

const SessionChildRow = memo(function SessionChildRow({ session, active }: { session: ChildSession; active: boolean }) {
  return (
    <UnstyledButton
      component={Link}
      to={`/chats/${encodeURIComponent(session.id)}`}
      className={classes.childRow}
      style={{ height: SESSION_CHILD_ROW_HEIGHT }}
      data-active={active || undefined}
      aria-current={active ? 'page' : undefined}
      data-testid="session-child-row"
    >
      <Text size="sm" truncate="end" className={classes.childTitle}>
        {sessionTitle(session)}
      </Text>
    </UnstyledButton>
  );
});

type Row =
  | { kind: 'group-header'; label: string; topIndex: number }
  | { kind: 'parent'; session: SessionSummary; topIndex: number }
  | { kind: 'child'; session: ChildSession; parentId: string; topIndex: number }
  | { kind: 'child-loading'; parentId: string; topIndex: number }
  | { kind: 'loader'; topIndex: number };

function rowKey(row: Row | undefined, index: number): string {
  if (!row) return `loader-${index}`;
  switch (row.kind) {
    case 'group-header':
      return `group-${row.label}`;
    case 'parent':
      return row.session.id;
    case 'child':
      return `child-${row.session.id}`;
    case 'child-loading':
      return `child-loading-${row.parentId}`;
    case 'loader':
      return `loader-${index}`;
  }
}

export function SessionList({ selectedId }: { selectedId?: string }) {
  const [sources, setSources] = useSourceSelection();
  const [typeMenuOpened, setTypeMenuOpened] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const status: SessionStatus = showArchived ? 'archived' : 'active';
  const now = useNow();
  const runStates = useActiveTurns();
  const enteringId = useEnteringSession();

  const preset = presetFor(sources);
  // "All" sends no source param so sessions with a source this build doesn't know still show.
  // Every other selection (presets and custom mixes) is an explicit inclusion list.
  const filters = useMemo(() => ({ source: preset === 'all' ? null : sources, status }), [preset, sources, status]);
  // An empty inclusion list would read as "no filter" server-side; nothing selected means nothing to fetch.
  const noTypes = filters.source !== null && filters.source.length === 0;

  // Known types left out of the selection; their sessions are counted in the "N hidden by type" link.
  const hiddenSources = useMemo(
    () => (preset === 'all' ? [] : KNOWN_SOURCES.filter((s) => !sources.includes(s))),
    [preset, sources],
  );
  const hiddenCountQuery = useQuery({
    queryKey: queryKeys.sessions.countBy(status, hiddenSources),
    queryFn: ({ signal }) => countSessions(status, hiddenSources, signal),
    enabled: hiddenSources.length > 0,
  });
  const hiddenCount = hiddenSources.length > 0 ? (hiddenCountQuery.data ?? 0) : 0;

  // Shown as "Show N archived" above the list, and kept fresh by the same `sessions.all`
  // invalidation the list itself relies on after an archive/unarchive.
  const archivedCountQuery = useQuery({
    queryKey: queryKeys.sessions.count(filters.source),
    queryFn: ({ signal }) => countArchivedSessions(filters.source, signal),
    enabled: !noTypes,
  });
  const archivedCount = noTypes ? 0 : (archivedCountQuery.data ?? 0);

  const query = useInfiniteQuery({
    queryKey: queryKeys.sessions.list(filters),
    queryFn: ({ pageParam, signal }) =>
      listSessions({ ...filters, cursor: pageParam, limit: SESSION_PAGE_SIZE }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: !noTypes,
  });

  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const loaded = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const sessions = useMemo(
    () => (runFilter === 'all' ? loaded : loaded.filter((session) => runStates.get(session.id) === runFilter)),
    [loaded, runFilter, runStates],
  );
  const runCounts = useMemo(() => {
    let running = 0;
    let waiting = 0;
    for (const state of runStates.values()) {
      if (state === 'running') running += 1;
      else if (state === 'waiting') waiting += 1;
    }
    return { running, waiting };
  }, [runStates]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;

  // Sub-agent groups are collapsed by default (the badge on the parent row shows the count) and
  // expand only for the group containing the currently selected session — its parent if a
  // sub-agent child is open, or itself if the parent is open. At most one group is ever fetched.
  const selfAsParent = useMemo(
    () => (selectedId ? sessions.find((s) => s.id === selectedId) : undefined),
    [sessions, selectedId],
  );
  // Not found among the loaded top-level sessions: selectedId may be a sub-agent child, which is
  // excluded from that list, so resolve its parent via the session detail endpoint. Shares its
  // query key/cache with SessionPane's own session-detail fetch, so this is usually free.
  const needsParentLookup = Boolean(selectedId) && !selfAsParent;
  const selectedDetailQuery = useQuery({
    queryKey: queryKeys.sessions.detail(selectedId ?? ''),
    queryFn: ({ signal }) => getSession(selectedId!, signal),
    enabled: needsParentLookup,
    staleTime: 60_000,
  });
  // Sticky rather than a plain derived memo: when selectedId switches to a different sub-agent
  // child, selectedDetailQuery's key changes and its `data` goes briefly undefined while it
  // refetches. Deriving activeParentId straight from that would collapse the group and re-expand
  // it once the lookup resolves (a visible flash). Instead we only update it once we have a
  // definitive answer, so the currently expanded group stays put while switching between siblings.
  const [activeParentId, setActiveParentId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedId) {
      setActiveParentId(null);
      return;
    }
    if (selfAsParent) {
      setActiveParentId(selfAsParent.child_count > 0 ? selfAsParent.id : null);
      return;
    }
    if (!selectedDetailQuery.isFetching && selectedDetailQuery.data) {
      setActiveParentId(selectedDetailQuery.data.parent_session_id ?? null);
    }
  }, [selectedId, selfAsParent, selectedDetailQuery.isFetching, selectedDetailQuery.data]);

  const activeChildrenQuery = useQuery({
    queryKey: queryKeys.messages.children(activeParentId ?? ''),
    queryFn: ({ signal }) => getChildSessions(activeParentId!, signal),
    enabled: Boolean(activeParentId),
    staleTime: 60_000,
  });

  const rows = useMemo(() => {
    const out: Row[] = [];
    const pushSession = (session: SessionSummary, topIndex: number) => {
      out.push({ kind: 'parent', session, topIndex });
      if (session.child_count > 0 && session.id === activeParentId) {
        if (activeChildrenQuery.isLoading) {
          out.push({ kind: 'child-loading', parentId: session.id, topIndex });
        } else {
          (activeChildrenQuery.data?.items ?? []).forEach((child) => {
            out.push({ kind: 'child', session: child, parentId: session.id, topIndex });
          });
        }
      }
    };

    // Pinned sessions always sort first (regardless of activity date) — group them under
    // their own header instead of folding them into the date buckets below, where they'd
    // make the date headers appear out of chronological order.
    let sawPinnedHeader = false;
    let lastDateLabel: string | null = null;
    sessions.forEach((session, topIndex) => {
      if (session.pinned) {
        if (!sawPinnedHeader) {
          out.push({ kind: 'group-header', label: 'Pinned', topIndex });
          sawPinnedHeader = true;
        }
      } else {
        const lastActivity = session.last_activity_at ?? session.started_at;
        const label = formatGroupDate(lastActivity, now);
        if (label !== lastDateLabel) {
          out.push({ kind: 'group-header', label, topIndex });
          lastDateLabel = label;
        }
      }
      pushSession(session, topIndex);
    });
    if (hasNextPage) out.push({ kind: 'loader', topIndex: sessions.length });
    return out;
  }, [sessions, activeParentId, activeChildrenQuery.isLoading, activeChildrenQuery.data, hasNextPage, now]);

  const scrollRef = useRef<HTMLDivElement>(null);

  // TanStack Virtual returns unstable functions by design; the React Compiler lint knows this.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const kind = rows[index]?.kind;
      if (kind === 'child') return SESSION_CHILD_ROW_HEIGHT;
      if (kind === 'group-header') return SESSION_GROUP_HEADER_HEIGHT;
      return SESSION_ROW_HEIGHT;
    },
    overscan: 8,
    getItemKey: (index) => rowKey(rows[index], index),
  });

  const virtualItems = virtualizer.getVirtualItems();
  const lastIndex = virtualItems.length ? virtualItems[virtualItems.length - 1]!.index : -1;

  useEffect(() => {
    if (lastIndex < 0 || !hasNextPage || isFetchingNextPage) return;
    const topIndex = rows[lastIndex]?.topIndex ?? sessions.length;
    if (topIndex >= sessions.length - LOAD_MORE_THRESHOLD) {
      void fetchNextPage();
    }
  }, [lastIndex, rows, sessions.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Reset scroll when filters change so we don't sit past the end of a shorter list.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [filters]);

  return (
    <>
      <Stack gap={8} p="md" style={{ borderBottom: '1px solid var(--astra-divider)' }}>
        <Group gap={8} wrap="nowrap">
          <PresetControl preset={preset} onSelect={setSources} />
          <TypeFilterMenu
            sources={sources}
            onChange={setSources}
            custom={preset === null}
            status={status}
            opened={typeMenuOpened}
            onOpenedChange={setTypeMenuOpened}
          />
        </Group>
        <Group gap={6} role="group" aria-label="Show chats">
          {RUN_FILTERS.map((filter) => {
            const count = filter.value === 'running' ? runCounts.running : filter.value === 'waiting' ? runCounts.waiting : 0;
            return (
              <UnstyledButton
                key={filter.value}
                aria-pressed={runFilter === filter.value}
                className={classes.filterChip}
                data-active={runFilter === filter.value || undefined}
                data-tone={filter.value}
                onClick={() => setRunFilter(filter.value)}
              >
                {filter.label}
                {count > 0 && <span className={classes.filterCount}>{count}</span>}
              </UnstyledButton>
            );
          })}
        </Group>
        {(showArchived || archivedCount > 0 || hiddenCount > 0) && (
        <div className={classes.headerMeta}>
          {showArchived ? (
            <UnstyledButton className={classes.archivedToggle} onClick={() => setShowArchived(false)}>
              <IconArrowLeft size={12} aria-hidden />
              Back to active
            </UnstyledButton>
          ) : archivedCount > 0 ? (
            <UnstyledButton className={classes.archivedToggle} onClick={() => setShowArchived(true)}>
              <IconArchive size={12} aria-hidden />
              Show {formatCount(archivedCount)} archived
            </UnstyledButton>
          ) : (
            <span />
          )}
          {hiddenCount > 0 && (
            // Always opens (never toggles): the menu's own outside-click close fires first on mousedown.
            <UnstyledButton className={classes.archivedToggle} onClick={() => setTypeMenuOpened(true)}>
              {formatCount(hiddenCount)} hidden by type
            </UnstyledButton>
          )}
        </div>
        )}
      </Stack>

      {noTypes ? (
        <Center p="xl">
          <Text size="sm" c="dimmed">
            No sessions.
          </Text>
        </Center>
      ) : query.isPending ? (
        <Center p="xl">
          <Loader size="sm" aria-label="Loading sessions" />
        </Center>
      ) : query.isError ? (
        <Stack align="center" p="xl" gap="xs">
          <Text size="sm" c="red">
            Failed to load sessions.
          </Text>
          <Button size="xs" variant="light" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </Stack>
      ) : sessions.length === 0 ? (
        <Center p="xl">
          <Text size="sm" c="dimmed">
            {runFilter === 'running' ? 'Nothing is running.' : runFilter === 'waiting' ? 'Nothing needs you.' : 'No sessions.'}
          </Text>
        </Center>
      ) : (
        <div ref={scrollRef} className={classes.scroller} data-testid="session-list-scroller">
          <div
            role="list"
            aria-label="Sessions"
            style={{ position: 'relative', width: '100%', height: virtualizer.getTotalSize() }}
          >
            {virtualItems.map((item) => {
              const row = rows[item.index];
              return (
                <div
                  key={item.key}
                  role="listitem"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  {!row ? null : row.kind === 'group-header' ? (
                    <div className={classes.groupHeader}>{row.label}</div>
                  ) : row.kind === 'parent' ? (
                    <SessionRow
                      session={row.session}
                      active={row.session.id === selectedId}
                      now={now}
                      runState={runStates.get(row.session.id)}
                      entering={row.session.id === enteringId}
                    />
                  ) : row.kind === 'child' ? (
                    <SessionChildRow session={row.session} active={row.session.id === selectedId} />
                  ) : row.kind === 'child-loading' ? (
                    <div className={classes.childIndent} style={{ height: SESSION_CHILD_ROW_HEIGHT }}>
                      <Loader size={12} aria-label="Loading sub-agents" />
                    </div>
                  ) : query.isFetchNextPageError ? (
                    <Center h="100%">
                      <Button size="xs" variant="subtle" onClick={() => void fetchNextPage()}>
                        Retry loading more
                      </Button>
                    </Center>
                  ) : (
                    <Center h="100%">
                      <Loader size="xs" aria-label="Loading more sessions" />
                    </Center>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
