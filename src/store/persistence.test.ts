import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CORRUPT_KEY,
  PERSIST_KEY,
  RECOVERY_KEY,
  WRITE_DELAY_MS,
} from '../lib/persistence/storage';
import { getPersistenceStatus, resetPersistenceStatus } from '../lib/persistence/health';
import { flushWorkspacePersistence, useWorkspaceStore } from './workspaceStore';

beforeEach(() => {
  useWorkspaceStore.getState().reset();
  flushWorkspacePersistence();
  localStorage.clear();
  resetPersistenceStatus();
});

describe('workspace persistence', () => {
  it('debounces writes and stores the latest content once the window elapses', () => {
    vi.useFakeTimers();
    const path = useWorkspaceStore.getState().files[0].path;

    useWorkspaceStore.getState().updateFileContent(path, '# first');
    useWorkspaceStore.getState().updateFileContent(path, '# debounced');

    expect(localStorage.getItem(PERSIST_KEY)).toBeNull();

    vi.advanceTimersByTime(WRITE_DELAY_MS + 10);

    const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) ?? 'null');
    expect(saved.state.files.find((file: { path: string }) => file.path === path)?.content).toBe(
      '# debounced'
    );
    vi.useRealTimers();
  });

  it('flushes pending edits before the window elapses', () => {
    const path = useWorkspaceStore.getState().files[0].path;
    useWorkspaceStore.getState().updateFileContent(path, '# flushed');

    expect(flushWorkspacePersistence()).toBe(true);

    const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) ?? 'null');
    expect(saved.state.files.find((file: { path: string }) => file.path === path)?.content).toBe(
      '# flushed'
    );
  });

  it('keeps workspace replacement identity out of persisted data and preserves it on rehydration', async () => {
    const { files, selectedPath, projectName } = useWorkspaceStore.getState();
    useWorkspaceStore.getState().replaceWorkspace(files, selectedPath, projectName);
    const revision = useWorkspaceStore.getState().workspaceRevision;
    expect(flushWorkspacePersistence()).toBe(true);

    const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) ?? 'null');
    expect(saved.state.files).toEqual(files);
    expect(saved.state).not.toHaveProperty('workspaceRevision');
    await useWorkspaceStore.persist.rehydrate();
    expect(useWorkspaceStore.getState().workspaceRevision).toBe(revision);
  });

  it('boots from the template documents when the payload is corrupt, without deleting it', async () => {
    localStorage.setItem(PERSIST_KEY, '{ this is definitely not json');
    localStorage.setItem(RECOVERY_KEY, 'nor is this');

    await useWorkspaceStore.persist.rehydrate();

    expect(useWorkspaceStore.getState().files.length).toBeGreaterThan(0);
    expect(getPersistenceStatus().kind).toBe('corrupt');
    expect(localStorage.getItem(CORRUPT_KEY)).toBe('{ this is definitely not json');
  });

  it('boots from the recovery copy when the primary payload is corrupt', async () => {
    localStorage.setItem(PERSIST_KEY, '{ broken');
    localStorage.setItem(
      RECOVERY_KEY,
      JSON.stringify({
        version: 0,
        state: {
          files: [{ path: 'docs/restored.md', name: 'restored.md', content: '# Restored' }],
          selectedPath: 'docs/restored.md',
          projectName: 'Recovered',
        },
      })
    );

    await useWorkspaceStore.persist.rehydrate();

    const state = useWorkspaceStore.getState();
    expect(state.files.map((file) => file.path)).toEqual(['docs/restored.md']);
    expect(state.selectedPath).toBe('docs/restored.md');
    expect(state.projectName).toBe('Recovered');
    expect(getPersistenceStatus().kind).toBe('recovered');
    expect(localStorage.getItem(CORRUPT_KEY)).toBe('{ broken');
  });

  it('normalizes a structurally wrong payload instead of crashing on it', async () => {
    localStorage.setItem(
      PERSIST_KEY,
      JSON.stringify({
        version: 0,
        state: {
          files: 'not an array',
          selectedPath: 42,
          theme: 'neon',
          fontSize: 900,
        },
      })
    );

    await useWorkspaceStore.persist.rehydrate();

    const state = useWorkspaceStore.getState();
    expect(state.files.length).toBeGreaterThan(0);
    expect(state.theme).toBe('dark');
    expect(state.fontSize).toBe(32);
  });
});
