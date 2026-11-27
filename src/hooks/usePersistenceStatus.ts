import { useSyncExternalStore } from 'react';
import {
  getPersistenceStatus,
  subscribePersistenceStatus,
  type PersistenceStatus,
} from '../lib/persistence/health';

export function usePersistenceStatus(): PersistenceStatus {
  return useSyncExternalStore(
    subscribePersistenceStatus,
    getPersistenceStatus,
    getPersistenceStatus
  );
}
