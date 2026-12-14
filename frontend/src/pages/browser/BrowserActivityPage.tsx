import { useState } from 'react';
import { Anchor, Button, SegmentedControl, Table, Tabs, Text, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowUpRight, IconWorld } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { API_BASE, apiFetch } from '../../api/client';
import {
  EmptyState, ListGroup, ListRow, Notice, PageBody, PageHeader, StatusIcon, StepProgress,
} from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import { formatRelativeTime } from '../../lib/format';
import classes from './Browser.module.css';

type BrowserEvent = { step: number; state: string; ms: number; label?: string };
type Activity = {
  id: string;
  session_id: string;
  session_title?: string | null;
  turn_id: string;
  state: string;
  active: boolean;
  steps: number;
  started: number;
  current?: string | null;
  events: BrowserEvent[];
};

const SIGN_IN = new Set(['login required', 'handoff']);
const BROKEN = new Set(['timeout', 'disconnected', 'failed', 'cleanup failed']);

/** Browser lease states → the status map. */
function statusOf(state: string) {
  if (state === 'running') return 'running';
  if (SIGN_IN.has(state)) return 'waiting';
  if (BROKEN.has(state)) return 'failed';
  return 'completed';
}

function title(item: Activity) {
  return item.session_title?.trim() || 'Browser task';
}

function counts(item: Activity) {
  const failed = item.events.filter((e) => BROKEN.has(e.state)).length;
  const done = item.events.length - failed;
  const running = item.state === 'running' ? 1 : 0;
  // events keeps the last 12; steps counts them all.
  return { done: Math.max(done, item.steps - failed - running), failed, running, total: Math.max(item.steps, item.events.length + running) };
}

function ms(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;
}

