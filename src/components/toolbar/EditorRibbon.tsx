import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlertTriangle,
  Bold,
  Code,
  FileText,
  Heading,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Pilcrow,
  Quote,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
} from 'lucide-react';
import { insertCallout, insertSnippet } from '../../features/markdown/snippets';
import { CALLOUT_TYPES } from '../../lib/markdown/callouts';
import type { WorkspaceIndex } from '../../lib/markdown/documentIndex';
import type { BlockStyle, TextStyle } from '../../lib/editor/markdownFormatting';
import { ImageEntryDialog, ReferencePickerDialog } from './ToolbarDialogs';

type RibbonTab = 'home' | 'insert' | 'references';

type EditorRibbonProps = {
  markdown?: string;
  index?: WorkspaceIndex;
  currentPath?: string;
  modeToggle?: ReactNode;
  onInsert: (value: string) => void;
  onTextStyle: (style: TextStyle) => void;
  onBlockStyle: (style: BlockStyle) => void;
};

type RibbonButtonProps = {
  label: string;
  icon: ReactNode;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  iconOnly?: boolean;
};

function focusEditableSurface() {
  const preview = document.querySelector<HTMLElement>('.md-preview[contenteditable="true"]');
  (preview ?? document.querySelector<HTMLElement>('.cm-content'))?.focus({ preventScroll: true });
}

function RibbonButton({ label, icon, onClick, iconOnly = false }: RibbonButtonProps) {
  return (
    <button
      type="button"
      className={`ribbon-button${iconOnly ? ' ribbon-button-icon' : ''}`}
      title={label}
      aria-label={label}
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
    >
      {icon}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ribbon-group" role="group" aria-label={label}>
      <div className="ribbon-group-actions">{children}</div>
      <span className="ribbon-group-label">{label}</span>
    </div>
  );
}

