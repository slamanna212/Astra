import { apiFetch, buildUrl } from './client';
import type { components } from './generated/schema';

type Schemas = components['schemas'];

export type ChatModelOption = Schemas['ChatModelOption'];

export type ChatOptions = Schemas['ChatOptions'];

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';

interface ChatModelSettings {
  model?: string | null;
  provider?: string | null;
  reasoning_effort?: ReasoningEffort | null;
}

export function getChatOptions(sessionId: string, signal?: AbortSignal) {
  return apiFetch<ChatOptions>(`/chat/${encodeURIComponent(sessionId)}/options`, { signal });
}

export function sendChat(sessionId: string, body: { message: string; resume_token?: string; reconciled?: boolean } & ChatModelSettings) {
  return apiFetch<{ running: true }>(`/chat/${encodeURIComponent(sessionId)}/send`, { method: 'POST', body });
}

export function compactChat(sessionId: string, body: { focus_topic?: string | null } & ChatModelSettings) {
  return apiFetch<{ running: true }>(`/chat/${encodeURIComponent(sessionId)}/compact`, {
    method: 'POST',
    body,
  });
}

export function regenerateChat(
  sessionId: string,
  body: { message_id: number } & ChatModelSettings,
) {
  return apiFetch<{ running: true }>(`/chat/${encodeURIComponent(sessionId)}/regenerate`, {
    method: 'POST',
    body,
  });
}

export function stopChat(sessionId: string, turnId?: string) {
  const query = turnId ? `?turn_id=${encodeURIComponent(turnId)}` : '';
  return apiFetch<void>(`/chat/${encodeURIComponent(sessionId)}/stop${query}`, { method: 'POST' });
}

export function steerChat(sessionId: string, text: string) {
  return apiFetch<void>(`/chat/${encodeURIComponent(sessionId)}/steer`, { method: 'POST', body: { text } });
}

export function answerChat(sessionId: string, questionId: number, answer: string) {
  return apiFetch<void>(`/chat/${encodeURIComponent(sessionId)}/answer`, { method: 'POST', body: { question_id: questionId, answer } });
}

export function approveChat(sessionId: string, requestId: string, choice: 'once' | 'session' | 'always' | 'deny', reason?: string) {
  return apiFetch<void>(`/chat/${encodeURIComponent(sessionId)}/approve`, {
    method: 'POST',
    body: { request_id: requestId, choice, reason: reason || null },
  });
}

export type ChatActiveTurn = Schemas['ChatActiveTurn'];

/** Turns this Astra process is running right now (in-memory, no DB read). */
export function getActiveTurns(signal?: AbortSignal) {
  return apiFetch<{ turns: ChatActiveTurn[] }>('/chat/active', { signal });
}

export function chatStreamUrl(sessionId: string, afterSeq = 0): string {
  const url = buildUrl(`/chat/${encodeURIComponent(sessionId)}/stream`);
  if (afterSeq <= 0) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}after_seq=${encodeURIComponent(afterSeq)}`;
}
