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
  vi.restoreAllMocks();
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
    expect(storage.writes).toEqual([]);
    vi.advanceTimersByTime(WRITE_DELAY_MS - 200);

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

  it('reports serialization failures and can save the next serializable value', () => {
    const storage = createFakeStorage();
    const safe = createSafeStorage<{ self?: unknown }>({ storage, attachFlushHandlers: false });
    const circular: { self?: unknown } = {};
    circular.self = circular;
    safe.setItem(PERSIST_KEY, { state: circular });

    expect(safe.flush()).toBe(false);
    expect(storage.writes).toEqual([]);
    expect(getPersistenceStatus()).toMatchObject({
      kind: 'write-failed',
      quotaExceeded: false,
      message: expect.stringMatching(/could not be serialized/i),
    });

    safe.setItem(PERSIST_KEY, { state: {} });
    expect(safe.flush()).toBe(true);
    expect(storedState(storage).state).toEqual({});
    expect(getPersistenceStatus().kind).toBe('ok');
  });

  it('refreshes recovery only at its interval while always saving the primary copy', () => {
    const storage = createFakeStorage();
    let time = 1_000;
    const safe = createSafeStorage({
      storage,
      now: () => time,
      recoveryIntervalMs: 100,
      attachFlushHandlers: false,
    });
    safe.setItem(PERSIST_KEY, { state: { count: 1 } });
    safe.flush();
    expect(storedState(storage, RECOVERY_KEY).state.count).toBe(1);

    time += 99;
    safe.setItem(PERSIST_KEY, { state: { count: 2 } });
    safe.flush();
    expect(storedState(storage).state.count).toBe(2);
    expect(storedState(storage, RECOVERY_KEY).state.count).toBe(1);

    time += 1;
    safe.setItem(PERSIST_KEY, { state: { count: 3 } });
    safe.flush();
    expect(storedState(storage, RECOVERY_KEY).state.count).toBe(3);
  });

  it('does not report the primary save as failed when only the recovery copy cannot be written', () => {
    const storage = createFakeStorage();
    const setItem = storage.setItem;
    vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if (key === RECOVERY_KEY) throw new DOMException('storage full', 'QuotaExceededError');
      setItem(key, value);
    });
    const safe = createSafeStorage({ storage, now: () => 100_000, attachFlushHandlers: false });
    safe.setItem(PERSIST_KEY, { state: { count: 1 } });

    expect(safe.flush()).toBe(true);
    expect(storedState(storage).state.count).toBe(1);
    expect(storage.data.has(RECOVERY_KEY)).toBe(false);
    expect(getPersistenceStatus().kind).toBe('ok');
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

  it('returns recovered data but keeps the failure visible until repairing the primary succeeds', async () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, '{ broken');
    storage.data.set(RECOVERY_KEY, JSON.stringify({ state: { count: 7 }, version: 1 }));
    const setItem = storage.setItem;
    const write = vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if (key === PERSIST_KEY) throw new DOMException('storage full', 'QuotaExceededError');
      setItem(key, value);
    });
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    expect(await safe.getItem(PERSIST_KEY)).toEqual({ state: { count: 7 }, version: 1 });
    expect(storage.data.get(CORRUPT_KEY)).toBe('{ broken');
    expect(storage.data.get(PERSIST_KEY)).toBe('{ broken');
    expect(getPersistenceStatus().kind).toBe('write-failed');

    write.mockImplementation(setItem);
    expect(safe.flush()).toBe(true);
    expect(storedState(storage)).toEqual({ state: { count: 7 }, version: 1 });
    expect(getPersistenceStatus().kind).toBe('ok');
  });

  it('treats a payload without a state field as corrupt', () => {
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, JSON.stringify({ files: [] }));
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });

    expect(safe.getItem(PERSIST_KEY)).toBeNull();
    expect(getPersistenceStatus().kind).toBe('corrupt');
  });

  it('removes both copies and cancels pending writes so deleted data cannot reappear', () => {
    vi.useFakeTimers();
    const storage = createFakeStorage();
    storage.data.set(PERSIST_KEY, JSON.stringify({ state: {} }));
    storage.data.set(RECOVERY_KEY, JSON.stringify({ state: {} }));
    const safe = createSafeStorage({ storage, attachFlushHandlers: false });
    safe.setItem(PERSIST_KEY, { state: { pending: true } });

    safe.removeItem(PERSIST_KEY);
    vi.advanceTimersByTime(WRITE_DELAY_MS * 2);
    expect(safe.flush()).toBe(true);

    expect(storage.data.has(PERSIST_KEY)).toBe(false);
    expect(storage.data.has(RECOVERY_KEY)).toBe(false);
    expect(storage.writes).toEqual([]);
  });

  it('flushes on page hide or hidden visibility, but not when the document remains visible', () => {
    vi.useFakeTimers();
    const storage = createFakeStorage();
    const windowListeners = vi.spyOn(window, 'addEventListener');
    const documentListeners = vi.spyOn(document, 'addEventListener');
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const safe = createSafeStorage({ storage });

    try {
      safe.setItem(PERSIST_KEY, { state: { count: 1 } });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(storage.data.has(PERSIST_KEY)).toBe(false);

      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(storedState(storage).state.count).toBe(1);

      safe.setItem(PERSIST_KEY, { state: { count: 2 } });
      window.dispatchEvent(new Event('pagehide'));
      expect(storedState(storage).state.count).toBe(2);
      vi.advanceTimersByTime(WRITE_DELAY_MS);
      expect(storage.writes.filter((key) => key === PERSIST_KEY)).toHaveLength(2);
    } finally {
      const pagehide = windowListeners.mock.calls.find(([event]) => event === 'pagehide')?.[1];
      const hidden = documentListeners.mock.calls.find(([event]) => event === 'visibilitychange')?.[1];
      if (pagehide) window.removeEventListener('pagehide', pagehide);
      if (hidden) document.removeEventListener('visibilitychange', hidden);
    }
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
