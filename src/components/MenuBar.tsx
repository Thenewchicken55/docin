import { useState, useRef, useEffect } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useEditorCommands } from '../lib/editor/commands';

type MenuBarProps = {
  onNewFile?: () => void;
  onSave?: () => void;
  onOpenFolder?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenCompose?: () => void;
  onToggleSidebar?: () => void;
  onImportProject?: () => void;
  onExportProject?: () => void;
  onDeleteFile?: (path: string) => void;
  readOnly?: boolean;
};

export function MenuBar({
  onNewFile,
  onSave,
  onOpenFolder,
  onOpenCommandPalette,
  onOpenCompose,
  onToggleSidebar,
  onImportProject,
  onExportProject,
  onDeleteFile,
  readOnly,
}: MenuBarProps) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const setFontSize = useWorkspaceStore((s) => s.setFontSize);
  const fontSize = useWorkspaceStore((s) => s.fontSize);
  const toggleLineNumbers = useWorkspaceStore((s) => s.toggleLineNumbers);
  const toggleWordWrap = useWorkspaceStore((s) => s.toggleWordWrap);
  const toggleAutoSave = useWorkspaceStore((s) => s.toggleAutoSave);
  const autoSave = useWorkspaceStore((s) => s.autoSave);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const { commands, canUndo, canRedo } = useEditorCommands();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveMenu(null);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', keyHandler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', keyHandler);
    };
  }, []);

  const close = () => setActiveMenu(null);

  const allMenus: Record<string, { label: string; items: { label: string; shortcut?: string; action?: () => void; separator?: boolean; checked?: boolean; disabled?: boolean }[] }> = {
    file: {
      label: 'File',
      items: [
        { label: 'New File', shortcut: '\u2318N', action: () => { onNewFile?.(); close(); } },
        ...(onOpenFolder ? [{ label: 'Open Workspace Folder...', action: () => { onOpenFolder(); close(); } }] : []),
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Save', shortcut: '\u2318S', action: () => { onSave?.(); close(); } },
        { label: 'Auto-Save', checked: autoSave, action: () => { toggleAutoSave(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Import Project...', action: () => { onImportProject?.(); close(); } },
        { label: 'Export Project...', action: () => { onExportProject?.(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Delete File', disabled: !selectedPath || !onDeleteFile, action: () => { close(); if (selectedPath) onDeleteFile?.(selectedPath); } },
      ],
    },
    edit: {
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: '⌘Z', disabled: !canUndo, action: () => { close(); commands?.undo(); } },
        { label: 'Redo', shortcut: '⌘⇧Z', disabled: !canRedo, action: () => { close(); commands?.redo(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Find', shortcut: '⌘F', disabled: !commands, action: () => { close(); commands?.find(); } },
        { label: 'Replace', shortcut: '⌘H', disabled: !commands, action: () => { close(); commands?.replace(); } },
      ],
    },
    view: {
      label: 'View',
      items: [
        { label: 'Edit Mode', shortcut: '\u23181', checked: editorMode === 'edit', action: () => { setEditorMode('edit'); close(); } },
        { label: 'Preview Mode', shortcut: '\u23182', checked: editorMode === 'preview', action: () => { setEditorMode('preview'); close(); } },
        { label: 'Split Mode', shortcut: '\u23183', checked: editorMode === 'split', action: () => { setEditorMode('split'); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Toggle Sidebar', shortcut: '\u2318B', action: () => { onToggleSidebar?.(); close(); } },
        { label: 'Toggle Line Numbers', action: () => { toggleLineNumbers(); close(); } },
        { label: 'Toggle Word Wrap', action: () => { toggleWordWrap(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Increase Font Size', shortcut: '\u2318+', action: () => { setFontSize(Math.min(fontSize + 2, 32)); close(); } },
        { label: 'Decrease Font Size', shortcut: '\u2318-', action: () => { setFontSize(Math.max(fontSize - 2, 10)); close(); } },
      ],
    },
    insert: {
      label: 'Insert',
      items: [
        { label: 'Command Palette...', shortcut: '\u2318\u21e7P', action: () => { onOpenCommandPalette?.(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Compose Document', action: () => { onOpenCompose?.(); close(); } },
      ],
    },
    help: {
      label: 'Help',
      items: [
        { label: 'Keyboard Shortcuts', shortcut: '⌘?', disabled: true },
        { label: 'About Docin', disabled: true },
      ],
    },
  };

  const menus = readOnly
    ? {
        view: {
          label: 'View',
          items: [
            { label: 'Increase Font Size', shortcut: '⌘+', action: () => { setFontSize(Math.min(fontSize + 2, 32)); close(); } },
            { label: 'Decrease Font Size', shortcut: '⌘-', action: () => { setFontSize(Math.max(fontSize - 2, 10)); close(); } },
          ],
        },
      }
    : allMenus;

  return (
    <>
    <div className="menu-bar" ref={menuBarRef} role="menubar">
      <div className="menu-bar-logo">Docin</div>
      {Object.entries(menus).map(([key, menu]) => (
        <div key={key} className="menu-bar-item">
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={activeMenu === key}
            className={`menu-bar-button ${activeMenu === key ? 'active' : ''}`}
            onClick={() => setActiveMenu(activeMenu === key ? null : key)}
            onMouseEnter={() => activeMenu && setActiveMenu(key)}
          >
            {menu.label}
          </button>
          {activeMenu === key && (
            <div className="menu-dropdown" role="menu">
              {menu.items.map((item, i) =>
                item.separator ? (
                  <div key={i} className="menu-separator" role="separator" />
                ) : (
                  <button
                    key={i}
                    role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={item.checked}
                    disabled={item.disabled}
                    className="menu-dropdown-item"
                    onClick={item.action}
                  >
                    {item.checked !== undefined && (
                      <span className="menu-check">{item.checked ? '\u2713' : ''}</span>
                    )}
                    <span>{item.label}</span>
                    {item.shortcut && (
                      <span className="menu-shortcut">{item.shortcut}</span>
                    )}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      ))}
    </div>
    </>
  );
}
