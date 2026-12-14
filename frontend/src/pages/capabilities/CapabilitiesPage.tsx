import { useState } from 'react';
import { Pill, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconRefresh } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, isApiError } from '../../api/client';
import {
  Inventory, KeyValue, ListGroup, ListRow, Notice, PageBody, PageHeader, Section, StatusIcon,
} from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import { formatTokens } from '../../lib/format';
import { currentProfile } from '../../lib/profileScope';
import classes from './Capabilities.module.css';

type Evidence = boolean | null;
type Server = {
  name: string;
  status: string;
  description?: string | null;
  configured: boolean;
  reachable: Evidence;
  registered: Evidence;
  count: number;
  available: Evidence;
  last_success: string | null;
};
type CachedChat = {
  id: string | null;
  title?: string | null;
  model: string | null;
  tools: string[];
  compressions: number | null;
  threshold: number | null;
  context_tokens?: number | null;
  context_length?: number | null;
};
type Snapshot = {
  warning: string | null;
  servers: Server[];
  tools: string[] | null;
  context: {
    profile: string;
    workspace: string;
    memory: string[];
    skills: string[] | null;
    model: string | null;
    compression: Evidence;
    sessions: CachedChat[];
  };
};

const key = ['capabilities', currentProfile] as const;
const SHOWN = 6;
const CHECKS = ['configured', 'reachable', 'registered', 'available'] as const;

/** One server's overall state, for the phone row and its sentence. */
function overall(server: Server): { status: string; text: string } {
  if (server.reachable === false || server.configured === false) return { status: 'failed', text: 'Unreachable' };
  const values = CHECKS.map((check) => server[check]);
  if (values.every((v) => v === true)) return { status: 'completed', text: 'all checks pass' };
  if (values.some((v) => v === false)) return { status: 'waiting', text: server.available === false ? 'not available to new chats' : 'not registered' };
  return { status: 'queued', text: 'availability unknown' };
}

function Dots({ server }: { server: Server }) {
  return (
    <span className={classes.dots}>
      {CHECKS.map((check) => {
        const value = server[check];
        const word = value === null ? 'unknown' : value ? 'yes' : 'no';
        return (
          <Tooltip key={check} label={`${check[0]!.toUpperCase()}${check.slice(1)}: ${word}`} openDelay={300}>
            <span className={classes.dot} data-value={word} aria-label={`${check}: ${word}`} role="img" />
          </Tooltip>
        );
      })}
    </span>
  );
}

