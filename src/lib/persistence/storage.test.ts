import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CORRUPT_KEY,
  PERSIST_KEY,
  RECOVERY_KEY,
  WRITE_DELAY_MS,
  createSafeStorage,
  isQuotaExceeded,
  type StorageLike,
} from './storage';
import { getPersistenceStatus, resetPersistenceStatus } from './health';

type FakeStorage = StorageLike & {
  data: Map<string, string>;
  writes: string[];
  failuresLeft: number;
  failure: Error;
};

function createFakeStorage(): FakeStorage {
  const storage: FakeStorage = {
    data: new Map<string, string>(),
    writes: [],
    failuresLeft: 0,
    failure: new DOMException('storage full', 'QuotaExceededError'),
    getItem: (key: string) => storage.data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storage.failuresLeft > 0) {
        storage.failuresLeft -= 1;
        throw storage.failure;
      }
      storage.data.set(key, value);
      storage.writes.push(key);
    },
    removeItem: (key: string) => {
      storage.data.delete(key);
    },
  };
  return storage;
}

function storedState(storage: FakeStorage, key = PERSIST_KEY) {
  const raw = storage.data.get(key);
  return raw ? JSON.parse(raw) : null;
}

beforeEach(() => {
  resetPersistenceStatus();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createSafeStorage', () => {
  it('coalesces rapid writes into a single storage write', () => {
    vi.useFakeTimers();
    const storage = createFakeStorage();
    const safe = createSafeStorage<{ count: number }>({
      storage,
      writeDelayMs: WRITE_DELAY_MS,
      attachFlushHandlers: false,
    });

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    vi.advanceTimersByTime(100);
    safe.setItem(PERSIST_KEY, { state: { count: 2 } });
    vi.advanceTimersByTime(100);
    safe.setItem(PERSIST_KEY, { state: { count: 3 } });
    vi.advanceTimersByTime(WRITE_DELAY_MS);

    expect(storage.writes.filter((key) => key === PERSIST_KEY)).toHaveLength(1);
    expect(storedState(storage).state.count).toBe(3);
  });

  it('writes nothing until the delay elapses, and flush writes immediately', () => {
    const storage = createFakeStorage();
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    expect(storage.data.has(PERSIST_KEY)).toBe(false);

    expect(safe.flush()).toBe(true);
    expect(storedState(storage).state.count).toBe(1);
  });

  it('reports a quota failure instead of dropping it, and recovers on the next write', () => {
    const storage = createFakeStorage();
    storage.failuresLeft = 1;
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    expect(safe.flush()).toBe(false);
    expect(storage.data.has(PERSIST_KEY)).toBe(false);

    const status = getPersistenceStatus();
    expect(status.kind).toBe('write-failed');
    if (status.kind !== 'write-failed') throw new Error('expected write-failed');
    expect(status.quotaExceeded).toBe(true);
    expect(status.message).toMatch(/storage is full/i);

    safe.setItem(PERSIST_KEY, { state: { count: 2 } });
    expect(safe.flush()).toBe(true);
    expect(getPersistenceStatus().kind).toBe('ok');
    expect(storedState(storage).state.count).toBe(2);
  });

  it('keeps a pending value after a failure so a later flush can still write it', () => {
    const storage = createFakeStorage();
    storage.failuresLeft = 1;
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    expect(safe.flush()).toBe(false);
    // No new change: the same pending payload is retried.
    expect(safe.flush()).toBe(true);
    expect(storedState(storage).state.count).toBe(1);
  });

  it('reports non-quota write failures with an honest message', () => {
    const storage = createFakeStorage();
    storage.failure = new DOMException('blocked', 'SecurityError');
    storage.failuresLeft = 1;
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    expect(safe.flush()).toBe(false);

    const status = getPersistenceStatus();
    expect(status.kind).toBe('write-failed');
    if (status.kind !== 'write-failed') throw new Error('expected write-failed');
    expect(status.quotaExceeded).toBe(false);
    expect(status.message).toMatch(/could not be saved/i);
  });

  it('reports unavailable storage rather than pretending to save', () => {
    const safe = createSafeStorage({ storage: null, attachFlushHandlers: false });
    expect(safe.getItem(PERSIST_KEY)).toBeNull();

    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    expect(safe.flush()).toBe(false);
    expect(getPersistenceStatus().kind).toBe('write-failed');
  });

  it('falls back to the recovery copy and parks the unreadable payload', () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, '{ not json');
    storage.data.set(RECOVERY_KEY, JSON.stringify({ state: { files: ['restored'] }, version: 0 }));
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    // The adapter is synchronous; PersistStorage's type also allows promises.
    const value = safe.getItem(PERSIST_KEY) as { state: { files: string[] } } | null;

    expect(value?.state).toEqual({ files: ['restored'] });
    expect(getPersistenceStatus().kind).toBe('recovered');
    expect(storage.data.get(CORRUPT_KEY)).toBe('{ not json');
    // The primary copy is repaired immediately so the next boot is clean.
    expect(storedState(storage).state).toEqual({ files: ['restored'] });
  });

  it('reports corruption when no usable copy exists', () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, '{ not json');
    storage.data.set(RECOVERY_KEY, 'also broken');
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    expect(safe.getItem(PERSIST_KEY)).toBeNull();
    const status = getPersistenceStatus();
    expect(status.kind).toBe('corrupt');
    if (status.kind !== 'corrupt') throw new Error('expected corrupt');
    expect(status.message).toMatch(/could not be read/i);
  });

  it('treats a payload without a state field as corrupt', () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, JSON.stringify({ files: [] }));
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    expect(safe.getItem(PERSIST_KEY)).toBeNull();
    expect(getPersistenceStatus().kind).toBe('corrupt');
  });

  it('removes both the primary and recovery copies', () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, JSON.stringify({ state: {} }));
    storage.data.set(RECOVERY_KEY, JSON.stringify({ state: {} }));
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    safe.removeItem(PERSIST_KEY);

    expect(storage.data.has(PERSIST_KEY)).toBe(false);
    expect(storage.data.has(RECOVERY_KEY)).toBe(false);
  });
});

describe('isQuotaExceeded', () => {
  it('recognises the quota error names and legacy codes browsers use', () => {
    expect(isQuotaExceeded(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaExceeded(new DOMException('full', 'NS_ERROR_DOM_QUOTA_REACHED'))).toBe(true);
    expect(isQuotaExceeded(Object.assign(new Error('full'), { code: 22 }))).toBe(true);
    expect(isQuotaExceeded(Object.assign(new Error('full'), { code: 1014 }))).toBe(true);
    expect(isQuotaExceeded(new Error('something else'))).toBe(false);
    expect(isQuotaExceeded('full')).toBe(false);
    expect(isQuotaExceeded(null)).toBe(false);
  });
});
