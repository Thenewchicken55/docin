/**
 * Health of the local persistence layer, observed by the UI.
 *
 * `persist` swallows storage failures on its own, so the storage adapter reports
 * them here instead of letting them disappear into the console.
 */
export type PersistenceStatus =
  | { kind: 'ok' }
  | { kind: 'recovered'; at: number }
  | { kind: 'corrupt'; at: number; message: string }
  | { kind: 'write-failed'; at: number; quotaExceeded: boolean; message: string };

let status: PersistenceStatus = { kind: 'ok' };
const listeners = new Set<() => void>();

export function getPersistenceStatus(): PersistenceStatus {
  return status;
}

export function setPersistenceStatus(next: PersistenceStatus): void {
  status = next;
  for (const listener of listeners) listener();
}

export function subscribePersistenceStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetPersistenceStatus(): void {
  setPersistenceStatus({ kind: 'ok' });
}
