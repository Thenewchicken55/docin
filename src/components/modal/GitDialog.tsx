import { useEffect, useId, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useWorkspaceIO } from '../../lib/files/desktopWorkspace';
import { commitGit, fetchGit, refreshGitStatus, useGit } from '../../lib/git/desktopGit';

type GitDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function GitDialog({ open, onOpenChange }: GitDialogProps) {
  const id = useId();
  const session = useWorkspaceIO((state) => state.session);
  const status = useGit((state) => state.status);
  const busy = useGit((state) => state.busy);
  const error = useGit((state) => state.error);
  const notice = useGit((state) => state.notice);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (open) void refreshGitStatus();
  }, [open, session?.token]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setMessage('');
      useGit.setState({ error: null, notice: null });
    }
    onOpenChange(nextOpen);
  };

  const handleCommit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void commitGit(message).then(committed => {
      if (committed) setMessage('');
    });
  };

  const branchLabel = status?.detached
    ? 'Detached HEAD'
    : status?.branch
      ? `Branch: ${status.branch}`
      : 'No branch';
  const branchDetails = status?.is_repo
    ? [
        branchLabel,
        status.upstream ? `→ ${status.upstream}` : null,
        status.ahead > 0 ? `ahead ${status.ahead}` : null,
        status.behind > 0 ? `behind ${status.behind}` : null,
      ].filter(Boolean).join(' ')
    : null;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content className="dialog-content" aria-describedby={`${id}-description`}>
          <Dialog.Title>Git</Dialog.Title>
          <Dialog.Description id={`${id}-description`} className="dialog-description">
            Git tools are available only in the desktop app and run inside the open workspace folder.
          </Dialog.Description>

          {!session ? (
            <p role="status">Open a workspace folder before using Git.</p>
          ) : (
            <>
              <div aria-live="polite">
                {busy && <p role="status">Running Git command…</p>}
                {!busy && !status && !error && <p role="status">Checking Git status…</p>}
                {status && !status.is_repo && (
                  <p role="status">
                    This workspace folder is not inside a Git repository. Run <code>git init</code> in the folder to enable these tools.
                  </p>
                )}
                {status?.is_repo && (
                  <div>
                    <p className="git-status-line">{branchDetails}</p>
                    {status.dirty ? (
                      <>
                        <p>Changed files in the workspace folder:</p>
                        <ul className="git-change-list" aria-label="Changed files">
                          {status.changes.map(change => (
                            <li key={change}>{change}</li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p>No uncommitted changes in the workspace folder.</p>
                    )}
                  </div>
                )}
              </div>

              {error && <p className="file-name-error" role="alert">{error}</p>}
              {notice && <p role="status">{notice}</p>}

              <form id={`${id}-form`} onSubmit={handleCommit}>
                <label className="dialog-label" htmlFor={`${id}-message`}>Commit message</label>
                <textarea
                  id={`${id}-message`}
                  className="dialog-input"
                  rows={3}
                  value={message}
                  onChange={event => setMessage(event.target.value)}
                  placeholder="Describe your changes"
                />
              </form>

              <div className="dialog-actions">
                <Dialog.Close asChild>
                  <button type="button" className="secondary-button">Close</button>
                </Dialog.Close>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => { void refreshGitStatus(); }}
                >
                  Refresh status
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || !status?.is_repo}
                  onClick={() => { void fetchGit(); }}
                >
                  Fetch
                </button>
                <button
                  type="submit"
                  form={`${id}-form`}
                  className="primary-button"
                  disabled={busy || !status?.is_repo || !status.dirty || !message.trim()}
                >
                  Commit changes
                </button>
              </div>
            </>
          )}

          {!session && (
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button type="button" className="secondary-button">Close</button>
              </Dialog.Close>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
