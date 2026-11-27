import clsx from 'clsx';
import { usePersistenceStatus } from '../hooks/usePersistenceStatus';
import { resetPersistenceStatus } from '../lib/persistence/health';

/**
 * Visible warning when documents stop being saved. Silently failing persistence
 * would be the worst possible outcome: the editor keeps looking healthy while
 * the only copy of the user's work goes stale.
 */
export function PersistenceNotice() {
  const status = usePersistenceStatus();

  if (status.kind === 'ok') return null;

  if (status.kind === 'recovered') {
    return (
      <div className="persistence-notice" role="status">
        <span>Recovered your documents from a backup copy after the saved workspace could not be read.</span>
        <button className="persistence-notice-dismiss" onClick={resetPersistenceStatus}>
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div
      className={clsx('persistence-notice', 'persistence-notice-error')}
      role="alert"
      data-quota-exceeded={status.kind === 'write-failed' && status.quotaExceeded ? 'true' : undefined}
    >
      <span>{status.message}</span>
    </div>
  );
}
