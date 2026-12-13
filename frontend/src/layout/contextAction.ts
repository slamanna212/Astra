import type { Icon } from '@tabler/icons-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * The header's context action (DESIGN.md §2.3): one white button per route, the single most
 * likely "create" or "act" verb. Routes declare a default in navItems; a page that owns the
 * behaviour (open a create modal, refresh, upload) overrides it with `useContextAction`.
 * The fallback is always New chat; the button is never hidden.
 */
export interface ContextAction {
  label: string;
  icon: Icon;
  /** Navigate here on click. */
  to?: string;
  onClick?: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** Phone-only override (e.g. an open chat shows "Chat options"). */
  phone?: Omit<ContextAction, 'phone'>;
}

interface Entry {
  owner: symbol;
  action: ContextAction;
}

let stack: Entry[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function top(): ContextAction | null {
  return stack.length ? stack[stack.length - 1]!.action : null;
}

/** The action a page registered, if any (the most recently mounted wins). */
export function usePageContextAction(): ContextAction | null {
  return useSyncExternalStore(subscribe, top, () => null);
}

/**
 * Register this page's header action while mounted. Pass null to register nothing.
 * Callbacks are read through a ref, so a new closure every render doesn't churn the header.
 */
export function useContextAction(action: ContextAction | null) {
  const owner = useRef<symbol>(Symbol('context-action'));
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  const present = action !== null;
  const label = action?.label;
  const icon = action?.icon;
  const to = action?.to;
  const loading = action?.loading;
  const disabled = action?.disabled;
  const hasClick = Boolean(action?.onClick);
  const phoneLabel = action?.phone?.label;
  const phoneIcon = action?.phone?.icon;
  const phoneClick = Boolean(action?.phone?.onClick);
  useEffect(() => {
    const me = owner.current;
    if (!present) return;
    const entry: Entry = {
      owner: me,
      action: {
        label: label!,
        icon: icon!,
        to,
        loading,
        disabled,
        onClick: hasClick ? () => latest.current?.onClick?.() : undefined,
        phone: phoneLabel && phoneIcon
          ? { label: phoneLabel, icon: phoneIcon, onClick: phoneClick ? () => latest.current?.phone?.onClick?.() : undefined, to: latest.current?.phone?.to }
          : undefined,
      },
    };
    const index = stack.findIndex((item) => item.owner === me);
    stack = index >= 0 ? stack.map((item, i) => (i === index ? entry : item)) : [...stack, entry];
    emit();
  }, [present, label, icon, to, loading, disabled, hasClick, phoneLabel, phoneIcon, phoneClick]);
  useEffect(() => () => {
    const me = owner.current;
    if (stack.some((item) => item.owner === me)) {
      stack = stack.filter((item) => item.owner !== me);
      emit();
    }
  }, []);
  // Unregister when the action becomes null.
  useEffect(() => {
    if (present) return;
    const me = owner.current;
    if (stack.some((item) => item.owner === me)) {
      stack = stack.filter((item) => item.owner !== me);
      emit();
    }
  }, [present]);
}

/* ---- Phone header title: a detail view (an open chat) names itself in the header on phone. ---- */
let title: string | null = null;
const titleListeners = new Set<() => void>();

export function usePhoneHeaderTitle(): string | null {
  return useSyncExternalStore(
    (listener) => {
      titleListeners.add(listener);
      return () => titleListeners.delete(listener);
    },
    () => title,
    () => null,
  );
}

/** While mounted, show this title in the phone header in place of the section name. */
export function useHeaderTitle(value: string | null | undefined) {
  useEffect(() => {
    title = value ?? null;
    titleListeners.forEach((listener) => listener());
    return () => {
      title = null;
      titleListeners.forEach((listener) => listener());
    };
  }, [value]);
}