function Viewer({ id, mode }: { id: string; mode: 'preview' | 'table' }) {
  const view = useQuery({
    queryKey: [API_BASE, 'browser-activity', id, mode],
    queryFn: ({ signal }) =>
      apiFetch<{ boxes?: [number, number, number, number, number][]; rows?: string[][] }>(`/browser-activity/${id}/${mode}`, { signal }),
    refetchInterval: mode === 'preview' ? 2000 : false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  });
  if (view.isError) return <Notice>This page is protected or no longer open. Only managed Chromium can be viewed.</Notice>;
  if (!view.data) return <Text size="sm" c="dimmed">Starting {mode === 'preview' ? 'preview' : 'extraction'}…</Text>;
  if (mode === 'table') {
    return view.data.rows?.length ? (
      <div className={classes.table}>
        <Table striped withRowBorders={false} fz="xs">
          <Table.Tbody>
            {view.data.rows.map((row, i) => (
              <Table.Tr key={i}>{row.map((cell, j) => <Table.Td key={j}>{cell}</Table.Td>)}</Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    ) : (
      <Text size="sm" c="dimmed">No table on this page that's safe to extract.</Text>
    );
  }
  return (
    <>
      <svg viewBox="0 0 800 450" role="img" aria-label="Live page layout" className={classes.preview}>
        <rect x="0" y="0" width="800" height="26" className={classes.chrome} />
        {view.data.boxes?.map(([x, y, w, h, kind], i) => (
          <rect key={i} x={800 * x} y={26 + 424 * y} width={800 * w} height={424 * h} rx={3} className={kind === 1 ? classes.focus : classes.box} />
        ))}
      </svg>
      <Text size="xs" c="dimmed">Layout only. Text and images are hidden for privacy. Refreshes every 2 s.</Text>
    </>
  );
}

function Steps({ item, limit }: { item: Activity; limit?: number }) {
  const [all, setAll] = useState(false);
  const rows = [
    ...item.events.map((e) => ({ key: `e${e.step}`, status: statusOf(e.state), label: e.label || `step ${e.step}`, time: ms(e.ms) })),
    ...(item.current ? [{ key: 'current', status: 'running', label: item.current, time: '' }] : []),
  ];
  const shown = limit && !all ? rows.slice(-limit) : rows;
  return (
    <div className={classes.steps}>
      {!limit && <div className="astraLabel">Steps</div>}
      {!rows.length && <Text size="sm" c="dimmed">No steps yet.</Text>}
      {shown.map((row) => (
        <div key={row.key} className={classes.step} data-current={row.status === 'running' || undefined}>
          <StatusIcon status={row.status} />
          <span className={classes.stepLabel}>{row.label}</span>
          <span className={classes.stepTime}>{row.time}</span>
        </div>
      ))}
      {limit && rows.length > limit && (
        <UnstyledButton className={classes.link} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length} steps`}
        </UnstyledButton>
      )}
    </div>
  );
}

function RunCard({ item, phone }: { item: Activity; phone: boolean }) {
  const [view, setView] = useState<string | null>(phone ? 'steps' : null);
  const chat = `/chats/${encodeURIComponent(item.session_id)}`;
  const broken = BROKEN.has(item.state);
  const panel = (mode: 'preview' | 'table') => (view === mode ? <Viewer key={mode} id={item.id} mode={mode} /> : null);
  return (
    <section className={classes.card} aria-label={title(item)}>
      <div className={classes.cardHead}>
        <StatusIcon status={statusOf(item.state)} />
        <div className={classes.cardTitle}>
          <div className={classes.name}>{title(item)}</div>
          <div className={classes.meta}>
            From <Anchor component={Link} to={chat} size="xs">{item.session_title || 'chat'}</Anchor>
            {' · '}started {formatRelativeTime(item.started)}
            {!phone && <> · <span className={classes.mono}>{item.turn_id.slice(0, 7)}</span></>}
          </div>
        </div>
        <span className={classes.progress}>
          <StepProgress variant={phone ? 'mini' : 'bar'} counts={counts(item)} barWidth={180} />
        </span>
      </div>
      {broken && (
        <div className={classes.notice}>
          <Notice status="failed">Check whether the last action succeeded before trying again in chat. Nothing was replayed.</Notice>
        </div>
      )}
      {phone ? (
        <Tabs value={view} onChange={setView} classNames={{ list: classes.tabs }}>
          <Tabs.List grow>
            <Tabs.Tab value="steps">Steps</Tabs.Tab>
            <Tabs.Tab value="preview">Preview</Tabs.Tab>
            <Tabs.Tab value="table">Table</Tabs.Tab>
          </Tabs.List>
          <div className={classes.pane}>
            {view === 'steps' && <Steps item={item} limit={2} />}
            {panel('preview')}
            {panel('table')}
          </div>
        </Tabs>
      ) : (
        <div className={classes.body}>
          <Steps item={item} />
          <div className={classes.viewer}>
            <Tabs value={view} onChange={setView} classNames={{ list: classes.tabs }}>
              <Tabs.List>
                <Tabs.Tab value="preview">Live preview</Tabs.Tab>
                <Tabs.Tab value="table">Extract table</Tabs.Tab>
              </Tabs.List>
            </Tabs>
            <div className={classes.pane}>
              {view ? panel(view as 'preview' | 'table') : (
                <Text size="sm" c="dimmed">Open Live preview to watch the page layout, or Extract table to read a table from it. Nothing starts until you do.</Text>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SignIn({ item, phone }: { item: Activity; phone: boolean }) {
  return (
    <section className={classes.card} aria-label={`Sign-in needed: ${title(item)}`}>
      <div className={classes.signIn}>
        <StatusIcon status="waiting" />
        <div className={classes.cardTitle}>
          <div className={classes.name}>Sign-in needed · {title(item)}</div>
          <div className={classes.meta}>
            {item.state === 'handoff' ? 'Approve on your device, then tell the agent to continue.' : 'Use the secure sign-in prompt in chat.'} Never paste credentials into chat.
          </div>
        </div>
        <Button size={phone ? 'sm' : 'xs'} variant="light" color="sand" fullWidth={phone} component={Link} to={`/chats/${encodeURIComponent(item.session_id)}`}>
          Open chat
        </Button>
      </div>
    </section>
  );
}

export default function BrowserActivityPage() {
  const phone = Boolean(useMediaQuery('(max-width: 48em)'));
  const [show, setShow] = useState<'active' | 'recent'>('active');
  const activity = useQuery({
    queryKey: [API_BASE, 'browser-activity'],
    queryFn: ({ signal }) => apiFetch<Activity[]>('/browser-activity', { signal }),
    refetchInterval: 3000,
  });
  const active = (activity.data ?? []).filter((item) => item.active);
  const recent = (activity.data ?? []).filter((item) => !item.active);
  const first = active[0];
  useContextAction({
    label: 'Open active chat',
    icon: IconArrowUpRight,
    to: first ? `/chats/${encodeURIComponent(first.session_id)}` : '/chats',
    disabled: !first,
  });

  return (
    <PageBody>
      <PageHeader title="Browser" description="Managed Chromium runs started from your chats. Previews start only when you open them.">
        <SegmentedControl
          size="xs"
          withItemsBorders={false}
          value={show}
          onChange={(value) => setShow(value as 'active' | 'recent')}
          data={[{ value: 'active', label: `Active ${active.length}` }, { value: 'recent', label: 'Recent' }]}
          aria-label="Show"
        />
      </PageHeader>
      {activity.isError && <Notice status="failed">Browser activity is unavailable right now.</Notice>}
      {activity.isPending && <Text size="sm" c="dimmed">Loading…</Text>}
      {activity.data && show === 'active' && (
        active.length ? (
          active.map((item) => (SIGN_IN.has(item.state)
            ? <SignIn key={item.id} item={item} phone={phone} />
            : <RunCard key={item.id} item={item} phone={phone} />))
        ) : (
          <EmptyState icon={<IconWorld size={18} />} title="No browser running">
            When a chat drives the managed browser, its steps and a privacy-safe preview appear here.
          </EmptyState>
        )
      )}
      {activity.data && show === 'recent' && (
        recent.length ? (
          <ListGroup label="Recent browser runs">
            {recent.map((item) => (
              <ListRow
                key={item.id}
                to={`/chats/${encodeURIComponent(item.session_id)}`}
                icon={<StatusIcon status={statusOf(item.state)} />}
                title={title(item)}
                meta={<>{item.steps} step{item.steps === 1 ? '' : 's'} · {item.state === 'ready' ? 'finished' : item.state} · {formatRelativeTime(item.started)}</>}
              />
            ))}
          </ListGroup>
        ) : (
          <EmptyState icon={<IconWorld size={18} />}>Finished browser runs show up here.</EmptyState>
        )
      )}
    </PageBody>
  );
}
