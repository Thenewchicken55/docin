import { useState, useCallback, useRef, useId } from 'react';
import { Command } from 'cmdk';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useEditorCommands } from '../lib/editor/commands';
import { matchesShortcut, shortcutLabel } from '../lib/shortcuts';
import type { HelpSection } from './HelpDialog';
import { isMarkdownPath } from '../lib/project/format';

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggleSidebar?: () => void;
  onImportProject?: () => void;
  onExportProject?: () => void;
  onDeleteFile?: (path: string) => void;
  onNewFile?: () => void;
  onSave?: () => void;
  onOpenCompose?: () => void;
  onOpenHelp?: (section: HelpSection) => void;
};

type SubView = null | { type: 'new-file' };

export function CommandPalette({
  open,
  onOpenChange,
  onToggleSidebar,
  onImportProject,
  onExportProject,
  onDeleteFile,
  onNewFile,
  onSave,
  onOpenCompose,
  onOpenHelp,
}: CommandPaletteProps) {
  const [subView, setSubView] = useState<SubView>(null);
  const [newFileName, setNewFileName] = useState('');
  const newFileNameRef = useRef('');
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState('');
  const fileErrorId = useId();
  const files = useWorkspaceStore((s) => s.files);
  const addFile = useWorkspaceStore((s) => s.addFile);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const markdownSelected = useWorkspaceStore((s) => isMarkdownPath(s.selectedPath ?? ''));
  const toggleLineNumbers = useWorkspaceStore((s) => s.toggleLineNumbers);
  const toggleWordWrap = useWorkspaceStore((s) => s.toggleWordWrap);
  const toggleAutoSave = useWorkspaceStore((s) => s.toggleAutoSave);
  const setFontSize = useWorkspaceStore((s) => s.setFontSize);
  const fontSize = useWorkspaceStore((s) => s.fontSize);
  const { commands, canUndo, canRedo } = useEditorCommands();

  const closePalette = useCallback(() => {
    setSubView(null);
    setNewFileName('');
    newFileNameRef.current = '';
    setFileError('');
    onOpenChange(false);
  }, [onOpenChange]);

  const runCommand = (fn: () => void) => {
    fn();
    closePalette();
  };

  const handleCreateFile = () => {
    const result = addFile(newFileNameRef.current);
    if (!result.ok) {
      setFileError(result.error);
      newFileInputRef.current?.focus();
      return;
    }
    closePalette();
  };

  // Sub-view: New File input
  if (subView?.type === 'new-file') {
    return (
      <Command.Dialog
        open={true}
        onOpenChange={(v) => { if (!v) closePalette(); }}
        label="Create New File"
      >
        <Command.Input
          ref={newFileInputRef}
          aria-label="File name (.md, .markdown or .txt)"
          aria-invalid={Boolean(fileError)}
          aria-describedby={fileError ? fileErrorId : undefined}
          placeholder="Enter file name (e.g. notes.md)..."
          value={newFileName}
          onValueChange={(v) => { setNewFileName(v); newFileNameRef.current = v; setFileError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleCreateFile(); }}
        />
        <p id={fileErrorId} className="file-name-error" role="alert">{fileError}</p>
        <Command.List>
          <Command.Empty>
            Press Enter to create &quot;{newFileName || '...'}&quot;
          </Command.Empty>
        </Command.List>
      </Command.Dialog>
    );
  }

  // Main command palette
  return (
    <Command.Dialog
      open={open}
      onOpenChange={(next) => { if (next) onOpenChange(true); else closePalette(); }}
      label="Command Palette"
    >
      <Command.Input
        placeholder="Type a command or search files..."
        onKeyDown={event => {
          if (!event.nativeEvent.isComposing && matchesShortcut(event.nativeEvent, 'palette')) {
            event.preventDefault();
            closePalette();
          }
        }}
      />
      <Command.List>
        <Command.Empty>No results found.</Command.Empty>

        <Command.Group heading="Files">
          {files.map((file) => (
            <Command.Item
              key={file.path}
              value={`file:${file.name}`}
              onSelect={() => runCommand(() => setSelectedPath(file.path))}
            >
              <span className="cmd-icon">📄</span>
              {file.name}
              <span className="cmd-path">{file.path}</span>
            </Command.Item>
          ))}
          <Command.Item
            value="new-file"
            onSelect={() => onNewFile ? runCommand(onNewFile) : setSubView({ type: 'new-file' })}
          >
            <span className="cmd-icon">+</span>
            New File...
            <span className="cmd-path">{shortcutLabel('newFile')}</span>
          </Command.Item>
        </Command.Group>

        <Command.Group heading="View">
          <Command.Item
            value="edit-mode"
            disabled={!markdownSelected}
            onSelect={() => runCommand(() => setEditorMode('edit'))}
          >
            <span className="cmd-icon">✏️</span>
            Switch to Edit Mode
            {editorMode === 'edit' && <span className="cmd-badge">active</span>}
          </Command.Item>
          <Command.Item
            value="preview-mode"
            disabled={!markdownSelected}
            onSelect={() => runCommand(() => setEditorMode('preview'))}
          >
            <span className="cmd-icon">👁️</span>
            Switch to Preview Mode
            {editorMode === 'preview' && <span className="cmd-badge">active</span>}
          </Command.Item>
          <Command.Item
            value="split-mode"
            disabled={!markdownSelected}
            onSelect={() => runCommand(() => setEditorMode('split'))}
          >
            <span className="cmd-icon">⬜</span>
            Switch to Split Mode
            {editorMode === 'split' && <span className="cmd-badge">active</span>}
          </Command.Item>
          <Command.Item
            value="toggle-sidebar"
            onSelect={() => runCommand(() => onToggleSidebar?.())}
          >
            <span className="cmd-icon">📋</span>
            Toggle Sidebar
          </Command.Item>
        </Command.Group>

        <Command.Group heading="Editor">
          {([
            ['undo', 'Undo', canUndo], ['redo', 'Redo', canRedo],
            ['find', 'Find', Boolean(commands)], ['replace', 'Replace', Boolean(commands)],
          ] as const).map(([command, label, enabled]) => (
            <Command.Item
              key={command} value={command} disabled={!enabled}
              onSelect={() => runCommand(() => { requestAnimationFrame(() => { commands?.[command](); }); })}
            >
              {label}<span className="cmd-path">{shortcutLabel(command)}</span>
            </Command.Item>
          ))}
          <Command.Item
            value="increase-font"
            onSelect={() => runCommand(() => setFontSize(Math.min(fontSize + 2, 32)))}
          >
            <span className="cmd-icon">🔍</span>
            Increase Font Size
          </Command.Item>
          <Command.Item
            value="decrease-font"
            onSelect={() => runCommand(() => setFontSize(Math.max(fontSize - 2, 10)))}
          >
            <span className="cmd-icon">🔎</span>
            Decrease Font Size
          </Command.Item>
          <Command.Item
            value="toggle-line-numbers"
            onSelect={() => runCommand(() => toggleLineNumbers())}
          >
            <span className="cmd-icon">#</span>
            Toggle Line Numbers
          </Command.Item>
          <Command.Item
            value="toggle-word-wrap"
            onSelect={() => runCommand(() => toggleWordWrap())}
          >
            <span className="cmd-icon">↩️</span>
            Toggle Word Wrap
          </Command.Item>
          <Command.Item
            value="toggle-autosave"
            onSelect={() => runCommand(() => toggleAutoSave())}
          >
            <span className="cmd-icon">💾</span>
            Toggle Auto-Save
          </Command.Item>
        </Command.Group>

        <Command.Group heading="Project">
          <Command.Item value="save-project" disabled={!onSave} onSelect={() => runCommand(() => onSave?.())}>
            Save Project<span className="cmd-path">{shortcutLabel('save')}</span>
          </Command.Item>
          <Command.Item value="compose-document" disabled={!onOpenCompose} onSelect={() => runCommand(() => onOpenCompose?.())}>
            Compose Document
          </Command.Item>
          <Command.Item
            value="import-project"
            onSelect={() => runCommand(() => onImportProject?.())}
          >
            <span className="cmd-icon">📥</span>
            Import Project...
          </Command.Item>
          <Command.Item
            value="export-project"
            onSelect={() => runCommand(() => onExportProject?.())}
          >
            <span className="cmd-icon">📤</span>
            Export Project...
          </Command.Item>
        </Command.Group>

        <Command.Group heading="Help">
          <Command.Item value="keyboard-shortcuts" disabled={!onOpenHelp} onSelect={() => runCommand(() => onOpenHelp?.('shortcuts'))}>
            Keyboard Shortcuts<span className="cmd-path">{shortcutLabel('help')}</span>
          </Command.Item>
          <Command.Item value="about-docin" disabled={!onOpenHelp} onSelect={() => runCommand(() => onOpenHelp?.('about'))}>
            About Docin
          </Command.Item>
        </Command.Group>

        <Command.Group heading="File Operations">
          <Command.Item
            value="delete-file"
            disabled={!onDeleteFile || !files.length}
            onSelect={() => {
              const path = useWorkspaceStore.getState().selectedPath;
              closePalette();
              if (path) onDeleteFile?.(path);
            }}
          >
            <span className="cmd-icon">🗑️</span>
            Delete Current File
          </Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
