import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

it('defaults saved transcript activity to standard', async () => {
  const { useUiPreferences } = await import('./uiPreferences');
  const { renderHook } = await import('@testing-library/react');
  expect(renderHook(() => useUiPreferences()).result.current.activityDisplayMode).toBe('standard');
});

it('migrates the two legacy activity modes onto the three', async () => {
  const { profileStorageKey } = await import('./profileScope');
  localStorage.setItem(profileStorageKey('astra.ui-preferences.v1'), JSON.stringify({ activityDisplayMode: 'transparent_stream' }));
  const { useUiPreferences } = await import('./uiPreferences');
  const { renderHook } = await import('@testing-library/react');
  expect(renderHook(() => useUiPreferences()).result.current.activityDisplayMode).toBe('diagnostic');
});

it('lets one chat override the default activity display', async () => {
  const { setChatActivityMode, useChatActivityMode } = await import('./uiPreferences');
  const { act, renderHook } = await import('@testing-library/react');
  const one = renderHook(() => useChatActivityMode('s1'));
  const two = renderHook(() => useChatActivityMode('s2'));
  expect(one.result.current).toBe('standard');
  act(() => setChatActivityMode('s1', 'clean'));
  expect(one.result.current).toBe('clean');
  expect(two.result.current).toBe('standard');
});
