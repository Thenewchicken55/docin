import { describe, it, expect, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIsMobile } from './useIsMobile';

type Listener = () => void;

const originalMatchMedia = window.matchMedia;

function installMatchMedia(initialMatches: boolean) {
  const listeners = new Set<Listener>();
  const state = { matches: initialMatches };

  window.matchMedia = ((query: string) => ({
    get matches() {
      return state.matches;
    },
    media: query,
    onchange: null,
    addEventListener: (_event: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_event: string, listener: Listener) => listeners.delete(listener),
    addListener: (listener: Listener) => listeners.add(listener),
    removeListener: (listener: Listener) => listeners.delete(listener),
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;

  return {
    listeners,
    set(matches: boolean) {
      state.matches = matches;
      act(() => {
        listeners.forEach((listener) => listener());
      });
    },
  };
}

function setInnerWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  setInnerWidth(1024);
});

describe('useIsMobile', () => {
  it('reads the initial width', () => {
    setInnerWidth(390);
    installMatchMedia(true);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);
  });

  it('follows the media query when the viewport grows and shrinks', () => {
    setInnerWidth(390);
    const media = installMatchMedia(true);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);

    media.set(false);
    expect(result.current).toBe(false);

    media.set(true);
    expect(result.current).toBe(true);
  });

  it('removes its listener on unmount', () => {
    const media = installMatchMedia(false);
    const { unmount } = renderHook(() => useIsMobile());
    expect(media.listeners.size).toBe(1);
    unmount();
    expect(media.listeners.size).toBe(0);
  });
});
