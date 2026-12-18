import { useId, useRef, useState, type ChangeEvent, type ReactElement, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { parseHeadings } from '../../lib/markdown/headingParser';
import type { WorkspaceIndex } from '../../lib/markdown/documentIndex';
import { relativeHeadingHref } from '../../lib/markdown/workspaceLinks';
import {
  createFigureReference,
  renderFigureReference,
} from '../../lib/refs/figureReferences';
import {
  createHeadingReference,
  renderHeadingReference,
} from '../../lib/refs/headingReferences';
import {
  createImageEntry,
  extractFigureCaptions,
  isSafeImageSource,
  renderImageEntry,
} from '../../lib/images/imageSupport';
import { readImageFile, relativeAssetHref } from '../../lib/images/assets';
import { useWorkspaceStore } from '../../store/workspaceStore';

type ReferencePickerDialogProps = {
  kind: 'heading' | 'figure';
  markdown: string;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onInsert: (value: string) => void;
  index?: WorkspaceIndex;
  currentPath?: string;
};

function escapeReferenceLabel(label: string): string {
  return label.replace(/([\\[\]*_`~])/g, '\\$1').replace(/[\r\n]+/g, ' ');
}

export function ReferencePickerDialog({ kind, markdown, trigger, onInsert, open: controlledOpen, onOpenChange, onCloseAutoFocus, index, currentPath }: ReferencePickerDialogProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = (value: boolean) => { setLocalOpen(value); if (!value) setQuery(''); onOpenChange?.(value); };
  const id = useId();
  const [query, setQuery] = useState('');
  const headings = kind === 'heading' && !index ? parseHeadings(markdown) : [];
  const figures = extractFigureCaptions(markdown);
  const title = kind === 'heading' ? 'Choose a heading' : 'Choose a figure';
  const targets = kind === 'heading'
    ? index && currentPath ? index.documents.flatMap(document => document.headings.map(heading => ({
      key: `${document.path}:${heading.ordinal}`,
      label: `${document.path} — ${'#'.repeat(heading.level)} ${heading.text} (line ${heading.line})`,
      value: `[${escapeReferenceLabel(heading.text)}](${relativeHeadingHref(currentPath, document.path, heading.slug)})`,
    }))) : headings.map((heading, index) => ({
      key: `${heading.slug}-${index}`,
      label: `${'#'.repeat(heading.level)} ${heading.text}`,
      value: renderHeadingReference(createHeadingReference(heading.slug, escapeReferenceLabel(heading.text))),
    }))
    : figures.map((figure, index) => ({
      key: `${figure.figureNumber}-${index}`,
      label: `Figure ${figure.figureNumber}: ${figure.caption}`,
      value: renderFigureReference(createFigureReference(
        figure.figureNumber,
        escapeReferenceLabel(`Figure ${figure.figureNumber}: ${figure.caption}`),
      )),
    }));

  const chooseTarget = (value: string) => {
    onInsert(value);
    setOpen(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content className="dialog-content" aria-describedby={`${id}-description`} onCloseAutoFocus={onCloseAutoFocus}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description id={`${id}-description`}>
            {kind === 'figure'
              ? 'Pick a figure caption from this document to insert a link to it (for example: Figure 1).'
              : `Select ${index ? 'a workspace heading' : 'an item from this document'} to insert its reference.`}
          </Dialog.Description>
          {kind === 'heading' && index && <>
            <label htmlFor={`${id}-search`}>Search headings or file paths</label>
            <input id={`${id}-search`} value={query} onChange={event => setQuery(event.target.value)} />
            {index.loading && <p role="status">Indexing Markdown headings...</p>}
            {index.error && <p role="alert">{index.error}</p>}
          </>}
          {targets.length ? (
            <ul aria-label={title} className="reference-picker-list">
              {targets.filter(target => target.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(target => (
                <li key={target.key}>
                  <button
                    type="button"
                    className="secondary-button reference-picker-item"
                    disabled={kind === 'heading' && index?.loading}
                    onClick={() => chooseTarget(target.value)}
                  >
                    {target.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : !(kind === 'heading' && (index?.loading || index?.error)) && (
            <p role="status">
              {kind === 'figure'
                ? 'No figures are available in this document yet. Insert a figure first, then you can reference it here.'
                : `No headings are available in ${index ? 'this workspace' : 'this document'}.`}
            </p>
          )}
          {query && targets.length > 0 && !targets.some(target => target.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())) && <p role="status">No matching headings.</p>}
          <div className="dialog-actions">
            <Dialog.Close asChild>
              <button type="button" className="secondary-button" autoFocus>Cancel</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type ImageEntryDialogProps = {
  markdown: string;
  currentPath?: string;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onInsert: (value: string) => void;
};

export function ImageEntryDialog({ markdown, currentPath, trigger, onInsert, open: controlledOpen, onOpenChange, onCloseAutoFocus }: ImageEntryDialogProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'src' | 'alt' | 'caption' | null>(null);
  const [uploading, setUploading] = useState(false);
  const srcRef = useRef<HTMLInputElement>(null);
  const altRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const handleOpenChange = (isOpen: boolean) => {
    setLocalOpen(isOpen);
    onOpenChange?.(isOpen);
    if (!isOpen) {
      setSrc('');
      setAlt('');
      setCaption('');
      setError('');
      setInvalidField(null);
      setUploading(false);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const image = await readImageFile(file);
      const result = useWorkspaceStore.getState().addImageAsset(image);
      if (!result.ok) throw new Error(result.error);
      setSrc(currentPath ? relativeAssetHref(currentPath, result.path) : result.path);
      if (!alt.trim()) setAlt(file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' '));
      setInvalidField(null);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'The image could not be added to the project.');
      setInvalidField('src');
      srcRef.current?.focus();
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSafeImageSource(src)) {
      setError('Enter an image URL using http, https, or a relative path.');
      setInvalidField('src');
      srcRef.current?.focus();
      return;
    }
    if (!alt.trim()) {
      setError('Enter descriptive alt text.');
      setInvalidField('alt');
      altRef.current?.focus();
      return;
    }
    if (!caption.trim()) {
      setError('Enter a descriptive caption.');
      setInvalidField('caption');
      captionRef.current?.focus();
      return;
    }

    onInsert(renderImageEntry(createImageEntry(src.trim(), alt.trim(), markdown, caption.trim())));
    handleOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-backdrop" />
        <Dialog.Content className="dialog-content" onCloseAutoFocus={onCloseAutoFocus}>
          <Dialog.Title>Insert figure</Dialog.Title>
          <Dialog.Description>
            Upload an image into the project, or enter an image URL or project path, plus descriptive alternative text and a figure caption.
          </Dialog.Description>
          <input
            ref={fileRef}
            type="file"
            accept=".png,.jpg,.jpeg,.gif,.webp,.svg,image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
            className="visually-hidden"
            aria-label="Upload image"
            onChange={handleUpload}
          />
          <form onSubmit={handleSubmit} noValidate>
            <div className="dialog-actions" style={{ justifyContent: 'flex-start', marginBottom: 8 }}>
              <button
                type="button"
                className="secondary-button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? 'Adding image…' : 'Upload image…'}
              </button>
            </div>
            <label className="dialog-label" htmlFor={`${id}-src`}>Image source</label>
            <input
              ref={srcRef}
              id={`${id}-src`}
              name="src"
              type="text"
              className="dialog-input"
              value={src}
              onChange={event => { setSrc(event.target.value); setError(''); setInvalidField(null); }}
              autoFocus
              required
              aria-invalid={invalidField === 'src'}
              aria-describedby={invalidField === 'src' ? `${id}-error` : undefined}
            />
            <label className="dialog-label" htmlFor={`${id}-alt`}>Alt text</label>
            <input
              ref={altRef}
              id={`${id}-alt`}
              name="alt"
              type="text"
              className="dialog-input"
              value={alt}
              onChange={event => { setAlt(event.target.value); setError(''); setInvalidField(null); }}
              required
              aria-invalid={invalidField === 'alt'}
              aria-describedby={invalidField === 'alt' ? `${id}-error` : undefined}
            />
            <label className="dialog-label" htmlFor={`${id}-caption`}>Caption</label>
            <input
              ref={captionRef}
              id={`${id}-caption`}
              name="caption"
              type="text"
              className="dialog-input"
              value={caption}
              onChange={event => { setCaption(event.target.value); setError(''); setInvalidField(null); }}
              required
              aria-invalid={invalidField === 'caption'}
              aria-describedby={invalidField === 'caption' ? `${id}-error` : undefined}
            />
            {error && <p id={`${id}-error`} className="file-name-error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button type="button" className="secondary-button">Cancel</button>
              </Dialog.Close>
              <button type="submit" className="primary-button">Insert figure</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
