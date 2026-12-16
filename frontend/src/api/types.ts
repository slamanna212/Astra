/**
 * Wire types for the Astra backend. Timestamps are unix epoch SECONDS (float).
 *
 * Types the backend models are aliases of the generated OpenAPI schema (`npm run gen:api`);
 * hand-written types remain only where the frontend knows more than the schema can say, and
 * `contract.ts` checks those against it.
 */

import type { components } from './generated/schema';

type Schemas = components['schemas'];

/** The declared (non-index-signature) keys of `T`. */
type KnownKeys<T> = keyof { [K in keyof T as string extends K ? never : number extends K ? never : K]: T[K] };

/**
 * `T` with the fields in `U` replaced: for the few wire fields the frontend knows more about than
 * the schema can say. Unlike `Omit`, keeps `T`'s named fields when `T` also has an index
 * signature (models with `extra="allow"`).
 */
type Override<T, U> = { [K in Exclude<KnownKeys<T>, KnownKeys<U>>]: T[K] } & U;

export type SessionSource = 'cli' | 'cron' | 'discord' | 'subagent' | 'tui' | 'webui';

export type SessionSummary = Schemas['SessionSummary'];

/** Detail response: the summary fields plus usage fields used by the conversation header. */
export type SessionDetail = Schemas['SessionDetail'];

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export type SessionStatus = 'active' | 'archived' | 'hidden' | 'all';

export interface SessionListFilters {
  source?: string[] | null;
  status?: SessionStatus;
}

export type HealthResponse = Schemas['Health'];

export type MeResponse = Schemas['AuthMe'];

export type StatusResponse = Schemas['Status'];

// -- Messages ------------------------------------------------------------
// See backend/src/astra/messages.py for the visibility/truncation decisions.

export type ToolCall = Schemas['ToolCallOut'];

/** A structured multimodal part (never observed in real data; defensive). */
export type MessageContentPart = Record<string, unknown> & { type: string };

export type MessageContent = string | MessageContentPart[] | null;

export type Message = Override<Schemas['Message'], {
  /** The schema says `unknown` (the column holds whatever Hermes stored); in practice text, a
   * list of structured parts, or null. */
  content: MessageContent;
}>;

export type MessagePage = Override<Schemas['MessagePage'], { items: Message[] }>;

export type ChildSession = Schemas['ChildSession'];

export type ChildSessionsResponse = Schemas['ChildSessionsResponse'];

// -- Search ----------------------------------------------------------------
// Snippet sentinels: the backend wraps matched text in these private-use-area markers instead of
// HTML, so the frontend can highlight matches without ever using dangerouslySetInnerHTML.
export const SNIPPET_START = '';
export const SNIPPET_END = '';

export type SearchHit = Schemas['SearchHit'];

// -- Insights ----------------------------------------------------------------
//
// See backend/src/astra/insights.py for the full semantics writeup. Short version: `totals`
// combines main-loop usage (`sessions.*`) with auxiliary usage (title generation, compression,
// background review, vision, approval calls — from `session_model_usage` rows with a non-empty
// `task`) since both are real spend; `models`/`providers` cover main-loop usage only (auxiliary
// calls may use a different model/provider entirely and are broken out separately in `auxiliary`).

export type InsightsRange = Schemas['InsightsResponse']['days'];

export const INSIGHTS_RANGES: InsightsRange[] = ['1', '7', '30', '90', '365', 'all'];

export type InsightsTotals = Schemas['InsightsTotals'];

export type InsightsDailyPoint = Schemas['InsightsDailyPoint'];

export type InsightsModelUsage = Schemas['InsightsModelUsage'];

export type InsightsProviderUsage = Schemas['InsightsProviderUsage'];

export type InsightsSourceUsage = Schemas['InsightsSourceUsage'];

export type InsightsAuxiliaryTask = Schemas['InsightsAuxiliaryTask'];

export type InsightsTopSession = Schemas['InsightsTopSession'];

export type InsightsResponse = Schemas['InsightsResponse'];

// -- Files ---------------------------------------------------------------
// Files browses ONLY the workspace root (never HERMES_HOME) — see astra/files.py for the guard
// model (deny-wall, anchored/symlink-refusing opens; ALL symlinks are refused, not just ones that
// escape the root).

