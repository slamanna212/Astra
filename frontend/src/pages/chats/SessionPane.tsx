import { ActionIcon, Anchor, Badge, Box, Button, Center, Divider, Drawer, Group, Loader, Menu, SegmentedControl, Stack, Text, Textarea, Tooltip, UnstyledButton } from '@mantine/core';
import { TurnIdentity } from './TurnIdentity';
import { notifications } from '@mantine/notifications';
import {
  IconArchive,
  IconAdjustmentsHorizontal,
  IconListCheck,
  IconFolders,
  IconPlus,
  IconCopy,
  IconDotsVertical,
  IconDownload,
  IconEyeOff,
  IconFileCode,
  IconFileText,
  IconGitBranch,
  IconPencil,
  IconPin,
  IconPinFilled,
  IconRefresh,
  IconStarFilled,
  IconTrash,
  type Icon as TablerIcon,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { answerChat, approveChat, chatStreamUrl, compactChat, getChatOptions, sendChat, steerChat, stopChat, type ChatStreamEvent, type ReasoningEffort } from '../../api/chat';
import { uploadFile } from '../../api/files';
import { listSkills } from '../../api/skills';
import { isApiError } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { deleteSession, getSession, recoverSessionContext, updateSession } from '../../api/sessions';
import { listAllMessages } from '../../api/messages';
import { SourceBadge } from '../../components/SourceBadge';
import { formatCost, formatCount, formatTokens, formatTps, sessionTitle } from '../../lib/format';
import {
  conversationExportBlob,
  createConversationExport,
  exportFilename,
  type ConversationExportFormat,
} from '../../lib/conversationExport';
import {
  CHAT_RECONNECT_DELAYS_MS,
  clearChatRecovery,
  loadChatRecovery,
  saveChatRecovery,
} from '../../lib/chatRecovery';
import { saveComposerDraft, useComposerDraft } from '../../lib/composerDrafts';
import { enqueueBusyTurnMessage, loadBusyTurnQueue, removeBusyTurnMessage, type QueuedTurnMessage } from '../../lib/busyTurnQueue';
import { ACTIVITY_MODES, setChatActivityMode, useChatActivityMode, useUiPreferences, type ActivityDisplayMode } from '../../lib/uiPreferences';
import { appendLiveActivity, parseLiveActivityData, type LiveActivityEvent } from '../../lib/liveActivity';
import { filterAndGroupSkills, type SkillCommandExchange } from '../../lib/skillSlashCommand';
import { refreshMessages } from '../../lib/refreshMessages';
import { Transcript } from './transcript/Transcript';
import { TaskDrawer } from './workspace/TaskDrawer';
import { WorkspaceScope } from './workspace/Workspace';
import { ChatComposer } from './ChatComposer';
import { ComposerTop } from './ComposerTop';
import { useContextAction, useHeaderTitle } from '../../layout/contextAction';
import { Notice } from '../../components/ui/Notice';
import { useNewChat } from '../../layout/useNewChat';
import { useMediaQuery } from '@mantine/hooks';
import { ApprovalCard, ClarifyCard } from './transcript/InlinePrompts';
import type { LiveTurn } from '../../lib/liveTurn';
import type { ActivityBlock } from '../../lib/turnBlocks';
import classes from './SessionPane.module.css';

const EMPTY_SKILL_COMMANDS: SkillCommandExchange[] = [];
/** Prefilled by a failed turn's "Resume from checkpoint"; completed steps are already saved. */
type Interrupted = { goal: string; token: string; uncertain: string[]; events: Record<string, string>[] };

const RESUME_PROMPT = 'Resume from the last checkpoint: keep the steps that already completed and continue the task.';

/** Clean / Standard / Diagnostic for this chat; Settings → Chat sets the default. */
function ActivityModeControl({ sessionId, value, fullWidth }: { sessionId: string; value: ActivityDisplayMode; fullWidth?: boolean }) {
  return (
    <SegmentedControl
      size="xs"
      fullWidth={fullWidth}
      aria-label="Activity display"
      value={value}
      onChange={(mode) => setChatActivityMode(sessionId, mode as ActivityDisplayMode)}
      data={ACTIVITY_MODES.map((mode) => ({ value: mode, label: mode[0]!.toUpperCase() + mode.slice(1) }))}
    />
  );
}

function ExportItems({ onExport }: { onExport: (format: ConversationExportFormat) => void }) {
  return (
    <>
      <Menu.Item leftSection={<IconFileText size={15} />} onClick={() => onExport('markdown')}>Markdown</Menu.Item>
      <Menu.Item leftSection={<IconFileCode size={15} />} onClick={() => onExport('json')}>JSON</Menu.Item>
      <Menu.Item leftSection={<IconFileText size={15} />} onClick={() => onExport('pdf')}>PDF</Menu.Item>
    </>
  );
}

/** One ≥44px row in the phone Chat options sheet. */
function SheetRow({ icon: Icon, label, onClick, to }: { icon: TablerIcon; label: string; onClick?: () => void; to?: string }) {
  const body = (
    <Group gap="sm" wrap="nowrap">
      <Icon size={18} stroke={1.7} color="var(--astra-text-dim)" />
      <Text size="sm" c="var(--astra-text)">{label}</Text>
    </Group>
  );
  return to
    ? <UnstyledButton component={Link} to={to} className={classes.sheetRow}>{body}</UnstyledButton>
    : <UnstyledButton onClick={onClick} className={classes.sheetRow}>{body}</UnstyledButton>;
}

/** The conversation's metadata as label/value rows, for the phone header menu. */
function SessionDetails({ source, rows, parent }: { source: ReactNode; rows: [string, string][]; parent: ReactNode }) {
  const row = (label: string, value: ReactNode) => (
    <Group key={label} gap="xs" wrap="nowrap" justify="space-between" px="sm" py={3}>
      <Text fz={12} c="dimmed" style={{ flexShrink: 0 }}>{label}</Text>
      <Text component="div" fz={12} ta="right" truncate="end" style={{ minWidth: 0 }}>{value}</Text>
    </Group>
  );
  return (
    <Box pb={4}>
      {row('Source', source)}
      {rows.map(([label, value]) => row(label, value))}
      {parent && row('Parent', parent)}
    </Box>
  );
}

/** ``sessionId`` lets a caller render a specific conversation outside the `/chats/:id` route. */
export default function SessionPane({ sessionId: sessionIdProp }: { sessionId?: string } = {}) {
  const { sessionId: routeSessionId = '' } = useParams();
  const sessionId = sessionIdProp ?? routeSessionId;
  const [searchParams, setSearchParams] = useSearchParams();
  const openTasks = () => {
    setOptionsOpen(false);
    const next = new URLSearchParams(searchParams);
    next.set('task', '');
    next.delete('item');
    setSearchParams(next);
  };
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [running, setRunning] = useState(false);
  const [turnState, setTurnState] = useState<{ sessionId: string; known: boolean }>({ sessionId, known: false });
  const [clarify, setClarify] = useState<{ id: number; question: string; choices: unknown[] | null } | null>(null);
  const [approval, setApproval] = useState<{ request_id: string; command?: string; description?: string } | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [liveTps, setLiveTps] = useState<number | null>(null);
  const [turnTps, setTurnTps] = useState<{ tps: number; outputTokens: number } | null>(null);
  const [work, setWork] = useState<{ sessionId: string; record: Interrupted } | null>(null);
  const interrupted = work?.sessionId === sessionId ? work.record : null;
  const [review, setReview] = useState('');
  const [draft, setDraft] = useComposerDraft(sessionId);
  // Structured messages must start on the first line and target exactly one task.
  const insertDraft = (text: string) => {
    if (!draft.trim() || window.confirm('Replace the current draft? Nothing will be sent.')) setDraft(text);
  };
  const [exportingFormat, setExportingFormat] = useState<ConversationExportFormat | null>(null);
  // `undefined` = no choice made in this session yet; `null` = explicit "use config default".
  const [modelChoice, setModelChoice] = useState<{ sessionId: string; model?: string | null; provider?: string | null }>({ sessionId });
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort | null>(null);
  const [queueState, setQueueState] = useState<{ sessionId: string; messages: QueuedTurnMessage[] }>(() => ({
    sessionId,
    messages: loadBusyTurnQueue(sessionId),
  }));
  const [liveTurn, setLiveTurn] = useState<{ sessionId: string; turn: LiveTurn } | null>(null);
  const [liveLeading, setLiveLeading] = useState<ActivityBlock | null>(null);
  const liveTurnRef = useRef<LiveTurn | null>(null);
  const sendingRef = useRef(false);
  const sendGeneration = useRef(0);
  const queueEpoch = useRef(0);
  const [reconciling, setReconciling] = useState(false);
  const [compaction, setCompaction] = useState<{ phase: 'running' | 'done'; message: string } | null>(null);
  const [turnError, setTurnError] = useState<{ message: string; recoveryAvailable: boolean } | null>(null);
  const [skillCommandState, setSkillCommandState] = useState<{ sessionId: string; items: SkillCommandExchange[] }>({
    sessionId,
    items: [],
  });
  const [recoveringContext, setRecoveringContext] = useState(false);
  const raf = useRef<number | null>(null);
  const pendingText = useRef('');
  const pendingReasoning = useRef('');
  const pendingLiveEvents = useRef<LiveActivityEvent[]>([]);
  const pendingTps = useRef<number | null>(null);
  const streamingRef = useRef('');
  const reasoningRef = useRef('');
  const liveEventsRef = useRef<LiveActivityEvent[]>([]);
  const runningRef = useRef(false);
  const lastEventIdRef = useRef(0);
  const retryNowRef = useRef<() => void>(() => {});
  const retryHistoryRef = useRef<() => void>(() => {});
  const drainingQueueRef = useRef<{ sessionId: string; messageId: string } | null>(null);
  const skillCommandIdRef = useRef(0);
  const prefs = useUiPreferences();
  const displayMode = useChatActivityMode(sessionId);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const newChat = useNewChat();
  const phone = useMediaQuery('(max-width: 47.99em)') ?? false;
  const queuedMessages = queueState.sessionId === sessionId ? queueState.messages : loadBusyTurnQueue(sessionId);
  const turnStateKnown = turnState.sessionId === sessionId && turnState.known;
  const skillCommands = skillCommandState.sessionId === sessionId ? skillCommandState.items : EMPTY_SKILL_COMMANDS;
  const highlightParam = searchParams.get('m');
  const highlightMessageId = highlightParam && /^\d+$/.test(highlightParam) ? Number(highlightParam) : undefined;

  const query = useQuery({
    queryKey: queryKeys.sessions.detail(sessionId),
    queryFn: ({ signal }) => getSession(sessionId, signal),
    enabled: sessionId !== '',
  });
  const options = useQuery({
    queryKey: ['chat-options', sessionId],
    queryFn: ({ signal }) => getChatOptions(sessionId, signal),
    enabled: sessionId !== '',
  });
  const patchSession = useMutation({
    mutationFn: (body: Parameters<typeof updateSession>[1]) => updateSession(sessionId, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.sessions.detail(sessionId), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.lists() });
    },
  });
  const removeSession = useMutation({
    mutationFn: () => deleteSession(sessionId),
    onSuccess: () => {
      saveComposerDraft(sessionId, '');
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all });
      navigate('/chats', { replace: true });
    },
  });

  const handoff = useLocation().state?.taskModel as typeof modelChoice | undefined;
  const choice = modelChoice.sessionId === sessionId && modelChoice.model !== undefined
    ? modelChoice : handoff?.sessionId === sessionId ? handoff : { sessionId };
  const sessionModel = options.data?.session_model ?? null;
  const selectedModel = choice.model === undefined ? (sessionModel ?? options.data?.default_model ?? null) : choice.model;
  const selectedProvider = choice.provider === undefined
    ? (sessionModel ? (options.data?.session_provider ?? null) : (options.data?.default_provider ?? null))
    : choice.provider;
  const setModel = (value: string | null) => setModelChoice((prev) => ({ ...(prev.sessionId === sessionId ? prev : { sessionId }), model: value }));
  const setProvider = (value: string | null) => setModelChoice((prev) => ({ ...(prev.sessionId === sessionId ? prev : { sessionId }), provider: value }));

  useEffect(() => {
    if (!running || !sessionId) return;
    // Child sessions may be saved after the delegation callback; some Hermes
    // versions do not emit subagent callbacks at all. Discover them during the turn.
    // Only this chat's children: sub-agents are not in the chat list, and the list's live
    // state comes from the active-turns poll, so the whole list is refreshed at turn end only.
    const timer = window.setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.children(sessionId), exact: true });
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [running, sessionId, queryClient]);

  useEffect(() => {
    let disposed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let persistTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let opened = false;
    let reconcileTurn = true;
    let observedIdle = false;
    let reconnecting = false;
    let turnVersion = 0;
    let refreshQueue = Promise.resolve(true);
    const refreshController = new AbortController();

    const recovered = loadChatRecovery(sessionId);
    streamingRef.current = recovered?.streaming ?? '';
    reasoningRef.current = recovered?.reasoning ?? '';
    liveEventsRef.current = recovered?.events?.length
      ? recovered.events
      : [
          ...(recovered?.reasoning ? [{ kind: 'reasoning' as const, text: recovered.reasoning }] : []),
          ...(recovered?.activity ?? []).map((text) => ({ kind: 'tool' as const, data: { value: text } })),
          ...(recovered?.streaming ? [{ kind: 'assistant' as const, text: recovered.streaming }] : []),
        ];
    runningRef.current = recovered !== null;
    sendGeneration.current++;
    // Reset the previous route’s in-flight send while restoring persisted state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReconciling(false);
    sendingRef.current = false;
    liveTurnRef.current = recovered ? { userText: null, answer: recovered.streaming, reasoning: recovered.reasoning, events: liveEventsRef.current, state: 'reconnecting' } : null;
    setLiveTurn(liveTurnRef.current ? { sessionId, turn: liveTurnRef.current } : null);
    lastEventIdRef.current = recovered?.lastEventId ?? 0;
    pendingText.current = '';
    pendingReasoning.current = '';
    pendingLiveEvents.current = [];
    pendingTps.current = null;
    // Synchronize React with session-scoped browser recovery state when the route changes.
    setRunning(runningRef.current);
    setCompaction(null);
    setTurnError(null);
    setRecoveringContext(false);
    setConnection('connecting');
    setTurnState({ sessionId, known: false });
    setReconnectAttempt(0);
    setLiveTps(null);

    const persist = () => {
      if (persistTimer !== null) clearTimeout(persistTimer);
      persistTimer = null;
      if (!runningRef.current) return;
      saveChatRecovery(sessionId, {
        lastEventId: lastEventIdRef.current,
        streaming: streamingRef.current + pendingText.current,
        reasoning: reasoningRef.current + pendingReasoning.current,
        activity: [],
        events: appendLiveActivity(liveEventsRef.current, pendingLiveEvents.current),
      });
    };
    const schedulePersist = () => {
      if (persistTimer === null) persistTimer = setTimeout(persist, 1_000);
    };
    const flush = () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
      if (pendingText.current) {
        const next = pendingText.current;
        pendingText.current = '';
        streamingRef.current += next;
      }
      if (pendingReasoning.current) {
        const next = pendingReasoning.current;
        pendingReasoning.current = '';
        reasoningRef.current += next;
      }
      if (pendingLiveEvents.current.length > 0) {
        const additions = pendingLiveEvents.current;
        pendingLiveEvents.current = [];
        liveEventsRef.current = appendLiveActivity(liveEventsRef.current, additions);
      }
      if (pendingTps.current !== null) {
        setLiveTps(pendingTps.current);
        pendingTps.current = null;
      }
      if (liveTurnRef.current) {
        liveTurnRef.current = { ...liveTurnRef.current, answer: streamingRef.current, reasoning: reasoningRef.current, events: liveEventsRef.current };
        setLiveTurn({ sessionId, turn: liveTurnRef.current });
      }
      schedulePersist();
    };
    const schedule = () => {
      if (raf.current === null) raf.current = requestAnimationFrame(flush);
    };
    const refreshCanonical = (reconcile = false) => {
      // A turn changes this session and the sidebar, but not unrelated details or archive counts.
      // Sidebar requests must not delay replacing the live response with durable messages.
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.detail(sessionId), exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.lists() });
      refreshQueue = refreshQueue.then(async () => {
        if (disposed) return false;
        try {
          await refreshMessages(queryClient, sessionId, { reconcile, signal: refreshController.signal });
          return true;
        } catch {
          if (!disposed) notifications.show({ color: 'sand', message: 'Could not refresh the conversation. Reload the page to retry.' });
          return false;
        }
      });
      return refreshQueue;
    };
    // Hermes flushes the assistant/tool rows to state.db before announcing `tool.completed`, so
    // each completion marks a point up to which the live stream is already durable. Pull those rows
    // in and trim the live turn back to what came after the mark, so saved history takes over
    // as soon as it exists instead of only at turn end.
    let durableMark: { answer: number; reasoning: number; events: number; version: number } | null = null;
    let midTurnTimer: ReturnType<typeof setTimeout> | null = null;
    const syncDurable = () => {
      midTurnTimer = null;
      const mark = durableMark;
      durableMark = null;
      if (!mark || !runningRef.current || mark.version !== turnVersion) return;
      const { version } = mark;
      refreshQueue = refreshQueue.then(async () => {
        if (disposed) return false;
        let added: boolean;
        try {
          added = await refreshMessages(queryClient, sessionId, { signal: refreshController.signal });
        } catch {
          return true; // best effort; the end-of-turn refresh still reconciles
        }
        if (!added || disposed || !runningRef.current || turnVersion !== version) return true;
        flush();
        streamingRef.current = streamingRef.current.slice(mark.answer);
        reasoningRef.current = reasoningRef.current.slice(mark.reasoning);
        liveEventsRef.current = liveEventsRef.current.slice(mark.events);
        if (durableMark) {
          durableMark = {
            ...durableMark,
            answer: Math.max(0, durableMark.answer - mark.answer),
            reasoning: Math.max(0, durableMark.reasoning - mark.reasoning),
            events: Math.max(0, durableMark.events - mark.events),
          };
        }
        if (liveTurnRef.current) {
          liveTurnRef.current = {
            ...liveTurnRef.current,
            userText: null,
            answer: streamingRef.current,
            reasoning: reasoningRef.current,
            events: liveEventsRef.current,
          };
          setLiveTurn({ sessionId, turn: liveTurnRef.current });
        }
        persist();
        return true;
      });
    };
    const markDurable = () => {
      flush();
      durableMark = {
        answer: streamingRef.current.length,
        reasoning: reasoningRef.current.length,
        events: liveEventsRef.current.length,
        version: turnVersion,
      };
      if (midTurnTimer === null) midTurnTimer = setTimeout(syncDurable, 250);
    };
    // The sidebar's live dot polls; nudge it on turn transitions so this chat's dot flips now.
    const refreshActive = () => void queryClient.invalidateQueries({ queryKey: queryKeys.chat.active() });
    const terminal = (reconcile = reconcileTurn) => {
      sendGeneration.current++;
      sendingRef.current = false;
      queueEpoch.current++;
      setReconciling(true);
      flush();
      refreshActive();
      if (liveTurnRef.current) {
        // Keep the final streamed text across reloads until durable history confirms it.
        saveChatRecovery(sessionId, {
          lastEventId: lastEventIdRef.current,
          streaming: streamingRef.current,
          reasoning: reasoningRef.current,
          activity: [],
          events: liveEventsRef.current,
        });
      }
      setLiveTps(null);
      runningRef.current = false;
      observedIdle = true;
      setRunning(false);
      setClarify(null);
      setApproval(null);
      if (liveTurnRef.current) {
        liveTurnRef.current = { ...liveTurnRef.current, state: 'finishing' };
        setLiveTurn({ sessionId, turn: liveTurnRef.current });
      }
      const finishedVersion = turnVersion;
      const retireLiveTurn = () => {
        setReconciling(false);
        streamingRef.current = '';
        reasoningRef.current = '';
        liveEventsRef.current = [];
        liveTurnRef.current = null;
        setLiveTurn(null);
      };
      const settled = () => !disposed && !runningRef.current && turnVersion === finishedVersion;
      void refreshCanonical(reconcile).then((refreshed) => {
        if (!settled()) return;
        if (refreshed) {
          clearChatRecovery(sessionId);
          retireLiveTurn();
          return;
        }
        // The streamed text is real, but Astra could not confirm it against saved history. Keep
        // what the reader already has, stop claiming the turn is still finishing, and offer a retry
        // rather than leaving a permanently "Finishing" row.
        if (liveTurnRef.current) {
          liveTurnRef.current = { ...liveTurnRef.current, state: 'unreconciled' };
          setLiveTurn({ sessionId, turn: liveTurnRef.current });
        }
        retryHistoryRef.current = () => {
          void refreshCanonical(true).then((recovered) => {
            if (recovered && settled()) {
              clearChatRecovery(sessionId);
              retireLiveTurn();
            }
          });
        };
      });
    };
    const finish = (event: Event) => {
      if (event instanceof MessageEvent && event.data) {
        const payload = JSON.parse(event.data) as { late_steer?: string | null; tps?: number; output_tokens?: number };
        if (payload.late_steer) {
          const late = payload.late_steer;
          setDraft((value) => value && value !== late ? `${value}\n${late}` : late);
        }
        setTurnTps(payload.tps !== undefined && payload.output_tokens !== undefined
          ? { tps: payload.tps, outputTokens: payload.output_tokens }
          : null);
      }
      terminal();
    };

    const rememberEvent = (event: Event) => {
      const id = Number((event as MessageEvent).lastEventId);
      if (Number.isSafeInteger(id) && id > lastEventIdRef.current) lastEventIdRef.current = id;
      schedulePersist();
    };
    const tracked = (handler: (event: Event) => void) => (event: Event) => {
      if (disposed || event.currentTarget !== source) return;
      rememberEvent(event);
      handler(event);
    };

    const connect = () => {
      if (disposed) return;
      source?.close();
      const currentSource = new EventSource(chatStreamUrl(sessionId, lastEventIdRef.current));
      source = currentSource;
      currentSource.onopen = () => {
        if (disposed || source !== currentSource) return;
        reconnecting = reconnecting || opened || attempt > 0;
        opened = true;
        attempt = 0;
        setReconnectAttempt(0);
        setConnection('live');
      };
      currentSource.addEventListener('state', tracked((event) => {
        const state = JSON.parse((event as MessageEvent).data) as { running: boolean; recovery_available?: boolean; interrupted?: Interrupted };
        setWork(state.interrupted ? { sessionId, record: state.interrupted } : null);
        setReview('');
        setTurnState({ sessionId, known: true });
        const needsRecovery = reconnecting || recovered !== null || runningRef.current;
        if (!state.running && sendingRef.current) return;
        observedIdle = !state.running;
        runningRef.current = state.running;
        setRunning(state.running);
        if (state.recovery_available) {
          setTurnError({
            message: 'The conversation is too large to compress safely in place.',
            recoveryAvailable: true,
          });
        }
        // A missed terminal frame is recovered from durable canonical history.
        if (!state.running && needsRecovery && !sendingRef.current) terminal(true);
        else if (state.running) {
          if (liveTurnRef.current) {
            liveTurnRef.current = { ...liveTurnRef.current, state: 'running' };
            setLiveTurn({ sessionId, turn: liveTurnRef.current });
          }
          if (reconnecting || recovered !== null) {
            reconcileTurn = true;
            void refreshCanonical(true);
          }
          schedulePersist();
        }
        reconnecting = false;
      }));
      currentSource.addEventListener('started', tracked((event) => {
        setWork(null);
        refreshActive();
        const payload = JSON.parse((event as MessageEvent).data) as { operation?: string };
        queueEpoch.current++;
        turnVersion += 1;
        // A missing operation is compatible with older servers, whose turns may rewind history.
        reconcileTurn = payload.operation !== 'chat' || !observedIdle;
        observedIdle = false;
        runningRef.current = true;
        setTurnState({ sessionId, known: true });
        if (!sendingRef.current) {
          streamingRef.current = '';
          reasoningRef.current = '';
          liveEventsRef.current = [];
          pendingText.current = '';
          pendingReasoning.current = '';
          pendingLiveEvents.current = [];
        }
        liveTurnRef.current = {
          userText: liveTurnRef.current?.userText ?? null,
          answer: streamingRef.current,
          reasoning: reasoningRef.current,
          events: liveEventsRef.current,
          state: 'running',
          startedAt: liveTurnRef.current?.startedAt ?? Date.now(),
        };
        setLiveTurn({ sessionId, turn: liveTurnRef.current });
        pendingTps.current = null;
        setRunning(true);
        setLiveTps(null);
        setTurnTps(null);
        setTurnError(null);
        setCompaction(payload.operation === 'compact'
          ? { phase: 'running', message: 'Compacting context — summarizing earlier conversation…' }
          : null);
        persist();
      }));
      currentSource.addEventListener('delta', tracked((event) => {
        const data = JSON.parse((event as MessageEvent).data) as ChatStreamEvent & { text: string; tps?: number };
        pendingText.current += data.text;
        pendingLiveEvents.current.push({ kind: 'assistant', text: data.text });
        if (data.tps !== undefined) pendingTps.current = data.tps;
        schedule();
      }));
      currentSource.addEventListener('reasoning', tracked((event) => {
        const data = JSON.parse((event as MessageEvent).data) as { text: string; tps?: number };
        pendingReasoning.current += data.text;
        pendingLiveEvents.current.push({ kind: 'reasoning', text: data.text });
        if (data.tps !== undefined) pendingTps.current = data.tps;
        schedule();
      }));
      currentSource.addEventListener('commentary', tracked((event) => {
        const data = JSON.parse((event as MessageEvent).data) as { text: string };
        pendingLiveEvents.current.push({ kind: 'commentary', text: data.text });
        schedule();
      }));
      currentSource.addEventListener('phase', tracked((event) => {
        pendingLiveEvents.current.push({ kind: 'phase', data: parseLiveActivityData((event as MessageEvent).data) });
        schedule();
      }));
      currentSource.addEventListener('clarify', tracked((event) => {
        refreshActive();
        setClarify(JSON.parse((event as MessageEvent).data) as { id: number; question: string; choices: unknown[] | null });
      }));
      currentSource.addEventListener('clarify_resolved', tracked((event) => {
        refreshActive();
        const { id } = JSON.parse((event as MessageEvent).data) as { id: number };
        setClarify((current) => (current?.id === id ? null : current));
      }));
      currentSource.addEventListener('approval', tracked((event) => {
        refreshActive();
        setApproval(JSON.parse((event as MessageEvent).data) as { request_id: string; command?: string; description?: string });
      }));
      currentSource.addEventListener('approval_resolved', tracked(() => {
        refreshActive();
        setApproval(null);
      }));
      currentSource.addEventListener('tool', tracked((event) => {
        const data = parseLiveActivityData((event as MessageEvent).data);
        pendingLiveEvents.current.push({ kind: 'tool', data });
        if (data.event === 'tool.completed') markDurable();
        else schedule();
      }));
      currentSource.addEventListener('subagent', tracked((event) => {
        pendingLiveEvents.current.push({ kind: 'subagent', data: parseLiveActivityData((event as MessageEvent).data) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages.children(sessionId), exact: true });
        schedule();
      }));
      currentSource.addEventListener('status', tracked((event) => {
        const payload = JSON.parse((event as MessageEvent).data) as { kind?: string; message?: string };
        pendingLiveEvents.current.push({ kind: 'status', data: { message: payload.message ?? payload.kind ?? 'Status' } });
        schedule();
        if (payload.kind === 'compacting') {
          reconcileTurn = true;
          setCompaction({ phase: 'running', message: payload.message || 'Compacting context…' });
        } else if (payload.kind === 'compacted') {
          reconcileTurn = true;
          setCompaction({ phase: 'done', message: payload.message || 'Context compaction complete.' });
        }
      }));
      currentSource.addEventListener('compaction', tracked((event) => {
        reconcileTurn = true;
        const payload = JSON.parse((event as MessageEvent).data) as { before_messages?: number; after_messages?: number };
        const counts = payload.before_messages !== undefined && payload.after_messages !== undefined
          ? ` (${payload.before_messages} → ${payload.after_messages} active messages)`
          : '';
        setCompaction({ phase: 'done', message: `Context compaction complete${counts}.` });
      }));
      currentSource.addEventListener('done', tracked(finish));
      currentSource.addEventListener('cancel', tracked(finish));
      currentSource.addEventListener('error', (event) => {
        if (disposed || source !== currentSource) return;
        if (event instanceof MessageEvent && event.data) {
          rememberEvent(event);
          const payload = JSON.parse(event.data) as { message?: string; error_type?: string; recovery_available?: boolean };
          setTurnError({
            message: payload.message || 'The Hermes turn failed.',
            recoveryAvailable: payload.error_type === 'compression_exhausted' || payload.recovery_available === true,
          });
          if (payload.error_type === 'compaction_failed') setCompaction(null);
          finish(event);
          return;
        }
        currentSource.close();
        if (disposed || source !== currentSource || retryTimer !== null) return;
        queueEpoch.current++;
        source = null;
        setTurnState({ sessionId, known: false });
        setConnection('reconnecting');
        if (liveTurnRef.current) {
          liveTurnRef.current = { ...liveTurnRef.current, state: 'reconnecting' };
          setLiveTurn({ sessionId, turn: liveTurnRef.current });
        }
        reconnecting = true;
        reconcileTurn = true;
        const index = Math.min(attempt, CHAT_RECONNECT_DELAYS_MS.length - 1);
        const delay = CHAT_RECONNECT_DELAYS_MS[index];
        attempt += 1;
        setReconnectAttempt(index + 1);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          connect();
        }, delay);
      });
    };

    retryNowRef.current = () => {
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      reconnecting = true;
      connect();
    };
    connect();
    const invalidatePending = () => { queueEpoch.current++; sendGeneration.current++; };
    return () => {
      invalidatePending();
      disposed = true;
      refreshController.abort();
      source?.close();
      if (retryTimer !== null) clearTimeout(retryTimer);
      if (persistTimer !== null) clearTimeout(persistTimer);
      if (midTurnTimer !== null) clearTimeout(midTurnTimer);
      if (runningRef.current) persist();
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    };
  }, [sessionId, queryClient, setDraft]);

  const livePrompts = useMemo(() => {
    if (!clarify && !approval) return null;
    return (
      <Stack gap="xs">
        {clarify && (
          <ClarifyCard
            key={clarify.id}
            prompt={clarify}
            onAnswer={(answer) => answerChat(sessionId, clarify.id, answer)}
          />
        )}
        {approval && (
          <ApprovalCard
            key={approval.request_id}
            prompt={approval}
            onChoose={(choice) => approveChat(sessionId, approval.request_id, choice)}
          />
        )}
      </Stack>
    );
  }, [clarify, approval, sessionId]);

  // Prompts sit inside the live turn where it paused; without a visible live row (a reload that
  // had nothing to restore, or a deep link into older history) they stay above the composer.
  const promptsInTranscript = liveTurn?.sessionId === sessionId && highlightMessageId === undefined;

  const start = useCallback(async (text: string, token?: string) => {
    clearChatRecovery(sessionId);
    const generation = ++sendGeneration.current;
    sendingRef.current = true;
    streamingRef.current = '';
    reasoningRef.current = '';
    liveEventsRef.current = [];
    pendingText.current = '';
    pendingReasoning.current = '';
    pendingLiveEvents.current = [];
    liveTurnRef.current = { userText: text, answer: '', reasoning: '', events: [], state: 'sending', startedAt: Date.now() };
    setLiveTurn({ sessionId, turn: liveTurnRef.current });
    try {
      await sendChat(sessionId, {
        ...(token ? { resume_token: token, reconciled: true } : {}),
        message: text,
        model: selectedModel,
        provider: selectedProvider,
        reasoning_effort: reasoningEffort,
      });
    } catch (error) {
      if (generation !== sendGeneration.current) throw error;
      if (liveTurnRef.current?.userText === text && liveTurnRef.current.state === 'sending') {
        liveTurnRef.current = null;
        setLiveTurn(null);
      }
      setTurnError({ message: error instanceof Error ? error.message : 'Could not send message.', recoveryAvailable: false });
      throw error;
    } finally {
      if (generation === sendGeneration.current) sendingRef.current = false;
    }
    if (generation !== sendGeneration.current) return;
    runningRef.current = true;
    if (liveTurnRef.current?.state === 'sending') {
      liveTurnRef.current = { ...liveTurnRef.current, state: 'running' };
      setLiveTurn({ sessionId, turn: liveTurnRef.current });
    }
    setTurnError(null);
    setCompaction(null);
    setRunning(true);
  }, [reasoningEffort, selectedModel, selectedProvider, sessionId, setLiveTurn, setTurnError, setCompaction, setRunning]);

  useEffect(() => {
    const next = queuedMessages[0];
    if (interrupted || reconciling || sendingRef.current || !turnStateKnown || running || !next || drainingQueueRef.current?.sessionId === sessionId) return;
    drainingQueueRef.current = { sessionId, messageId: next.id };
    const epoch = queueEpoch.current;
    const sendWhenReleased = async () => {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          if (epoch !== queueEpoch.current || runningRef.current || sendingRef.current) return false;
          await start(next.text);
          return true;
        } catch (error) {
          // A terminal SSE frame can reach the browser just before the server releases its
          // active-turn slot. Retry that narrow hand-off race without dropping the queue item.
          if (!isApiError(error, 409) || attempt === 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
        }
      }
    };
    void sendWhenReleased()
      .then((sent) => {
        if (!sent) {
          setQueueState({ sessionId, messages: loadBusyTurnQueue(sessionId) });
          return;
        }
        setQueueState({ sessionId, messages: removeBusyTurnMessage(sessionId, next.id) });
        notifications.show({ color: 'green', message: 'Queued message started' });
      })
      .catch((error: unknown) => {
        notifications.show({
          color: 'red',
          message: error instanceof Error ? `Queued message could not start: ${error.message}` : 'Queued message could not start',
        });
      })
      .finally(() => {
        if (drainingQueueRef.current?.sessionId === sessionId && drainingQueueRef.current.messageId === next.id) {
          drainingQueueRef.current = null;
        }
      });
  }, [interrupted, queuedMessages, reconciling, running, sessionId, start, turnStateKnown]);

  const compact = async (focusTopic: string | null) => {
    clearChatRecovery(sessionId);
    setTurnError(null);
    setCompaction({ phase: 'running', message: focusTopic
      ? `Compacting context with focus: ${focusTopic}`
      : 'Compacting context — summarizing earlier conversation…' });
    try {
      await compactChat(sessionId, {
        focus_topic: focusTopic,
        model: selectedModel,
        provider: selectedProvider,
      });
      runningRef.current = true;
      setRunning(true);
      return true;
    } catch (error) {
      setCompaction(null);
      setTurnError({ message: error instanceof Error ? error.message : 'Context compaction failed.', recoveryAvailable: false });
      return false;
    }
  };

  const showSkills = async (filter: string | null) => {
    const command = filter ? `/skills ${filter}` : '/skills';
    const id = ++skillCommandIdRef.current;
    let exchange: SkillCommandExchange;
    try {
      const response = await listSkills();
      const groups = filterAndGroupSkills(response.items, filter);
      exchange = {
        id,
        command,
        query: filter,
        groups,
        matchCount: groups.reduce((count, group) => count + group.skills.length, 0),
        error: null,
      };
    } catch (error) {
      exchange = {
        id,
        command,
        query: filter,
        groups: [],
        matchCount: 0,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
    setSkillCommandState((current) => ({
      sessionId,
      items: [...(current.sessionId === sessionId ? current.items : []), exchange],
    }));
    return true;
  };

  const recoverContext = async () => {
    setRecoveringContext(true);
    try {
      const continuation = await recoverSessionContext(sessionId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all });
      navigate(`/chats/${encodeURIComponent(continuation.id)}`);
    } catch (error) {
      notifications.show({ color: 'red', message: error instanceof Error ? error.message : 'Could not start focused continuation' });
    } finally {
      setRecoveringContext(false);
    }
  };

  useHeaderTitle(query.data ? sessionTitle(query.data) : null);
  useContextAction(phone ? { label: 'Chat options', icon: IconAdjustmentsHorizontal, onClick: () => setOptionsOpen(true) } : null);

  const renameConversation = () => {
    const title = window.prompt('Conversation title', query.data?.title ?? '');
    if (title !== null) patchSession.mutate({ title });
  };

  const downloadConversation = async (format: ConversationExportFormat) => {
    if (!query.data || exportingFormat) return;
    setExportingFormat(format);
    try {
      const messages = await listAllMessages(sessionId);
      const data = createConversationExport(query.data, messages);
      const blob = conversationExportBlob(data, format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = exportFilename(query.data, format === 'markdown' ? 'md' : format);
      anchor.click();
      URL.revokeObjectURL(url);
      notifications.show({ color: 'green', message: `Conversation downloaded as ${format === 'markdown' ? 'Markdown' : format.toUpperCase()}` });
    } catch (error) {
      notifications.show({
        color: 'red',
        message: error instanceof Error ? `Could not download conversation: ${error.message}` : 'Could not download conversation',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  if (query.isPending) {
    return (
      <Stack p="md">
        <Center p="xl">
          <Loader size="sm" />
        </Center>
      </Stack>
    );
  }

  if (query.isError) {
    return (
      <Stack p="md" align="flex-start">
        <Text c={isApiError(query.error, 404) ? 'dimmed' : 'red'}>
          {isApiError(query.error, 404) ? 'Session not found.' : `Failed to load session: ${query.error.message}`}
        </Text>
      </Stack>
    );
  }

  const s = query.data;
  return (
    <Box style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box className={classes.header} visibleFrom="sm">
        <Group gap="xs" wrap="nowrap" align="center">
          {s.pinned && (
            <IconStarFilled size={14} color="var(--astra-accent)" style={{ flexShrink: 0 }} aria-label="Pinned" />
          )}
          <Text fz={14} fw={600} c="var(--astra-text)" truncate="end" style={{ minWidth: 0, flex: '0 1 auto' }}>
            {sessionTitle(s)}
          </Text>
          {running && <span className={classes.runningPill}><span className="astraPulse" />Running</span>}
          <Box style={{ flex: 1 }} />
          {connection === 'reconnecting' && (
            <Tooltip label={`Retry connection now (attempt ${reconnectAttempt}/${CHAT_RECONNECT_DELAYS_MS.length})`}>
              <ActionIcon variant="subtle" color="sand" aria-label="Retry connection" onClick={() => retryNowRef.current()}>
                <IconRefresh size={16} />
              </ActionIcon>
            </Tooltip>
          )}
          <ActivityModeControl sessionId={sessionId} value={displayMode} />
          <Group gap={2} wrap="nowrap" justify="flex-end">
            <Tooltip label="Connected tasks">
              <ActionIcon variant="subtle" color="gray" aria-label="Connected tasks" onClick={openTasks}>
                <IconListCheck size={17} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Rename">
              <ActionIcon variant="subtle" color="gray" onClick={renameConversation} aria-label="Rename conversation">
                <IconPencil size={17} stroke={1.7} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={s.pinned ? 'Unpin' : 'Pin'}>
              <ActionIcon
                variant="subtle"
                color="gray"
                c={s.pinned ? 'var(--astra-accent)' : undefined}
                onClick={() => patchSession.mutate({ pinned: !s.pinned })}
                aria-label={s.pinned ? 'Unpin conversation' : 'Pin conversation'}
              >
                {s.pinned ? <IconPinFilled size={17} /> : <IconPin size={17} stroke={1.7} />}
              </ActionIcon>
            </Tooltip>
            <Tooltip label={s.archived ? 'Unarchive' : 'Archive'}>
              <ActionIcon
                variant="subtle"
                color="gray"
                onClick={() => patchSession.mutate({ archived: !s.archived })}
                aria-label={s.archived ? 'Unarchive conversation' : 'Archive conversation'}
              >
                <IconArchive size={17} stroke={1.7} />
              </ActionIcon>
            </Tooltip>
            <Menu position="bottom-end" shadow="md">
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" loading={exportingFormat !== null} aria-label="Download conversation">
                  <IconDownload size={17} stroke={1.7} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Download conversation</Menu.Label>
                <ExportItems onExport={(format) => void downloadConversation(format)} />
              </Menu.Dropdown>
            </Menu>
            <Divider orientation="vertical" mx={2} />
            <Menu position="bottom-end" shadow="md" width={240}>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" aria-label="More conversation actions">
                  <IconDotsVertical size={17} stroke={1.7} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconFolders size={15} />} component={Link} to={`/deliverables?session=${encodeURIComponent(s.id)}`}>
                  Artifacts from this chat
                </Menu.Item>
              <Menu.Label>Conversation</Menu.Label>
              <Menu.Item leftSection={<IconEyeOff size={15} />} onClick={() => patchSession.mutate({ hidden: !s.hidden })}>
                {s.hidden ? 'Unhide' : 'Hide from list'}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconCopy size={15} />}
                onClick={() => {
                  void navigator.clipboard.writeText(s.id);
                  notifications.show({ color: 'teal', message: 'Session ID copied' });
                }}
              >
                Copy session ID
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="red"
                disabled={running}
                leftSection={removeSession.isPending ? <Loader size={14} /> : <IconTrash size={15} />}
                onClick={() => {
                  if (window.confirm('Delete this conversation and its messages? This cannot be undone.')) removeSession.mutate();
                }}
              >
                Delete conversation
              </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
        <Group gap="sm" wrap="wrap" mt={6}>
          <SourceBadge source={s.source} size="sm" />
          <Text fz={11} c="dimmed" ff="monospace">{connection}</Text>
          <Tooltip label={`${formatTokens(s.input_tokens)} in · ${formatTokens(s.output_tokens)} out`}>
            <Text fz={11} c="dimmed">
              {formatCount(s.message_count)} msgs · {formatCost(s.estimated_cost_usd)}
            </Text>
          </Tooltip>
          {s.archived && <Badge size="sm" variant="light" color="graphite">archived</Badge>}
          {s.hidden && <Badge size="sm" variant="light" color="graphite">hidden</Badge>}
          {s.parent_session_id && (
            <Text fz={11} c="dimmed">
              Parent:{' '}
              <Anchor component={Link} to={`/chats/${encodeURIComponent(s.parent_session_id)}`} ff="monospace" fz={11}>
                {s.parent_session_id}
              </Anchor>
            </Text>
          )}
        </Group>
        <TurnIdentity sessionId={sessionId} running={running} />
      </Box>
      {connection === 'reconnecting' && (
        <Group hiddenFrom="sm" className={classes.phoneStrip} gap={8} wrap="nowrap" role="status">
          <span className={classes.sandDot} aria-hidden />
          <Text size="xs" c="var(--astra-accent)" style={{ flex: 1 }}>
            Reconnecting · attempt {reconnectAttempt}/{CHAT_RECONNECT_DELAYS_MS.length}
          </Text>
          <Button size="compact-xs" variant="subtle" color="sand" onClick={() => retryNowRef.current()}>Retry now</Button>
        </Group>
      )}
      <Drawer
        opened={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        position="bottom"
        title="Chat options"
        size="auto"
        radius="lg"
        hiddenFrom="sm"
      >
        <Stack gap="md" pb="md">
          <Stack gap={6}>
            <Text className="astraLabel">Activity display</Text>
            <ActivityModeControl sessionId={sessionId} value={displayMode} fullWidth />
          </Stack>
          <Stack gap={2}>
            <SheetRow icon={IconPlus} label="New chat" onClick={() => { setOptionsOpen(false); newChat.mutate(); }} />
            <SheetRow icon={IconListCheck} label="Connected tasks" onClick={openTasks} />
            <SheetRow icon={IconFolders} label="Artifacts from this chat" to={`/deliverables?session=${encodeURIComponent(s.id)}`} />
            <SheetRow icon={IconPencil} label="Rename" onClick={() => { setOptionsOpen(false); renameConversation(); }} />
            <SheetRow
              icon={s.pinned ? IconPinFilled : IconPin}
              label={s.pinned ? 'Unpin' : 'Pin'}
              onClick={() => patchSession.mutate({ pinned: !s.pinned })}
            />
            <SheetRow icon={IconArchive} label={s.archived ? 'Unarchive' : 'Archive'} onClick={() => patchSession.mutate({ archived: !s.archived })} />
          </Stack>
          <Stack gap={6}>
            <Text className="astraLabel">Export</Text>
            <Group gap={6} grow>
              {(['markdown', 'json', 'pdf'] as const).map((format) => (
                <Button key={format} size="sm" variant="light" color="graphite" loading={exportingFormat === format} onClick={() => void downloadConversation(format)}>
                  {format === 'markdown' ? 'Markdown' : format.toUpperCase()}
                </Button>
              ))}
            </Group>
          </Stack>
          <Stack gap={0}>
            <Text className="astraLabel" mb={4}>Details</Text>
            <SessionDetails
              source={<SourceBadge source={s.source} size="xs" />}
              rows={[
                ['Connection', connection],
                ['Session model', s.model ?? '—'],
                ['Messages', formatCount(s.message_count)],
                ['Tokens', `${formatTokens(s.input_tokens)} in · ${formatTokens(s.output_tokens)} out`],
                ['Cost', formatCost(s.estimated_cost_usd)],
                ...(s.archived || s.hidden ? [['Status', [s.archived && 'archived', s.hidden && 'hidden'].filter(Boolean).join(', ')] as [string, string]] : []),
              ]}
              parent={s.parent_session_id && (
                <Anchor component={Link} to={`/chats/${encodeURIComponent(s.parent_session_id)}`} ff="monospace" fz={11}>
                  {s.parent_session_id}
                </Anchor>
              )}
            />
            <Box px="sm"><TurnIdentity sessionId={sessionId} running={running} /></Box>
          </Stack>
        </Stack>
      </Drawer>
      <TaskDrawer key={`tasks:${sessionId}`} session={sessionId} draft={insertDraft} />

      <Box style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Box style={{ flex: 1, minHeight: 0 }}>
          <WorkspaceScope key={sessionId} append={text => text.startsWith('Implement only these selected items — ') ? insertDraft(text) : setDraft(prev => prev ? `${prev}\n${text}` : text)}>
          <Transcript
            sessionId={sessionId}
            highlightMessageId={highlightMessageId}
            running={running}
            model={selectedModel}
            provider={selectedProvider}
            reasoningEffort={reasoningEffort}
            sessionTokens={s.input_tokens + s.output_tokens}
            sessionCostUsd={s.estimated_cost_usd}
            activityDisplayMode={displayMode}
            skillCommands={skillCommands}
            liveTurn={liveTurn?.sessionId === sessionId ? liveTurn.turn : null}
            livePrompts={promptsInTranscript ? livePrompts : null}
            onRetryLiveTurn={() => retryHistoryRef.current()}
            onLeadingChange={setLiveLeading}
          />
          </WorkspaceScope>
        </Box>
      </Box>
      <Box style={{ maxWidth: 'var(--astra-chat-content-w)', width: '100%', margin: '0 auto' }}>
        {compaction && (
          <Box m="sm" role="status">
            <Notice
              status={compaction.phase === 'running' ? 'running' : 'completed'}
              title={compaction.phase === 'running' ? 'Compacting context' : 'Context compacted'}
              action={compaction.phase === 'done' ? <Button size="xs" variant="subtle" color="graphite" onClick={() => setCompaction(null)}>Dismiss</Button> : undefined}
            >
              {compaction.message}
            </Notice>
          </Box>
        )}
        {interrupted && !running && (
          <Box m="sm" style={{ overflowWrap: 'anywhere', overflowY: 'auto', maxHeight: '45vh' }}>
            <Notice title="Interrupted work" status="waiting">
              <Stack gap="xs">
                <Text size="sm">{interrupted.goal}</Text>
                <details>
                  <summary>Recorded steps and child results</summary>
                  {interrupted.events.map((entry, i) => <Text size="xs" key={i}>{Object.values(entry).join(' · ')}</Text>)}
                </details>
                <Text size="sm">Unconfirmed: {interrupted.uncertain.join(', ') || 'final outcome'}. Check the actual results before resuming. Leave unknown actions on hold.</Text>
                <Textarea label="Verified outcomes" value={review} onChange={(event) => setReview(event.currentTarget.value)} />
                <Button size="xs" variant="light" disabled={!review.trim()} onClick={() => {
                  if (!sendingRef.current) void start(review.trim(), interrupted.token).catch(() => {});
                }}>Resume after review</Button>
              </Stack>
            </Notice>
          </Box>
        )}
        {turnError && (
          <Box m="sm">
            <Notice
              status="failed"
              title={turnError.recoveryAvailable ? 'Context compression exhausted' : 'Turn failed'}
              action={turnError.recoveryAvailable ? (
                <Button size="xs" variant="light" color="red" leftSection={<IconGitBranch size={14} />} loading={recoveringContext} onClick={() => void recoverContext()}>
                  Start focused continuation
                </Button>
              ) : (
                <Button size="xs" variant="light" color="red" onClick={() => setDraft(RESUME_PROMPT)}>
                  Resume from checkpoint
                </Button>
              )}
            >
              <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{turnError.message}</span>
            </Notice>
          </Box>
        )}
        {liveTps !== null && (
          <Text fz={11} c="dimmed" ff="monospace" px="sm" data-testid="live-tps">
            {formatTps(liveTps)}
          </Text>
        )}
        {!running && turnTps && (
          <Text fz={11} c="dimmed" ff="monospace" px="sm">
            {formatTps(turnTps.tps)} · {formatCount(turnTps.outputTokens)} tokens
          </Text>
        )}
        {!promptsInTranscript && livePrompts}
      </Box>
      <ChatComposer key={sessionId}
        top={(
          <ComposerTop
            queued={queuedMessages}
            onUnqueue={(id) => setQueueState({ sessionId, messages: removeBusyTurnMessage(sessionId, id) })}
            turn={liveTurn?.sessionId === sessionId ? liveTurn.turn : null}
            leading={liveLeading}
            running={running}
            dock={prefs.stepDock}
          />
        )}
        running={running}
        onSend={start}
        onStop={() => stopChat(sessionId)}
        onSteer={(text) => steerChat(sessionId, text)}
        onQueue={async (text) => {
          setQueueState({ sessionId, messages: enqueueBusyTurnMessage(sessionId, text) });
          notifications.show({ color: 'teal', message: 'Message queued for the next turn' });
        }}
        onInterrupt={async (text) => {
          setQueueState({ sessionId, messages: enqueueBusyTurnMessage(sessionId, text, { front: true }) });
          notifications.show({ color: 'teal', message: 'Stopping this turn; your message will start next' });
          try {
            await stopChat(sessionId);
          } catch (error) {
            if (!isApiError(error, 409)) {
              notifications.show({
                color: 'sand',
                message: 'Could not stop the current turn; your message remains queued',
              });
            }
          }
        }}
        onCompact={compact}
        onSkills={showSkills}
        model={selectedModel}
        provider={selectedProvider}
        models={options.data?.models ?? (s.model ? [{ name: s.model, provider: null }] : [])}
        providers={options.data?.providers ?? []}
        defaultModel={options.data?.default_model ?? null}
        onModelChange={setModel}
        onProviderChange={setProvider}
        reasoningEffort={reasoningEffort}
        onReasoningEffortChange={setReasoningEffort}
        draft={draft}
        onDraftChange={setDraft}
        onAttach={async (file) => (await uploadFile({ directory: '', file })).path}
        busyTurnMode={prefs.busyTurnMode}
        contextTokens={s.context_tokens}
        contextLength={s.context_length}
        contextEstimated={s.context_tokens_estimated}
      />
    </Box>
  );
}