export function EditorRibbon({
  markdown = '',
  index,
  currentPath,
  modeToggle,
  onInsert,
  onTextStyle,
  onBlockStyle,
}: EditorRibbonProps) {
  const [tab, setTab] = useState<RibbonTab>('home');
  const [blockStyle, setBlockStyle] = useState<BlockStyle>('paragraph');
  const [dialog, setDialog] = useState<'heading' | 'figure' | 'image' | null>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const inserted = useRef(false);
  const menuInserted = useRef(false);

  const restoreDialogFocus = (event: Event) => {
    event.preventDefault();
    if (inserted.current) focusEditableSurface();
    else dialogTrigger.current?.focus();
    inserted.current = false;
  };
  const insertFromDialog = (value: string) => {
    inserted.current = true;
    onInsert(value);
  };
  const openDialog = (kind: 'heading' | 'figure' | 'image', trigger: HTMLElement) => {
    dialogTrigger.current = trigger;
    setDialog(kind);
  };

  const tabs: { id: RibbonTab; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'insert', label: 'Insert' },
    { id: 'references', label: 'References' },
  ];

  return (
    <div className="editor-ribbon">
      <div className="ribbon-header">
        <div className="ribbon-tabs" role="tablist" aria-label="Editor ribbon">
          {tabs.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`ribbon-tab-${item.id}`}
              className="ribbon-tab"
              aria-selected={tab === item.id}
              aria-controls={`ribbon-panel-${item.id}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {modeToggle}
      </div>

      {tab === 'home' && (
        <div className="ribbon-panel" role="tabpanel" id="ribbon-panel-home" aria-labelledby="ribbon-tab-home">
          <RibbonGroup label="Style">
            <label className="visually-hidden" htmlFor="ribbon-block-style">Paragraph style</label>
            <select
              id="ribbon-block-style"
              className="ribbon-select"
              aria-label="Paragraph style"
              value={blockStyle}
              onChange={event => {
                const value = event.target.value as BlockStyle;
                setBlockStyle(value);
                onBlockStyle(value);
              }}
            >
              <option value="paragraph">Normal text</option>
              <option value="heading1">Heading 1</option>
              <option value="heading2">Heading 2</option>
              <option value="heading3">Heading 3</option>
              <option value="quote">Quote</option>
              <option value="codeBlock">Code block</option>
            </select>
          </RibbonGroup>

          <RibbonGroup label="Text">
            <RibbonButton iconOnly label="Bold" icon={<Bold size={14} />} onClick={() => onTextStyle('bold')} />
            <RibbonButton iconOnly label="Italic" icon={<Italic size={14} />} onClick={() => onTextStyle('italic')} />
            <RibbonButton iconOnly label="Strikethrough" icon={<Strikethrough size={14} />} onClick={() => onTextStyle('strikethrough')} />
            <RibbonButton iconOnly label="Highlight" icon={<Highlighter size={14} />} onClick={() => onTextStyle('highlight')} />
            <RibbonButton iconOnly label="Subscript" icon={<Subscript size={14} />} onClick={() => onTextStyle('subscript')} />
            <RibbonButton iconOnly label="Superscript" icon={<Superscript size={14} />} onClick={() => onTextStyle('superscript')} />
            <RibbonButton iconOnly label="Inline code" icon={<Code size={14} />} onClick={() => onTextStyle('inlineCode')} />
          </RibbonGroup>

          <RibbonGroup label="Paragraph">
            <RibbonButton iconOnly label="Bulleted list" icon={<List size={14} />} onClick={() => onBlockStyle('bulletList')} />
            <RibbonButton iconOnly label="Numbered list" icon={<ListOrdered size={14} />} onClick={() => onBlockStyle('numberedList')} />
            <RibbonButton iconOnly label="Checklist" icon={<ListChecks size={14} />} onClick={() => onBlockStyle('checklist')} />
            <RibbonButton iconOnly label="Quote" icon={<Quote size={14} />} onClick={() => onBlockStyle('quote')} />
            <RibbonButton iconOnly label="Normal text" icon={<Pilcrow size={14} />} onClick={() => onBlockStyle('paragraph')} />
          </RibbonGroup>
        </div>
      )}

      {tab === 'insert' && (
        <div className="ribbon-panel" role="tabpanel" id="ribbon-panel-insert" aria-labelledby="ribbon-tab-insert">
          <RibbonGroup label="Blocks">
            <RibbonButton label="Table" icon={<Table size={14} />} onClick={() => onInsert(insertSnippet('table'))} />
            <RibbonButton label="Code Block" icon={<Code size={14} />} onClick={() => onInsert(insertSnippet('code'))} />
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button type="button" className="ribbon-button" title="Callout" aria-label="Callout">
                  <AlertTriangle size={14} />
                  <span>Callout</span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="section-actions"
                  align="start"
                  sideOffset={4}
                  collisionPadding={8}
                  onCloseAutoFocus={event => {
                    if (!menuInserted.current) return;
                    event.preventDefault();
                    menuInserted.current = false;
                    focusEditableSurface();
                  }}
                >
                  {CALLOUT_TYPES.map(type => (
                    <DropdownMenu.Item
                      key={type}
                      className="action-button"
                      onSelect={() => { menuInserted.current = true; onInsert(insertCallout(type)); }}
                    >
                      {type.charAt(0) + type.slice(1).toLowerCase()}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <RibbonButton label="Checklist" icon={<ListChecks size={14} />} onClick={() => onInsert(insertSnippet('checklist'))} />
            <RibbonButton label="Link" icon={<LinkIcon size={14} />} onClick={() => onInsert(insertSnippet('link'))} />
            <RibbonButton label="Diagram" icon={<Code size={14} />} onClick={() => onInsert(insertSnippet('diagram'))} />
            <RibbonButton label="Divider" icon={<span aria-hidden="true">—</span>} onClick={() => onInsert(insertSnippet('divider'))} />
          </RibbonGroup>
          <RibbonGroup label="Images">
            <RibbonButton
              label="Insert Figure"
              icon={<ImageIcon size={14} />}
              onClick={event => openDialog('image', event.currentTarget)}
            />
          </RibbonGroup>
        </div>
      )}

      {tab === 'references' && (
        <div className="ribbon-panel" role="tabpanel" id="ribbon-panel-references" aria-labelledby="ribbon-tab-references">
          <RibbonGroup label="References">
            <RibbonButton
              label="Heading Reference"
              icon={<Heading size={14} />}
              onClick={event => openDialog('heading', event.currentTarget)}
            />
            <RibbonButton
              label="Figure Reference"
              icon={<FileText size={14} />}
              onClick={event => openDialog('figure', event.currentTarget)}
            />
          </RibbonGroup>
        </div>
      )}

      {(['heading', 'figure'] as const).map(kind => (
        <ReferencePickerDialog
          key={kind}
          kind={kind}
          markdown={markdown}
          onInsert={insertFromDialog}
          index={index}
          currentPath={currentPath}
          open={dialog === kind}
          onOpenChange={open => setDialog(open ? kind : null)}
          onCloseAutoFocus={restoreDialogFocus}
        />
      ))}
      <ImageEntryDialog
        markdown={markdown}
        currentPath={currentPath}
        onInsert={insertFromDialog}
        open={dialog === 'image'}
        onOpenChange={open => setDialog(open ? 'image' : null)}
        onCloseAutoFocus={restoreDialogFocus}
      />
    </div>
  );
}