function clock(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function Servers({ servers, phone }: { servers: Server[]; phone: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? servers : servers.slice(0, SHOWN);
  const hidden = servers.slice(SHOWN);
  return (
    <Section
      label="MCP servers"
      count={servers.length}
      right={!phone && <span className={classes.legend}>dots: configured · reachable · registered · available</span>}
    >
      {!servers.length ? (
        <Text size="sm" c="dimmed">No MCP servers configured.</Text>
      ) : (
        <ListGroup label="MCP servers">
          {shown.map((server) => {
            const state = overall(server);
            if (phone) {
              return (
                <ListRow
                  key={server.name}
                  icon={<StatusIcon status={state.status} />}
                  title={server.name}
                  meta={
                    state.status === 'failed'
                      ? <span className={classes.bad}>{state.text}</span>
                      : <>{server.registered ? `${server.count} tools · ` : ''}{state.text}</>
                  }
                />
              );
            }
            return (
              <div key={server.name} role="listitem" className={classes.server}>
                <span className={classes.serverName}>{server.name}</span>
                <span className={classes.serverDescription}>{server.description ?? ''}</span>
                <Dots server={server} />
                <span className={classes.tools}>{server.registered ? `${server.count} tools` : '–'}</span>
                <span className={classes.when}>
                  {state.status === 'failed'
                    ? <span className={classes.bad}>unreachable</span>
                    : clock(server.last_success) ?? 'not seen'}
                </span>
              </div>
            );
          })}
          {hidden.length > 0 && (
            <div role="listitem" className={classes.more}>
              <UnstyledButton className={classes.link} onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show ${hidden.length} more · ${hidden.map((s) => s.name).join(', ')}`}
              </UnstyledButton>
            </div>
          )}
        </ListGroup>
      )}
    </Section>
  );
}

function Usage({ chat }: { chat: CachedChat }) {
  if (!chat.context_tokens || !chat.context_length) return <span className={classes.usageText}>usage unknown</span>;
  const fraction = Math.min(1, chat.context_tokens / chat.context_length);
  return (
    <span className={classes.usage} role="img" aria-label={`${Math.round(fraction * 100)}% of ${formatTokens(chat.context_length)} context`}>
      <span className={classes.usageTrack}><span className={classes.usageFill} style={{ width: `${fraction * 100}%` }} /></span>
      <span className={classes.usageText}>{Math.round(fraction * 100)}% of {formatTokens(chat.context_length)}</span>
    </span>
  );
}

export default function CapabilitiesPage() {
  const cache = useQueryClient();
  const phone = Boolean(useMediaQuery('(max-width: 48em)'));
  const query = useQuery({
    queryKey: key,
    enabled: currentProfile === 'default',
    queryFn: ({ signal }) => apiFetch<Snapshot>('/capabilities', { signal }),
    refetchOnWindowFocus: false,
  });
  const refresh = useMutation({
    mutationFn: () => apiFetch<Snapshot>('/capabilities/refresh', { method: 'POST' }),
    onSuccess: (data) => cache.setQueryData(key, data),
  });
  useContextAction({
    label: 'Refresh MCP',
    icon: IconRefresh,
    onClick: () => refresh.mutate(),
    loading: refresh.isPending,
    disabled: query.isFetching || currentProfile !== 'default',
  });
  const [stamp] = useState(() => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));

  if (currentProfile !== 'default') {
    return (
      <PageBody>
        <PageHeader title="Capabilities" />
        <Notice>Capabilities are inspected in the default bot only.</Notice>
      </PageBody>
    );
  }
  const data = query.data;
  const context = data?.context;
  return (
    <PageBody>
      <PageHeader
        title="Capabilities"
        description={<>What this bot can reach and what's loaded into its context.{data && <> Snapshot at {stamp}.</>}</>}
      />
      {query.isLoading && <Text size="sm" c="dimmed">Reading the worker's state…</Text>}
      {query.isError && <Notice status="failed">Couldn't read capabilities.</Notice>}
      {refresh.isError && (
        <Notice status={isApiError(refresh.error, 409) ? 'waiting' : 'failed'}>
          {isApiError(refresh.error, 409)
            ? 'The worker is busy. Refresh again once active turns finish.'
            : "Refresh failed. You're seeing the previous snapshot."}
        </Notice>
      )}
      {data?.warning && <Notice>{data.warning}</Notice>}
      {data && context && (
        <>
          <Servers servers={data.servers} phone={phone} />
          <div className={classes.columns}>
            <Section label="Context">
              <div className={classes.panel}>
                <KeyValue
                  items={[
                    { label: 'Profile', value: context.profile },
                    { label: 'Workspace', value: context.workspace, mono: true },
                    { label: 'Configured model', value: context.model ?? 'Unknown' },
                    {
                      label: 'Compression',
                      value: context.compression === null
                        ? 'Unknown'
                        : <span className={context.compression ? classes.good : undefined}>{context.compression ? 'On' : 'Off'}</span>,
                    },
                    {
                      label: 'Memory sources',
                      wide: true,
                      value: context.memory.length
                        ? <span className={classes.pills}>{context.memory.map((m) => <Pill key={m} size="sm" className={classes.pill}>{m.replace(/ \((present|configured)\)$/, '')}</Pill>)}</span>
                        : 'None found',
                    },
                  ]}
                />
              </div>
              <Inventory
                groups={[
                  { key: 'tools', title: 'Worker tools', names: data.tools },
                  { key: 'skills', title: 'Enabled skills', names: context.skills },
                ]}
              />
            </Section>
            <Section label="Cached chats">
              {context.sessions.length ? (
                <ListGroup label="Cached chats">
                  {context.sessions.map((chat, index) => (
                    <ListRow
                      key={chat.id ?? index}
                      to={chat.id ? `/chats/${encodeURIComponent(chat.id)}` : undefined}
                      title={chat.title?.trim() || 'Untitled chat'}
                      meta={
                        <>
                          {chat.model ?? 'Unknown model'}
                          {chat.compressions !== null && <> · {chat.compressions} compression{chat.compressions === 1 ? '' : 's'}</>}
                        </>
                      }
                      trailing={<Usage chat={chat} />}
                    />
                  ))}
                </ListGroup>
              ) : (
                <Text size="sm" c="dimmed">No chats are loaded in this worker right now.</Text>
              )}
              <Text size="xs" c="dimmed">
                Configuration and file presence don't prove prompt inclusion.
              </Text>
            </Section>
          </div>
        </>
      )}
    </PageBody>
  );
}
