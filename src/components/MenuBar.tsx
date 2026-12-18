import { useState, useRef } from 'react';
import * as Menubar from '@radix-ui/react-menubar';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useEditorCommands } from '../lib/editor/commands';
import { shortcutLabel } from '../lib/shortcuts';
import type { HelpSection } from './HelpDialog';
import { isMarkdownPath } from '../lib/project/format';

type MenuBarProps = {
  onNewFile?: () => void;
  onSave?: () => void;
  onOpenFolder?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenCompose?: () => void;
  sidebarVisible?: boolean;
  onToggleSidebar?: () => void;
  onImportProject?: () => void;
  onExportProject?: () => void;
  onDeleteFile?: (path: string) => void;
  onOpenHelp?: (section: HelpSection) => void;
  onOpenGit?: () => void;
  readOnly?: boolean;
};

export function MenuBar({
  onNewFile,
  onSave,
  onOpenFolder,
  onOpenCommandPalette,
  onOpenCompose,
  sidebarVisible,
  onToggleSidebar,
  onImportProject,
  onExportProject,
  onDeleteFile,
  onOpenHelp,
  onOpenGit,
  readOnly,
}: MenuBarProps) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingAction = useRef<{ menu: string; run: () => void } | null>(null);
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
  const markdownSelected = isMarkdownPath(selectedPath ?? '');

  const close = () => setActiveMenu(null);

  const allMenus: Record<string, { label: string; items: { label: string; shortcut?: string; action?: () => void; separator?: boolean; checked?: boolean; disabled?: boolean }[] }> = {
    file: {
      label: 'File',
      items: [
        { label: 'New File', shortcut: shortcutLabel('newFile'), disabled: !onNewFile, action: () => { onNewFile?.(); close(); } },
        ...(onOpenFolder ? [{ label: 'Open Workspace Folder...', action: () => { onOpenFolder(); close(); } }] : []),
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Save', shortcut: shortcutLabel('save'), disabled: !onSave, action: () => { onSave?.(); close(); } },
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
        { label: 'Undo', shortcut: shortcutLabel('undo'), disabled: !canUndo, action: () => { close(); commands?.undo(); } },
        { label: 'Redo', shortcut: shortcutLabel('redo'), disabled: !canRedo, action: () => { close(); commands?.redo(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Find', shortcut: shortcutLabel('find'), disabled: !commands, action: () => { close(); commands?.find(); } },
        { label: 'Replace', shortcut: shortcutLabel('replace'), disabled: !commands, action: () => { close(); commands?.replace(); } },
      ],
    },
    view: {
      label: 'View',
      items: [
        { label: 'Edit Mode', shortcut: shortcutLabel('edit'), checked: markdownSelected && editorMode === 'edit', disabled: !markdownSelected, action: () => { setEditorMode('edit'); close(); } },
        { label: 'Preview Mode', shortcut: shortcutLabel('preview'), checked: markdownSelected && editorMode === 'preview', disabled: !markdownSelected, action: () => { setEditorMode('preview'); close(); } },
        { label: 'Split Mode', shortcut: shortcutLabel('split'), checked: markdownSelected && editorMode === 'split', disabled: !markdownSelected, action: () => { setEditorMode('split'); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: sidebarVisible === false ? 'Show Sidebar' : 'Hide Sidebar', shortcut: shortcutLabel('sidebar'), checked: sidebarVisible, disabled: !onToggleSidebar, action: () => { onToggleSidebar?.(); close(); } },
        { label: 'Toggle Line Numbers', action: () => { toggleLineNumbers(); close(); } },
        { label: 'Toggle Word Wrap', action: () => { toggleWordWrap(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Increase Font Size', shortcut: shortcutLabel('increaseFont'), action: () => { setFontSize(Math.min(fontSize + 2, 32)); close(); } },
        { label: 'Decrease Font Size', shortcut: shortcutLabel('decreaseFont'), action: () => { setFontSize(Math.max(fontSize - 2, 10)); close(); } },
      ],
    },
    insert: {
      label: 'Insert',
      items: [
        { label: 'Command Palette...', shortcut: shortcutLabel('palette'), disabled: !onOpenCommandPalette, action: () => { onOpenCommandPalette?.(); close(); } },
        { label: 'separator', separator: true, action: () => {} },
        { label: 'Compose Document', action: () => { onOpenCompose?.(); close(); } },
      ],
    },
    ...(onOpenGit
      ? {
          git: {
            label: 'Git',
            items: [
              { label: 'Status, Fetch & Commit...', action: () => { onOpenGit(); close(); } },
            ],
          },
        }
      : {}),
    help: {
      label: 'Help',
      items: [
        { label: 'Keyboard Shortcuts', shortcut: shortcutLabel('help'), disabled: !onOpenHelp, action: () => onOpenHelp?.('shortcuts') },
        { label: 'About Docin', disabled: !onOpenHelp, action: () => onOpenHelp?.('about') },
      ],
    },
  };

  const menus = readOnly
    ? {
        view: {
          label: 'View',
          items: [
            { label: 'Increase Font Size', shortcut: shortcutLabel('increaseFont'), action: () => { setFontSize(Math.min(fontSize + 2, 32)); close(); } },
            { label: 'Decrease Font Size', shortcut: shortcutLabel('decreaseFont'), action: () => { setFontSize(Math.max(fontSize - 2, 10)); close(); } },
          ],
        },
      }
    : allMenus;

  return (
    <Menubar.Root className="menu-bar" aria-label="Application" value={activeMenu ?? ''} onValueChange={value => setActiveMenu(value || null)}>
      <div className="menu-bar-logo">Docin</div>
      {Object.entries(menus).map(([key, menu]) => (
        <Menubar.Menu key={key} value={key}>
          <Menubar.Trigger
            ref={element => { triggers.current[key] = element; }}
            className={`menu-bar-button ${activeMenu === key ? 'active' : ''}`}
          >
            {menu.label}
          </Menubar.Trigger>
          <Menubar.Portal>
            <Menubar.Content
              className="menu-dropdown"
              align="start"
              sideOffset={2}
              collisionPadding={8}
              onCloseAutoFocus={event => {
                const action = pendingAction.current;
                if (action?.menu === key) {
                  pendingAction.current = null;
                  event.preventDefault();
                  triggers.current[key]?.focus();
                  action.run();
                }
              }}
            >
              {menu.items.map((item, i) =>
                item.separator ? (
                  <Menubar.Separator key={i} className="menu-separator" />
                ) : (
                  item.checked !== undefined ? (
                    <Menubar.CheckboxItem
                      key={i} checked={item.checked} disabled={item.disabled} className="menu-dropdown-item"
                      onSelect={() => { if (item.action) pendingAction.current = { menu: key, run: item.action }; }}
                    >
                      <span className="menu-check"><Menubar.ItemIndicator>✓</Menubar.ItemIndicator></span>
                      <span>{item.label}</span>
                      {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
                    </Menubar.CheckboxItem>
                  ) : (
                    <Menubar.Item
                      key={i} disabled={item.disabled} className="menu-dropdown-item"
                      onSelect={() => { if (item.action) pendingAction.current = { menu: key, run: item.action }; }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
                    </Menubar.Item>
                  )
                )
              )}
            </Menubar.Content>
          </Menubar.Portal>
        </Menubar.Menu>
      ))}
    </Menubar.Root>
  );
}
