import type { InsightsTopSession, SessionDetail } from '../api/types';

/**
 * Complete wire objects for tests and the dev mock. The API types are generated from the
 * backend, which always sends every field; these builders hold the neutral defaults so a fixture
 * only spells out what it is about.
 */
export function sessionDetail(overrides: Partial<SessionDetail> & Pick<SessionDetail, 'id'>): SessionDetail {
  return {
    title: null,
    display_name: null,
    source: 'webui',
    model: null,
    started_at: 0,
    last_activity_at: null,
    ended_at: null,
    message_count: 0,
    tool_call_count: 0,
    input_tokens: 0,
    output_tokens: 0,
    estimated_cost_usd: null,
    pinned: false,
    archived: false,
    hidden: false,
    parent_session_id: null,
    last_activity_description: null,
    actual_cost_usd: null,
    api_call_count: 0,
    billing_mode: null,
    billing_provider: null,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    chat_type: null,
    context_length: null,
    context_tokens: 0,
    context_tokens_estimated: false,
    cost_source: null,
    cost_status: null,
    cwd: null,
    end_reason: null,
    git_branch: null,
    git_repo_root: null,
    handoff_platform: null,
    handoff_state: null,
    last_activity_provenance: null,
    last_prompt_tokens: null,
    last_read_at: null,
    pricing_version: null,
    profile_name: null,
    reasoning_tokens: 0,
    rewind_count: 0,
    title_source: null,
    ...overrides,
  };
}

export function insightsTopSession(
  overrides: Partial<InsightsTopSession> & Pick<InsightsTopSession, 'id'>,
): InsightsTopSession {
  return {
    title: null,
    display_name: null,
    source: null,
    model: null,
    started_at: null,
    estimated_cost_usd: null,
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    ...overrides,
  };
}
