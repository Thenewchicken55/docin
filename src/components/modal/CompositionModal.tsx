import { lazy, Suspense, useId, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { DocumentFile } from '../../types/workspace';
import { isMarkdownPath } from '../../lib/project/format';
import { buildProjectComposition } from '../../lib/workspace/composition';

const MarkdownPreview = lazy(() => import('../../lib/markdown/renderer').then(module => ({ default: module.MarkdownPreview })));

type CompositionModalProps = {
  isOpen: boolean;
  onClose: () => void;
  files: DocumentFile[];
  selectedPaths: string[];
  onTogglePath: (path: string) => void;
  onSelectPaths: (paths: string[]) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

export function CompositionModal({
  isOpen,
  onClose,
  files,
  selectedPaths,
  onTogglePath,
  onSelectPaths,
  onCloseAutoFocus,
}: CompositionModalProps) {
  const [fileName, setFileName] = useState('composed-document');
  const fileListId = useId();
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const markdownFiles = useMemo(() => files.filter(file => isMarkdownPath(file.path)), [files]);
  const selectedFiles = useMemo(() => markdownFiles.filter(file => selectedPaths.includes(file.path)), [markdownFiles, selectedPaths]);
  const composition = useMemo(() => {
    try { return { ok: true as const, ...buildProjectComposition(selectedFiles, files) }; }
    catch (error) { return { ok: false as const, error: `Cannot compose documents: ${String(error)}` }; }
  }, [selectedFiles, files]);
  const composedContent = composition.ok ? composition.content : '';
  const canExport = composition.ok && Boolean(composedContent.trim());

  const handleCopyToClipboard = async () => {
    setFeedback(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable. Use Download .md instead.');
      await navigator.clipboard.writeText(composedContent);
      setFeedback({ error: false, message: 'Composition copied to clipboard.' });
    } catch (error) {
      setFeedback({ error: true, message: `Could not copy composition: ${String(error)}` });
    }
  };

  const handleDownload = () => {
    setFeedback(null);
    try {
      const base = fileName.trim().replace(/(?:\.md)+$/i, '').toLowerCase().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'composed-document';
      const url = URL.createObjectURL(new Blob([composedContent], { type: 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${base}.md`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoking synchronously can cancel the download in Chromium before it reads the blob.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setFeedback({ error: false, message: 'Markdown download started.' });
    } catch (error) {
      setFeedback({ error: true, message: `Could not download composition: ${String(error)}` });
    }
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content
          className="dialog-content modal-content composition-dialog"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <div className="modal-header">
            <Dialog.Title>Compose Document</Dialog.Title>
            <Dialog.Close asChild><button className="close-button" aria-label="Close composer">×</button></Dialog.Close>
          </div>
          <div className="modal-body">
            <div className="composition-section">
              <label htmlFor="composition-filename">File name</label>
              <input
                id="composition-filename"
                type="text"
                autoFocus
                value={fileName}
                onChange={e => setFileName(e.target.value)}
                placeholder="Enter file name..."
                className="document-title-input"
              />
            </div>
            <div className="composition-section">
              <h3>Select Files</h3>
              <Dialog.Description className="dialog-description">Markdown files are appended in the order below. Text files are not included.</Dialog.Description>
              <div className="composition-actions">
                <button className="secondary-button" onClick={() => onSelectPaths(markdownFiles.map(file => file.path))}>Select all</button>
                <button className="secondary-button" onClick={() => onSelectPaths([])}>Clear selection</button>
              </div>
              <fieldset className="file-list">
                <legend>Markdown files</legend>
                {markdownFiles.map((file, index) => {
                  const isSelected = selectedPaths.includes(file.path);
                  return (
                    <div className="composition-file" key={file.path}>
                      <label htmlFor={`${fileListId}-${index}`}>
                        <input
                          id={`${fileListId}-${index}`}
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onTogglePath(file.path)}
                        />
                        {file.path}{!file.content.trim() && ' (empty)'}
                      </label>
                    </div>
                  );
                })}
              </fieldset>
            </div>
            <div className="composition-section">
              <h3>Preview</h3>
              {!composition.ok && <p role="alert">{composition.error}</p>}
              {composedContent.trim() ? (
                <div className="composed-preview composed-preview-rendered">
                  <Suspense fallback={<p role="status">Loading preview...</p>}>
                    <MarkdownPreview content={composedContent} />
                  </Suspense>
                </div>
              ) : (
                <pre className="composed-preview">{selectedFiles.length ? 'Selected files are empty.' : 'No files selected'}</pre>
              )}
              {composition.ok && composition.warnings.length > 0 && <ul className="composition-warnings" aria-label="Composition warnings">{composition.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
              {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
            </div>
          </div>
          <div className="modal-footer">
            <button className="secondary-button" disabled={!canExport} onClick={handleCopyToClipboard}>
              Copy to Clipboard
            </button>
            <button className="secondary-button" disabled={!canExport} onClick={handleDownload}>
              Download .md
            </button>
            <Dialog.Close asChild><button className="primary-button">
              Close
            </button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