export type FileEntry = Schemas['FileEntryModel'];

export type FileListing = Schemas['FileListing'];

export type FileMeta = Schemas['FileMetaModel'];

export type FileContent = Schemas['FileContent'];

export type FileUploadResponse = Schemas['FileUploadResponse'];

/** Branch/dirty status of the repo containing a workspace directory; `repo` false outside any repo. */
export type GitStatus = Schemas['GitStatusModel'];

export type TerminalInfo = Schemas['TerminalInfo'];

// -- OpenViking memory inspector ------------------------------------------
export interface OpenVikingNode { name: string; uri: string; isDir?: boolean; is_dir?: boolean; type?: string; size?: number; modTime?: string; [key: string]: unknown }
export interface OpenVikingTree { uri: string; items: OpenVikingNode[] }
export interface OpenVikingStat { count?: number; [key: string]: unknown }
export interface OpenVikingContent { uri: string; abstract: unknown; overview: unknown; content: unknown; offset: number; limit: number; hasMore?: boolean | null }
export interface OpenVikingSearchHit { uri?: string; title?: string; name?: string; content?: string; text?: string; score?: number; origin?: string; [key: string]: unknown }
export interface OpenVikingFastResult { memories: OpenVikingSearchHit[]; resources: OpenVikingSearchHit[]; skills: OpenVikingSearchHit[]; total: number }
export interface OpenVikingDeepResult { entries: OpenVikingSearchHit[]; rendered?: string; digest?: string; stats?: Record<string, unknown> }
export interface OpenVikingSearch { mode: 'fast'; result: OpenVikingFastResult }
export interface OpenVikingDeepSearch { mode: 'deep'; result: OpenVikingDeepResult }
export interface OpenVikingHealth { reachable: true; health: unknown; system: unknown }
export interface OpenVikingStatus { reachable: true; system: unknown; queue: unknown; lock: unknown; vikingdb: unknown; models: unknown; retrieval: unknown; memories: unknown; tasks: unknown }

// -- Logs ------------------------------------------------------------------
// Exactly 3 allowlisted files, tail-only — see astra/logs.py.

export const LOG_FILES = ['agent.log', 'errors.log', 'gateway.log'] as const;
export type LogFile = (typeof LOG_FILES)[number];

export type LogEntry = Schemas['LogEntryModel'];

export type LogTailResponse = Schemas['LogTailResponse'];

// -- Cron / Scheduled tasks --------------------------------------------------
// See backend/src/astra/cron_data.py / hermes_bridge.py for the side-effect-avoidance rationale.
// `[key: string]: unknown` on CronJob: jobs.json can carry fields a Hermes upgrade adds — every
// field the detail view requires is still declared explicitly so the detail view can never
// silently drop one (see CronDetail.test.ts).

export type CronRepeat = Schemas['CronRepeat'];

export type CronOrigin = Schemas['CronOrigin'];

export interface CronExecution {
  id: string;
  job_id: string;
  source: string;
  status: string;
  claimed_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  [key: string]: unknown;
}

/** `latest_execution` is a raw `executions.db` row (Hermes' table, not an Astra model), so the
 * schema types it as an open object; the UI reads the columns in {@link CronExecution}. */
export type CronJob = Override<Schemas['CronJob'], {
  latest_execution: CronExecution | null;
  /** Fields a newer Hermes adds to jobs.json pass through untyped. */
  [key: string]: unknown;
}>;

export type CronJobPage = Override<Schemas['CronJobPage'], { items: CronJob[] }>;

export type CronOutputRun = Schemas['CronOutputRun'];

export type CronOutputPage = Override<Schemas['CronOutputPage'], { executions: CronExecution[] }>;

export type CronOutputContent = Schemas['CronOutputContent'];

export interface CronScriptField {
  field: string;
  filename: string;
  content: string;
}

// -- Skills -------------------------------------------------------------
// Scope is $HERMES_HOME/skills only — see backend/src/astra/skills_data.py.

export type SkillSummary = Schemas['SkillSummaryModel'];

export type SkillListResponse = Schemas['SkillListResponse'];

export type SkillDetail = Schemas['SkillDetailModel'];
