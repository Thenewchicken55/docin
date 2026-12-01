import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DocumentIndexCache, IndexedDocument } from '../lib/markdown/documentIndex';
import { useWorkspaceIndex } from './useWorkspaceIndex';

const { update } = vi.hoisted(() => ({ update: vi.fn<DocumentIndexCache['update']>() }));

vi.mock('../lib/markdown/documentIndex', () => ({
  DocumentIndexCache: class {
    update = update;
  },
}));

const file = { path: 'docs/a.md', name: 'a.md', content: '# First' };
const indexed: IndexedDocument[] = [{ path: file.path, identity: 1, headings: [] }];

async function advance(milliseconds = 250) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await vi.dynamicImportSettled();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  update.mockReset().mockResolvedValue(indexed);
  useWorkspaceStore.getState().reset();
  useWorkspaceStore.getState().replaceWorkspace([file], file.path);
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('useWorkspaceIndex', () => {
  it('debounces rapid edits and indexes only the latest workspace snapshot', async () => {
    const { result } = renderHook(useWorkspaceIndex);
    expect(result.current.loading).toBe(true);
    await advance(249);
    expect(update).not.toHaveBeenCalled();

    act(() => useWorkspaceStore.getState().updateFileContent(file.path, '# Intermediate'));
    await advance(249);
    expect(update).not.toHaveBeenCalled();
    act(() => useWorkspaceStore.getState().updateFileContent(file.path, '# Latest'));
    await advance();

    const state = useWorkspaceStore.getState();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      state.files, state.fileIds, state.workspaceRevision, expect.any(AbortSignal),
    );
    expect(result.current).toEqual({ documents: indexed, loading: false, error: null });
  });

  it('aborts superseded indexing and ignores results that resolve out of order', async () => {
    let finishFirst!: (documents: IndexedDocument[]) => void;
    let finishSecond!: (documents: IndexedDocument[]) => void;
    update.mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { finishSecond = resolve; }));
    const { result } = renderHook(useWorkspaceIndex);
    await advance();
    const firstSignal = update.mock.calls[0][3]!;

    act(() => useWorkspaceStore.getState().updateFileContent(file.path, '# Current'));
    expect(firstSignal.aborted).toBe(true);
    await advance();
    const current = [{ ...indexed[0], identity: 2 }];
    await act(async () => { finishSecond(current); });
    expect(result.current.documents).toEqual(current);
    await act(async () => { finishFirst(indexed); });
    expect(result.current).toEqual({ documents: current, loading: false, error: null });
  });

  it('hides the old workspace index immediately on replacement and aborts on unmount', async () => {
    const { result, unmount } = renderHook(useWorkspaceIndex);
    await advance();
    expect(result.current.documents).toEqual(indexed);

    let finish!: (documents: IndexedDocument[]) => void;
    update.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    act(() => useWorkspaceStore.getState().replaceWorkspace(
      [{ ...file, content: '# Replacement' }], file.path,
    ));
    expect(result.current).toEqual({ documents: [], loading: true, error: null });
    await advance();
    const signal = update.mock.calls[1][3]!;
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(indexed); });
  });

  it('reports indexing failures explicitly and recovers after the next edit', async () => {
    update.mockRejectedValueOnce(new Error('Parser unavailable'));
    const { result } = renderHook(useWorkspaceIndex);
    await advance();
    expect(result.current).toEqual({
      documents: [], loading: false, error: 'Could not index Markdown headings: Error: Parser unavailable',
    });

    act(() => useWorkspaceStore.getState().updateFileContent(file.path, '# Retry'));
    await advance();
    expect(update).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual({ documents: indexed, loading: false, error: null });
  });
});
