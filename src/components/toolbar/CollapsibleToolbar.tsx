import { useState, useRef } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Table,
  Code,
  AlertTriangle,
  CheckSquare,
  Link as LinkIcon,
  Image as ImageIcon,
  Heading,
  FileText,
  Plus,
} from 'lucide-react';
import { insertCallout, insertSnippet } from '../../features/markdown/snippets';
import { CALLOUT_TYPES } from '../../lib/markdown/callouts';
import type { WorkspaceIndex } from '../../lib/markdown/documentIndex';
import {
  ImageEntryDialog,
  ReferencePickerDialog,
} from './ToolbarDialogs';

type ToolbarAction = {
  label: string;
  icon: React.ReactNode;
  insert?: () => string;
  reference?: 'heading' | 'figure';
  image?: boolean;
  callout?: boolean;
};

type ToolbarSection = {
  id: string;
  title: string;
  actions: ToolbarAction[];
};

type CollapsibleToolbarProps = {
  onInsert: (value: string) => void;
  markdown?: string;
  index?: WorkspaceIndex;
  currentPath?: string;
};

export function CollapsibleToolbar({ onInsert, markdown = '', index, currentPath }: CollapsibleToolbarProps) {
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'heading' | 'figure' | 'image' | null>(null);
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const inserted = useRef(false);
  const pendingAction = useRef<(() => void) | null>(null);

  const sections: ToolbarSection[] = [
    {
      id: 'insert',
      title: 'Insert',
      actions: [
        {
          label: 'Table',
          icon: <Table size={16} />,
          insert: () => insertSnippet('table'),
        },
        {
          label: 'Code Block',
          icon: <Code size={16} />,
          insert: () => insertSnippet('code'),
        },
        {
          label: 'Callout',
          icon: <AlertTriangle size={16} />,
          callout: true,
        },
        {
          label: 'Checklist',
          icon: <CheckSquare size={16} />,
          insert: () => insertSnippet('checklist'),
        },
        {
          label: 'Link',
          icon: <LinkIcon size={16} />,
          insert: () => insertSnippet('link'),
        },
        {
          label: 'Diagram',
          icon: <Plus size={16} />,
          insert: () => insertSnippet('diagram'),
        },
      ],
    },
    {
      id: 'references',
      title: 'References',
      actions: [
        {
          label: 'Heading Reference',
          icon: <Heading size={16} />,
          reference: 'heading',
        },
        {
          label: 'Figure Reference',
          icon: <FileText size={16} />,
          reference: 'figure',
        },
      ],
    },
    {
      id: 'images',
      title: 'Images',
      actions: [
        {
          label: 'Insert Figure',
          icon: <ImageIcon size={16} />,
          image: true,
        },
      ],
    },
  ];

  const restoreDialogFocus = (event: Event) => {
    event.preventDefault();
    if (inserted.current) document.querySelector<HTMLElement>('.cm-content')?.focus();
    else dialogTrigger.current?.focus();
    inserted.current = false;
  };
  const insertFromDialog = (value: string) => { inserted.current = true; onInsert(value); };

  return (
    <div className="collapsible-toolbar">
      {sections.map(section => (
        <DropdownMenu.Root key={section.id} open={openSection === section.id} onOpenChange={open => setOpenSection(open ? section.id : null)}>
          <DropdownMenu.Trigger
            ref={element => { triggers.current[section.id] = element; }}
            className="section-header"
          >
            <span>{section.title}</span>
            <span className="chevron">{openSection === section.id ? '▼' : '▶'}</span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="section-actions" align="start" sideOffset={4} collisionPadding={8}
              onCloseAutoFocus={event => {
                const action = pendingAction.current;
                pendingAction.current = null;
                if (action) {
                  event.preventDefault();
                  triggers.current[section.id]?.focus();
                  action();
                }
              }}
            >
              {section.actions.map(action => action.callout ? (
                <DropdownMenu.Sub key={action.label}>
                  <DropdownMenu.SubTrigger className="action-button">
                    <span className="action-icon">{action.icon}</span>
                    {action.label}<span aria-hidden="true"> ▸</span>
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent className="section-actions" sideOffset={4} collisionPadding={8}>
                      {CALLOUT_TYPES.map(type => (
                        <DropdownMenu.Item
                          key={type} className="action-button"
                          onSelect={() => { pendingAction.current = () => onInsert(insertCallout(type)); }}
                        >
                          {type.charAt(0) + type.slice(1).toLowerCase()}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              ) : (
                <DropdownMenu.Item
                  key={action.label} className="action-button"
                  onSelect={() => {
                    pendingAction.current = () => {
                      if (action.reference || action.image) {
                        dialogTrigger.current = triggers.current[section.id];
                        setDialog(action.reference ?? 'image');
                      } else if (action.insert) onInsert(action.insert());
                    };
                  }}
                >
                  <span className="action-icon">{action.icon}</span>
                  {action.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ))}
      {(['heading', 'figure'] as const).map(kind => (
        <ReferencePickerDialog
          key={kind} kind={kind} markdown={markdown} onInsert={insertFromDialog}
          index={index} currentPath={currentPath}
          open={dialog === kind} onOpenChange={open => setDialog(open ? kind : null)}
          onCloseAutoFocus={restoreDialogFocus}
        />
      ))}
      <ImageEntryDialog
        markdown={markdown} currentPath={currentPath} onInsert={insertFromDialog}
        open={dialog === 'image'} onOpenChange={open => setDialog(open ? 'image' : null)}
        onCloseAutoFocus={restoreDialogFocus}
      />
    </div>
  );
}
