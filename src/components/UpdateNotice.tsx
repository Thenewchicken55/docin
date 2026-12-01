import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { isDesktop, useWorkspaceIO } from '../lib/files/desktopWorkspace';
import { flushWorkspacePersistence } from '../store/workspaceStore';

export function UpdateNotice() {
  const [available, setAvailable] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);

  useEffect(() => {
    if (!import.meta.env.PROD || isDesktop() || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let unregisterListeners = () => {};
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then(registration => {
      if (disposed) return;
      registrationRef.current = registration;
      const installing = new Set<ServiceWorker>();
      const changed = () => {
        if (!disposed && registration.waiting && navigator.serviceWorker.controller) setAvailable(true);
      };
      const found = () => {
        const worker = registration.installing;
        if (worker) {
          installing.add(worker);
          worker.addEventListener('statechange', changed);
        }
      };
      registration.addEventListener('updatefound', found);
      found();
      changed();
      unregisterListeners = () => {
        registration.removeEventListener('updatefound', found);
        installing.forEach(worker => worker.removeEventListener('statechange', changed));
      };
    }).catch(() => { if (!disposed) setError('Offline support could not start. Browser-saved documents are unchanged.'); });
    return () => { disposed = true; unregisterListeners(); };
  }, []);

  const update = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    if (useWorkspaceIO.getState().busy) {
      setError('Wait for the current project operation to finish before updating.');
      busyRef.current = false;
      setBusy(false);
      return;
    }
    if (!flushWorkspacePersistence()) {
      setError('Changes could not be saved to browser storage. Export a project ZIP before updating.');
      busyRef.current = false;
      setBusy(false);
      return;
    }
    const waiting = registrationRef.current?.waiting;
    if (!waiting) {
      setError('The update is no longer waiting. Reload manually after saving your work.');
      busyRef.current = false;
      setBusy(false);
      return;
    }
    const channel = new MessageChannel();
    let approved = false;
    let changed = false;
    const reload = () => {
      changed = true;
      if (approved) window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', reload);
    const cleanup = () => {
      channel.port1.close();
      navigator.serviceWorker.removeEventListener('controllerchange', reload);
      busyRef.current = false;
      setBusy(false);
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      setError('The update did not finish. Your current session has been kept.');
    }, 10_000);
    channel.port1.onmessage = event => {
      channel.port1.close();
      const data: unknown = event.data;
      if (data && typeof data === 'object' && 'status' in data && data.status === 'activating') {
        approved = true;
        if (changed) window.location.reload();
      } else {
        window.clearTimeout(timeout);
        cleanup();
        setError('Close other Docin tabs before updating. Their unsaved edits must not be interrupted.');
      }
    };
    try {
      waiting.postMessage({ type: 'ACTIVATE_UPDATE' }, [channel.port2]);
    } catch {
      window.clearTimeout(timeout);
      cleanup();
      setError('The update could not be activated. Your current session has been kept.');
    }
  };

  if (!available && !error) return null;
  return (
    <>
      <div className="persistence-notice" role={error && !confirm ? 'alert' : 'status'}>
        <span>{(!confirm && error) || 'A Docin update is ready. Your current session will not reload automatically.'}</span>
        {available && <button onClick={() => setConfirm(true)}>Review update</button>}
      </div>
      <Dialog.Root open={confirm} onOpenChange={open => { if (!busy) setConfirm(open); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-backdrop" />
          <Dialog.Content className="dialog-content">
            <Dialog.Title>Update Docin?</Dialog.Title>
            <Dialog.Description className="dialog-description">
              Close other Docin tabs first. Documents will be kept in browser recovery before reloading.
              This does not write a project folder or download a ZIP. Undo history will reset.
            </Dialog.Description>
            {error && <p role="alert">{error}</p>}
            <div className="dialog-actions">
              <Dialog.Close asChild><button className="secondary-button" autoFocus disabled={busy}>Later</button></Dialog.Close>
              <button className="primary-button" onClick={() => { void update(); }} disabled={busy}>
                {busy ? 'Updating...' : 'Keep recovery and reload'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
