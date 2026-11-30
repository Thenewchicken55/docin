import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useUnsupportedViewport } from './useUnsupportedViewport';

function mockViewport(initialSupported: boolean) {
  let supported = initialSupported;
  const media: MediaQueryList = Object.assign(new EventTarget(), {
    matches: initialSupported,
    media: '(min-width: 768px) and (min-height: 600px)',
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  });
  Object.defineProperty(media, 'matches', { get: () => supported });
  vi.spyOn(window, 'matchMedia').mockReturnValue(media);
  return {
    media,
    change(nextSupported: boolean) {
      supported = nextSupported;
      act(() => { media.dispatchEvent(new Event('change')); });
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useUnsupportedViewport', () => {
  it('rejects an initially unsupported viewport', () => {
    mockViewport(false);
    const { result } = renderHook(() => useUnsupportedViewport());
    expect(result.current).toBe(true);
  });

  it('tracks entering and leaving the supported viewport range', () => {
    const viewport = mockViewport(true);
    const { result } = renderHook(() => useUnsupportedViewport());
    expect(result.current).toBe(false);

    viewport.change(false);
    expect(result.current).toBe(true);

    viewport.change(true);
    expect(result.current).toBe(false);
  });

  it('removes its media listener on unmount', () => {
    const { media } = mockViewport(true);
    const add = vi.spyOn(media, 'addEventListener');
    const remove = vi.spyOn(media, 'removeEventListener');
    const { unmount } = renderHook(() => useUnsupportedViewport());
    const listener = add.mock.calls[0][1];
    unmount();
    expect(remove).toHaveBeenCalledWith('change', listener);
  });
});
