import { useId, useRef, useState, type ReactElement, type FormEvent } from 'react';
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
            Select {kind === 'heading' && index ? 'a workspace heading' : 'an item from this document'} to insert its reference.
          </Dialog.Description>
          {kind === 'heading' && index && <>
            <label htmlFor={`${id}-search`}>Search headings or file paths</label>
            <input id={`${id}-search`} value={query} onChange={event => setQuery(event.target.value)} />
            {index.loading && <p role="status">Indexing Markdown headings...</p>}
            {index.error && <p role="alert">{index.error}</p>}
          </>}
          {targets.length ? (
            <ul aria-label={title}>
              {targets.filter(target => target.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(target => (
                <li key={target.key}>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={kind === 'heading' && index?.loading}
                    onClick={() => chooseTarget(target.value)}
                  >
                    {target.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : !(kind === 'heading' && (index?.loading || index?.error)) && (
            <p role="status">No {kind === 'heading' ? 'headings' : 'figures'} are available in {kind === 'heading' && index ? 'this workspace' : 'this document'}.</p>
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
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onInsert: (value: string) => void;
};

export function ImageEntryDialog({ markdown, trigger, onInsert, open: controlledOpen, onOpenChange, onCloseAutoFocus }: ImageEntryDialogProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'src' | 'alt' | 'caption' | null>(null);
  const srcRef = useRef<HTMLInputElement>(null);
  const altRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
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
            Add an image source, descriptive alternative text, and a figure caption.
          </Dialog.Description>
          <form onSubmit={handleSubmit} noValidate>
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
