"""Pydantic response/request models."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import Field, field_validator

from astra.turn_store import Operation
from astra.wire import WireModel

InsightsDays = Literal["1", "7", "30", "90", "365", "all"]
ProfileRole = Literal["worker", "orchestrator"]


class LoginRequest(WireModel):
    password: str = Field(min_length=1, max_length=1024)


class AuthMe(WireModel):
    # Only ever true: an unauthenticated request is answered 401 by the API guard.
    authenticated: Literal[True]


class StateDBHealth(WireModel):
    ok: bool


class Health(WireModel):
    status: str
    version: str
    state_db: StateDBHealth


class Status(WireModel):
    version: str
    hermes_home_exists: bool
    state_db_ok: bool
    session_count: int | None
    journal_mode: str | None
    hermes_src_configured: bool
    hermes_importable: bool


class SessionSummary(WireModel):
    id: str
    title: str | None = None
    display_name: str | None = None
    source: str | None = None
    model: str | None = None
    started_at: float | None = None
    last_activity_at: float | None = None
    ended_at: float | None = None
    message_count: int = 0
    tool_call_count: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    estimated_cost_usd: float | None = None
    pinned: bool = False
    archived: bool = False
    hidden: bool = False
    parent_session_id: str | None = None
    last_activity_description: str | None = None


class SessionDetail(SessionSummary):
    end_reason: str | None = None
    chat_type: str | None = None
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    reasoning_tokens: int = 0
    api_call_count: int = 0
    actual_cost_usd: float | None = None
    cost_status: str | None = None
    cost_source: str | None = None
    pricing_version: str | None = None
    billing_provider: str | None = None
    billing_mode: str | None = None
    cwd: str | None = None
    git_branch: str | None = None
    git_repo_root: str | None = None
    profile_name: str | None = None
    title_source: str | None = None
    last_read_at: float | None = None
    last_activity_provenance: str | None = None
    handoff_state: str | None = None
    handoff_platform: str | None = None
    rewind_count: int = 0
    # Newer Hermes schemas persist the provider-reported prompt/context values.  Astra also
    # supplies a transcript estimate for older schemas so the context meter remains useful.
    context_length: int | None = None
    last_prompt_tokens: int | None = None
    context_tokens: int = 0
    context_tokens_estimated: bool = True


class SessionPage(WireModel):
    items: list[SessionSummary]
    next_cursor: str | None


class SessionCount(WireModel):
    count: int


class SessionCreateRequest(WireModel):
    title: str | None = Field(default=None, max_length=512)
    model: str | None = Field(default=None, max_length=512)


class SessionForkRequest(WireModel):
    model_config = {"extra": "forbid"}

    message_id: int = Field(ge=1)


class SessionUpdateRequest(WireModel):
    model_config = {"extra": "forbid"}

    title: str | None = Field(default=None, max_length=512)
    pinned: bool | None = None
    archived: bool | None = None
    hidden: bool | None = None


# -- Insights ----------------------------------------------------------------
#
# Semantics (see backend/src/astra/insights.py module docstring for the full
# evidence trail):
# * "main-loop" totals come straight from `sessions.*` — exact, no reconciliation
#   needed, matches what the session list/detail screens already show.
# * "auxiliary" spend (title generation, compression, background review, vision,
#   approval-gate calls, ...) lives only in `session_model_usage` rows with a
#   non-empty `task`, and is never folded into `sessions.*`. Reported separately
#   AND folded into `totals` (verified against Hermes' own `agent/insights.py`,
#   which does the same to avoid undercounting real spend).
# * Per-model / per-provider breakdowns are attributed from `session_model_usage`
#   rows with `task = ''` (the main agent loop), which correctly splits a
#   session that switched models mid-conversation — something `sessions.model`
#   (a single column) cannot represent.


class InsightsTotals(WireModel):
    sessions: int
    messages: int
    api_calls: int
    tool_calls: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    reasoning_tokens: int
    total_tokens: int
    estimated_cost_usd: float
    actual_cost_usd: float
    cache_hit_rate: float
    auxiliary_estimated_cost_usd: float
    auxiliary_input_tokens: int
    auxiliary_output_tokens: int


class InsightsDailyPoint(WireModel):
    date: str
    sessions: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    reasoning_tokens: int
    estimated_cost_usd: float


class InsightsModelUsage(WireModel):
    model: str
    sessions: int
    api_calls: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    reasoning_tokens: int
    estimated_cost_usd: float
    actual_cost_usd: float


class InsightsProviderUsage(WireModel):
    provider: str
    sessions: int
    api_calls: int
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    cache_write_tokens: int
    reasoning_tokens: int
    estimated_cost_usd: float
    actual_cost_usd: float


class InsightsSourceUsage(WireModel):
    source: str
    sessions: int
    messages: int
    tool_calls: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float


class InsightsAuxiliaryTask(WireModel):
    task: str
    sessions: int
    api_calls: int
    input_tokens: int
    output_tokens: int
    reasoning_tokens: int
    estimated_cost_usd: float
    actual_cost_usd: float


class InsightsTopSession(WireModel):
    id: str
    title: str | None = None
    display_name: str | None = None
    source: str | None = None
    model: str | None = None
    started_at: float | None = None
    estimated_cost_usd: float | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


class InsightsResponse(WireModel):
    days: InsightsDays
    tz: str
    range_start: float | None
    range_end: float
    totals: InsightsTotals
    daily: list[InsightsDailyPoint]
    models: list[InsightsModelUsage]
    providers: list[InsightsProviderUsage]
    sources: list[InsightsSourceUsage]
    auxiliary: list[InsightsAuxiliaryTask]
    top_sessions: list[InsightsTopSession]


# -- Files ---------------------------------------------------------------
# See astra/files.py for the security model (deny-wall, anchored/symlink-refusing opens).


class FileEntryModel(WireModel):
    name: str
    path: str
    is_dir: bool
    is_symlink: bool
    size: int
    mtime: float
    mime: str | None = None


class FileListing(WireModel):
    path: str
    entries: list[FileEntryModel]
    truncated: bool


class FileMetaModel(WireModel):
    path: str
    name: str
    size: int
    mtime: float
    mime: str | None = None


class FileContent(WireModel):
    meta: FileMetaModel
    content: str | None = None
    truncated: bool = False
    previewable: bool
    reason: str | None = None


class FileUploadResponse(WireModel):
    path: str
    size: int


class GitStatusModel(WireModel):
    """Branch/dirty badge for the Files header. ``repo`` is false outside any git repository."""

    repo: bool
    branch: str | None = None
    head: str | None = None
    upstream: str | None = None
    ahead: int = 0
    behind: int = 0
    staged: int = 0
    unstaged: int = 0
    untracked: int = 0
    conflicted: int = 0
    dirty: bool = False


class TerminalInfo(WireModel):
    enabled: bool


# -- Logs ------------------------------------------------------------------
# See astra/logs.py: exactly 3 allowlisted files, tail-only, byte-capped.


class LogEntryModel(WireModel):
    raw: str
    timestamp: str | None = None
    level: str | None = None
    logger: str | None = None
    session: str | None = None
    message: str | None = None


class LogTailResponse(WireModel):
    file: str
    lines: list[LogEntryModel]
    truncated: bool
    total_bytes: int
    mtime: float


# -- Messages ----------------------------------------------------------------
# See astra/messages.py for the visibility/truncation decisions (evidence from
# hermes_state.py's own `get_messages`).


class ToolCallOut(WireModel):
    id: str
    name: str | None = None
    arguments: Any = None
    arguments_truncated: bool = False


class Message(WireModel):
    id: int
    role: str
    content: Any = None
    truncated: bool = False
    tool_calls: list[ToolCallOut] | None = None
    tool_call_id: str | None = None
    tool_name: str | None = None
    timestamp: float
    token_count: int | None = None
    finish_reason: str | None = None
    reasoning: str | None = None
    # Codex mid-turn narration (``phase=commentary`` items); see astra/messages.py.
    commentary: str | None = None
    display_kind: str | None = None
    display_metadata: dict[str, Any] | None = None
    effect_disposition: str | None = None
    active: bool = True
    compacted: bool = False


class MessagePage(WireModel):
    items: list[Message]
    has_older: bool
    has_newer: bool
    oldest_id: int | None
    newest_id: int | None


# -- Search --------------------------------------------------------------
# See astra/search.py for FTS5 sanitization and the fts-vs-trigram decision.


class SearchHit(WireModel):
    session_id: str
    session_title: str | None = None
    source: str | None = None
    message_id: int | None = None
    role: str
    timestamp: float | None = None
    snippet: str


class SearchPage(WireModel):
    items: list[SearchHit]
    next_cursor: str | None


class ChildSession(WireModel):
    id: str
    title: str | None = None
    display_name: str | None = None
    started_at: float | None = None
    source: str | None = None
    message_count: int | None = None


class ChildSessionsResponse(WireModel):
    items: list[ChildSession]


# -- Chat -----------------------------------------------------------------


class ChatSendRequest(WireModel):
    resume_token: str | None = Field(default=None, min_length=1, max_length=64)
    reconciled: bool = Field(default=False, strict=True)
    message: str = Field(min_length=1, max_length=200_000)
    model: str | None = Field(default=None, max_length=512)
    provider: str | None = Field(default=None, max_length=128)
    reasoning_effort: str | None = Field(
        default=None,
        pattern="^(none|minimal|low|medium|high|xhigh|max|ultra)$",
    )


class ChatCompactRequest(WireModel):
    focus_topic: str | None = Field(default=None, max_length=500)
    model: str | None = Field(default=None, max_length=512)
    provider: str | None = Field(default=None, max_length=128)


class ChatRegenerateRequest(WireModel):
    model_config = {"extra": "forbid"}

    message_id: int = Field(ge=1)
    model: str | None = Field(default=None, max_length=512)
    provider: str | None = Field(default=None, max_length=128)
    reasoning_effort: str | None = Field(
        default=None,
        pattern="^(none|minimal|low|medium|high|xhigh|max|ultra)$",
    )


class ChatSteerRequest(WireModel):
    text: str = Field(min_length=1, max_length=100_000)


class ChatAnswerRequest(WireModel):
    question_id: int = Field(ge=1)
    answer: str = Field(max_length=100_000)


class ChatApprovalRequest(WireModel):
    request_id: str = Field(min_length=1, max_length=256)
    choice: str = Field(pattern="^(once|session|always|deny)$")
    reason: str | None = Field(default=None, max_length=10_000)


class ChatTurnStarted(WireModel):
    running: bool = True


class ChatState(WireModel):
    running: bool
    recovery_available: bool = False


class ChatActiveTurn(WireModel):
    session_id: str
    operation: Operation
    waiting: bool


class ChatActive(WireModel):
    turns: list[ChatActiveTurn]


class ChatModelOption(WireModel):
    name: str
    provider: str | None = None


class ChatOptions(WireModel):
    default_model: str | None = None
    default_provider: str | None = None
    # Model/provider this session last ran a main-loop turn on (falls back to its first route).
    session_model: str | None = None
    session_provider: str | None = None
    models: list[ChatModelOption]
    providers: list[str]


# -- Cron ----------------------------------------------------------------
# See astra/cron_data.py + astra/hermes_bridge.py for the side-effect-avoidance rationale.
# `extra="allow"` on CronJob: jobs.json can carry fields a Hermes upgrade adds/removes
# (the "guard every optional kwarg" rule, applied to data too) — every
# field actually seen in the example fleet is still declared explicitly below so the frontend
# has a typed contract for the common case.


class CronRepeat(WireModel):
    model_config = {"extra": "allow"}

    times: int | None = None
    completed: int | None = None


class CronOrigin(WireModel):
    model_config = {"extra": "allow"}

    platform: str | None = None
    chat_id: str | None = None
    chat_name: str | None = None
    thread_id: str | None = None
    user_id: str | None = None


class CronJob(WireModel):
    model_config = {"extra": "allow"}

    id: str
    name: str
    enabled: bool = True
    state: str | None = None
    paused_at: str | None = None
    paused_reason: str | None = None

    schedule: dict[str, Any] | None = None
    schedule_display: str | None = None
    next_run_at: str | None = None
    last_run_at: str | None = None
    last_status: str | None = None
    last_error: str | None = None
    last_delivery_error: str | None = None
    failure_streak: int = 0
    repeat: CronRepeat | None = None
    created_at: str | None = None

    prompt: str | None = None
    deliver: str | None = None
    skill: str | None = None
    skills: list[str] = Field(default_factory=list)
    script: str | None = None
    post_script: str | None = None
    monitor_script: str | None = None
    monitor_url: str | None = None
    monitor_state: dict[str, Any] | None = None
    no_agent: bool = False
    context_from: list[str] | None = None
    attach_to_session: bool | None = None  # "continuity"
    workdir: str | None = None

    model: str | None = None
    provider: str | None = None
    base_url: str | None = None
    model_snapshot: str | None = None
    provider_snapshot: str | None = None
    reasoning_effort: str | None = None
    enabled_toolsets: list[str] = Field(default_factory=list)

    origin: CronOrigin | None = None
    latest_execution: dict[str, Any] | None = None

    @field_validator("skills", "enabled_toolsets", mode="before")
    @classmethod
    def _none_to_list(cls, v: object) -> object:
        # Older/hand-edited jobs.json records can carry an explicit `null` for a list
        # field instead of omitting it.
        return [] if v is None else v


class CronJobPage(WireModel):
    items: list[CronJob]


class CronCreateRequest(WireModel):
    """The supported Hermes create_job fields. Advanced values pass through unchanged."""
    model_config = {"extra": "forbid"}

    schedule: str = Field(min_length=1, max_length=1024)
    prompt: str | None = Field(default=None, max_length=200_000)
    name: str | None = Field(default=None, max_length=512)
    repeat: int | None = Field(default=None, ge=1)
    deliver: str | None = Field(default=None, max_length=128)
    skill: str | None = Field(default=None, max_length=128)
    skills: list[str] | None = None
    model: str | None = Field(default=None, max_length=512)
    provider: str | None = Field(default=None, max_length=128)
    base_url: str | None = Field(default=None, max_length=2048)
    script: str | None = Field(default=None, max_length=1024)
    post_script: str | None = Field(default=None, max_length=1024)
    context_from: str | list[str] | None = None
    enabled_toolsets: list[str] | None = None
    workdir: str | None = Field(default=None, max_length=4096)
    no_agent: bool = False
    attach_to_session: bool | None = None
    monitor_script: str | None = Field(default=None, max_length=1024)
    monitor_url: str | None = Field(default=None, max_length=2048)
    reasoning_effort: str | None = Field(default=None, max_length=64)


class CronUpdateRequest(WireModel):
    """Hermes validates and normalizes mutable fields; immutable keys are rejected there."""
    model_config = {"extra": "allow"}


class CronPauseRequest(WireModel):
    reason: str | None = Field(default=None, max_length=1024)


class CronOutputRun(WireModel):
    filename: str
    timestamp: str | None = None
    size_bytes: int
    mtime: float


class CronOutputPage(WireModel):
    items: list[CronOutputRun]
    next_cursor: str | None = None
    executions: list[dict[str, Any]] = Field(default_factory=list)


class CronOutputContent(WireModel):
    filename: str
    content: str
    truncated: bool = False


# -- Skills ----------------------------------------------------------------
# See astra/skills_data.py. Scope is $HERMES_HOME/skills only.


class SkillSummaryModel(WireModel):
    name: str
    category: str | None = None
    description: str
    enabled: bool
    path: str
    dir_is_symlink: bool
    file_is_symlink: bool


class SkillListResponse(WireModel):
    items: list[SkillSummaryModel]
    categories: list[str]


class SkillDetailModel(WireModel):
    name: str
    category: str | None = None
    description: str
    enabled: bool
    path: str
    tags: list[str]
    related_skills: list[str]
    frontmatter: dict[str, Any]
    content: str
    files: list[str]


class SkillWriteRequest(WireModel):
    content: str = Field(max_length=1_000_000)


class SkillToggleRequest(WireModel):
    enabled: bool


class MemoryFilesResponse(WireModel):
    files: dict[str, str]


class MemoryWriteRequest(WireModel):
    content: str = Field(max_length=1_000_000)


# -- Profiles / Bots ---------------------------------------------------------


class ProfileModel(WireModel):
    """One roster row. ``avatar_url`` is a gateway path, fetched with the session cookie."""

    name: str
    title: str
    description: str = ""
    role: ProfileRole | None = None
    avatar_url: str | None = None
    has_avatar: bool = False
    model: str | None = None
    provider: str | None = None
    is_default: bool = False
    hidden: bool = False
    section: str | None = None
    color: str | None = None
    bot_session_id: str | None = None
    running: bool = False
    updated_at: float | None = None
    preview: str | None = None
    message_count: int = 0
    unread: bool = False
    credentials_ready: bool = True


class ProfileDetail(ProfileModel):
    soul: str = ""


class ProfileList(WireModel):
    profiles: list[ProfileModel]


class ProfileCreateRequest(WireModel):
    model_config = {"extra": "forbid"}

    name: str = Field(min_length=1, max_length=64)
    clone_from: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=2_000)
    soul: str | None = Field(default=None, max_length=200_000)
    model: str | None = Field(default=None, max_length=200)
    provider: str | None = Field(default=None, max_length=100)


class ProfileUpdateRequest(WireModel):
    model_config = {"extra": "forbid"}

    title: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=2_000)
    soul: str | None = Field(default=None, max_length=200_000)
    model: str | None = Field(default=None, max_length=200)
    provider: str | None = Field(default=None, max_length=100)
    hidden: bool | None = None
    section: str | None = Field(default=None, max_length=80)
    #: Chrome colour as ``#rrggbb``; ``null`` clears it back to the default teal.
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class ProfileDuplicateRequest(WireModel):
    model_config = {"extra": "forbid"}

    name: str = Field(min_length=1, max_length=64)
    title: str | None = Field(default=None, max_length=80)


class ProfileModelAlias(WireModel):
    name: str
    model: str
    provider: str | None = None


class ProfileModelOptions(WireModel):
    model: str | None = None
    provider: str | None = None
    aliases: list[ProfileModelAlias] = Field(default_factory=list)
    providers: list[str] = Field(default_factory=list)


class BotChatResponse(WireModel):
    session_id: str
    created: bool = False


class InternalBotChat(WireModel):
    session_id: str
    created: bool = False


class InternalStatus(WireModel):
    profile: str
    hermes_home: str
    running: list[str] = Field(default_factory=list)
    waiting: list[str] = Field(default_factory=list)
    terminal_enabled: bool = False
