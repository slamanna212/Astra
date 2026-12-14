import { useSyncExternalStore } from 'react';

/**
 * UI-only preferences. This intentionally lives in browser localStorage, under an
 * Astra-specific key, and has no API capable of accepting conversation content.
 */
export type ChatFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type BusyTurnMode = 'queue' | 'interrupt' | 'steer';
/** Clean = one summary line per group; Standard = collapsed step card; Diagnostic = everything open. */
export type ActivityDisplayMode = 'clean' | 'standard' | 'diagnostic';
/** Settings → Chat → "Your messages" (DESIGN.md §6.1). */
export type UserBubbleStyle = 'neutral' | 'bot' | 'edge';
/** Settings → Notifications: browser notifications while Astra isn't in view. */
export type NotifyLevel = 'off' | 'needs_you' | 'all';

export const ACTIVITY_MODES: ActivityDisplayMode[] = ['clean', 'standard', 'diagnostic'];

/**
 * Older builds stored two modes; fold them onto the three. `transparent_stream` was those builds'
 * default and was saved with every other preference change, so it is not a deliberate choice of
 * the all-open Diagnostic view: it maps to Standard like `compact_worklog`.
 */
function readActivityMode(value: unknown): ActivityDisplayMode | null {
  if (value === 'clean' || value === 'standard' || value === 'diagnostic') return value;
  if (value === 'transparent_stream' || value === 'compact_worklog') return 'standard';
  return null;
}

/** Point sizes the chat transcript/composer render at for each ChatFontSize setting. */
export const CHAT_FONT_SIZES: Record<ChatFontSize, number> = { sm: 13, md: 14, lg: 16, xl: 18 };

export interface UiPreferences {
  cronAdvancedOpen: boolean;
  chatFontSize: ChatFontSize;
  busyTurnMode: BusyTurnMode;
  activityDisplayMode: ActivityDisplayMode;
  userBubble: UserBubbleStyle;
  /** Show the StepProgress dock above the composer while a turn runs. */
  stepDock: boolean;
  notify: NotifyLevel;
}

import { profileStorageKey } from './profileScope';

const KEY = profileStorageKey('astra.ui-preferences.v1');
const DEFAULTS: UiPreferences = {
  cronAdvancedOpen: true,
  chatFontSize: 'md',
  busyTurnMode: 'steer',
  activityDisplayMode: 'standard',
  userBubble: 'neutral',
  stepDock: true,
  notify: 'off',
};
let current = read();
const listeners = new Set<() => void>();

function read(): UiPreferences {
  if (typeof localStorage === 'undefined') return DEFAULTS;
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<UiPreferences>;
    return {
      cronAdvancedOpen: value.cronAdvancedOpen !== false,
      chatFontSize: value.chatFontSize && value.chatFontSize in CHAT_FONT_SIZES ? value.chatFontSize : DEFAULTS.chatFontSize,
      busyTurnMode: value.busyTurnMode === 'queue' || value.busyTurnMode === 'interrupt' || value.busyTurnMode === 'steer'
        ? value.busyTurnMode
        : DEFAULTS.busyTurnMode,
      activityDisplayMode: readActivityMode(value.activityDisplayMode) ?? DEFAULTS.activityDisplayMode,
      userBubble: value.userBubble === 'bot' || value.userBubble === 'edge' || value.userBubble === 'neutral'
        ? value.userBubble
        : DEFAULTS.userBubble,
      stepDock: value.stepDock !== false,
      notify: value.notify === 'needs_you' || value.notify === 'all' ? value.notify : 'off',
    };
  } catch {
    return DEFAULTS;
  }
}

export function getUiPreferences(): UiPreferences {
  return current;
}

export function updateUiPreferences(patch: Partial<UiPreferences>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((listener) => listener());
}

export function useUiPreferences(): UiPreferences {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => DEFAULTS,
  );
}

/* ---- Per-chat activity display override (the chat header's SegmentedControl) ---- */
const chatModeKey = (sessionId: string) => profileStorageKey(`astra.chat.displayMode.${sessionId}`);
const chatModeListeners = new Set<() => void>();

export function readChatActivityMode(sessionId: string): ActivityDisplayMode | null {
  try {
    return readActivityMode(localStorage.getItem(chatModeKey(sessionId)));
  } catch {
    return null;
  }
}

export function setChatActivityMode(sessionId: string, mode: ActivityDisplayMode) {
  try {
    localStorage.setItem(chatModeKey(sessionId), mode);
  } catch { /* Storage is optional; the choice then lasts this view only. */ }
  chatModeListeners.forEach((listener) => listener());
}

/** This chat's activity display: its own override, else the Settings default. */
export function useChatActivityMode(sessionId: string): ActivityDisplayMode {
  const prefs = useUiPreferences();
  const override = useSyncExternalStore(
    (listener) => {
      chatModeListeners.add(listener);
      return () => chatModeListeners.delete(listener);
    },
    () => readChatActivityMode(sessionId),
    () => null,
  );
  return override ?? prefs.activityDisplayMode;
}
