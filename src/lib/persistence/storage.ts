import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { getPersistenceStatus, setPersistenceStatus } from './health';

/** Key holding the workspace, and the only copy of a user's documents today (K1). */
export const PERSIST_KEY = 'docin-workspace';
/** Rolling backup copy, read when the primary copy cannot be parsed. */
export const RECOVERY_KEY = 'docin-workspace.recovery';
/** Unreadable payload, parked instead of destroyed so it can be inspected. */
export const CORRUPT_KEY = 'docin-workspace.corrupt';

/** Coalescing window: at most one write per window while typing. */
export const WRITE_DELAY_MS = 300;
/** How often the recovery copy is refreshed. */
export const RECOVERY_INTERVAL_MS = 30_000;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type SafeStorage<S> = PersistStorage<S> & {
  /** Writes any pending state immediately (used on page hide and in tests). */
  flush: () => boolean;
};

type SafeStorageOptions = {
  /** Pass `null` to simulate a browser/webview without usable storage. */
  storage?: StorageLike | null;
  writeDelayMs?: number;
  recoveryIntervalMs?: number;
  now?: () => number;
  attachFlushHandlers?: boolean;
};

export function isQuotaExceeded(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { name?: string; code?: number };
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  );
}

/**
 * A Zustand storage adapter that
 * - coalesces writes so keystrokes do not re-serialize the workspace per character,
 * - flushes on `pagehide`/`visibilitychange` so a reload cannot outrun the timer,
 * - reports quota and availability failures instead of dropping them,
 * - falls back to a recovery copy when the primary payload is unreadable,
 * - parks an unreadable payload under `CORRUPT_KEY` rather than overwriting it.
 */
export function createSafeStorage<S>(options: SafeStorageOptions = {}): SafeStorage<S> {
  const writeDelayMs = options.writeDelayMs ?? WRITE_DELAY_MS;
  const recoveryIntervalMs = options.recoveryIntervalMs ?? RECOVERY_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let lastRecoveryAt = 0;

  const resolve = (): StorageLike | null => {
    if (options.storage !== undefined) return options.storage;
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };

  const read = (key: string): string | null => {
    const storage = resolve();
    if (!storage) return null;
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };

  const parse = (raw: string | null): StorageValue<S> | null => {
    if (raw === null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && 'state' in parsed) {
        return parsed as StorageValue<S>;
      }
    } catch {
      /* unreadable payload: the caller decides what to do */
    }
    return null;
  };

  const write = (): boolean => {
    if (!pending) return true;

    const storage = resolve();
    if (!storage) {
      setPersistenceStatus({
        kind: 'write-failed',
        at: now(),
        quotaExceeded: false,
        message: 'Browser storage is unavailable, so changes are not being saved.',
      });
      pending = null;
      return false;
    }

    const { name, value } = pending;
    let text: string;
    try {
      text = JSON.stringify(value);
    } catch {
      setPersistenceStatus({
        kind: 'write-failed',
        at: now(),
        quotaExceeded: false,
        message: 'Your documents could not be serialized for saving.',
      });
      pending = null;
      return false;
    }

    try {
      storage.setItem(name, text);
    } catch (error) {
      const quotaExceeded = isQuotaExceeded(error);
      setPersistenceStatus({
        kind: 'write-failed',
        at: now(),
        quotaExceeded,
        message: quotaExceeded
          ? 'Browser storage is full, so your latest changes are not being saved. Export the project to keep them.'
          : 'Your latest changes could not be saved to browser storage.',
      });
      // Keep the pending value: a later write can still succeed once space is freed.
      return false;
    }

    pending = null;
    if (getPersistenceStatus().kind === 'write-failed') {
      setPersistenceStatus({ kind: 'ok' });
    }

    if (now() - lastRecoveryAt >= recoveryIntervalMs) {
      try {
        storage.setItem(RECOVERY_KEY, text);
        lastRecoveryAt = now();
      } catch {
        /* the backup is best effort; the primary write already succeeded */
      }
    }

    return true;
  };

  const flush = (): boolean => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    return write();
  };

  const schedule = (): void => {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      write();
    }, writeDelayMs);
  };

  const storage: SafeStorage<S> = {
    getItem: (name) => {
      const primaryRaw = read(name);
      const primary = parse(primaryRaw);
      if (primary) return primary;

      const target = resolve();
      if (primaryRaw !== null) {
        try {
          target?.setItem(CORRUPT_KEY, primaryRaw);
        } catch {
          /* parking the unreadable payload is best effort */
        }
      }

      const recovery = parse(read(RECOVERY_KEY));
      if (recovery) {
        pending = { name, value: recovery };
        lastRecoveryAt = now();
        // Repair the primary copy immediately so the next boot is clean.
        if (write()) setPersistenceStatus({ kind: 'recovered', at: now() });
        return recovery;
      }

      if (primaryRaw !== null) {
        setPersistenceStatus({
          kind: 'corrupt',
          at: now(),
          message:
            'Your saved workspace could not be read, so Docin started from the template documents. The unreadable data is still in browser storage.',
        });
      }
      return null;
    },

    setItem: (name, value) => {
      pending = { name, value };
      schedule();
    },

    removeItem: (name) => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pending = null;
      const target = resolve();
      try {
        target?.removeItem(name);
        target?.removeItem(RECOVERY_KEY);
      } catch {
        /* nothing else to do if storage refuses removal */
      }
    },

    flush,
  };

  if (options.attachFlushHandlers !== false && typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => flush());
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
    }
  }

  return storage;
}
