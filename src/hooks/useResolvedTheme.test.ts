import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useResolvedTheme } from './useResolvedTheme';
import { useWorkspaceStore } from '../store/workspaceStore';

function mockSystemTheme(initialDark: boolean) {
  let dark = initialDark;
  const media: MediaQueryList = Object.assign(new EventTarget(), {
    matches: initialDark,
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  });
  Object.defineProperty(media, 'matches', { get: () => dark });
  vi.spyOn(window, 'matchMedia').mockReturnValue(media);
  return {
    media,
    change(nextDark: boolean) {
      dark = nextDark;
      act(() => { media.dispatchEvent(new Event('change')); });
    },
  };
}

beforeEach(() => {
  useWorkspaceStore.getState().reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useResolvedTheme', () => {
  it('follows operating-system changes in auto mode without changing the saved preference', () => {
    const system = mockSystemTheme(false);
    useWorkspaceStore.getState().setTheme('auto');
    const { result } = renderHook(() => useResolvedTheme());
    expect(result.current).toBe('light');

    system.change(true);
    expect(result.current).toBe('dark');
    system.change(false);
    expect(result.current).toBe('light');
    expect(useWorkspaceStore.getState().theme).toBe('auto');
  });

  it.each(['dark', 'light'] as const)('keeps an explicit %s override when the OS changes', (theme) => {
    const system = mockSystemTheme(false);
    useWorkspaceStore.getState().setTheme(theme);
    const { result } = renderHook(() => useResolvedTheme());

    system.change(true);
    system.change(false);

    expect(result.current).toBe(theme);
    expect(useWorkspaceStore.getState().theme).toBe(theme);
  });

  it('uses the current OS preference when switching back to auto', () => {
    mockSystemTheme(true);
    const { result } = renderHook(() => useResolvedTheme());
    act(() => { useWorkspaceStore.getState().setTheme('auto'); });
    expect(result.current).toBe('dark');
  });

  it('removes its media listener on unmount', () => {
    const { media } = mockSystemTheme(false);
    const add = vi.spyOn(media, 'addEventListener');
    const remove = vi.spyOn(media, 'removeEventListener');
    const { unmount } = renderHook(() => useResolvedTheme());
    const listener = add.mock.calls[0][1];
    unmount();
    expect(remove).toHaveBeenCalledWith('change', listener);
  });
});
