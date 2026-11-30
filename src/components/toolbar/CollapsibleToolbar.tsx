import { useState } from 'react';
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
import { insertSnippet } from '../../features/markdown/snippets';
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
};

type ToolbarSection = {
  id: string;
  title: string;
  actions: ToolbarAction[];
};

type CollapsibleToolbarProps = {
  onInsert: (value: string) => void;
  markdown?: string;
};

export function CollapsibleToolbar({ onInsert, markdown = '' }: CollapsibleToolbarProps) {
  const [openSection, setOpenSection] = useState<string | null>(null);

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
          insert: () => insertSnippet('callout'),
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

  const toggleSection = (sectionId: string) => {
    setOpenSection(openSection === sectionId ? null : sectionId);
  };

  const handleActionClick = (insert: () => string) => {
    onInsert(insert());
    setOpenSection(null);
  };

  return (
    <div className="collapsible-toolbar">
      {sections.map(section => (
        <div key={section.id} className="toolbar-section">
          <button
            className="section-header"
            onClick={() => toggleSection(section.id)}
            aria-expanded={openSection === section.id}
          >
            <span>{section.title}</span>
            <span className="chevron">{openSection === section.id ? '▼' : '▶'}</span>
          </button>
          {openSection === section.id && (
            <div className="section-actions">
              {section.actions.map((action, index) => (
                action.reference ? (
                  <ReferencePickerDialog
                    key={index}
                    kind={action.reference}
                    markdown={markdown}
                    onInsert={onInsert}
                    trigger={(
                      <button type="button" className="action-button">
                        <span className="action-icon">{action.icon}</span>
                        {action.label}
                      </button>
                    )}
                  />
                ) : action.image ? (
                  <ImageEntryDialog
                    key={index}
                    markdown={markdown}
                    onInsert={onInsert}
                    trigger={(
                      <button type="button" className="action-button">
                        <span className="action-icon">{action.icon}</span>
                        {action.label}
                      </button>
                    )}
                  />
                ) : (
                  <button
                    key={index}
                    type="button"
                    className="action-button"
                    onClick={() => action.insert && handleActionClick(action.insert)}
                  >
                    <span className="action-icon">{action.icon}</span>
                    {action.label}
                  </button>
                )
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
