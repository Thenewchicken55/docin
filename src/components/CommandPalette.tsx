import { useState, useEffect, useCallback, useRef } from 'react';
import { Command } from 'cmdk';
import { useWorkspaceStore } from '../store/workspaceStore';

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggleSidebar?: () => void;
  onImportProject?: () => void;
  onExportProject?: () => void;
};

type SubView = null | { type: 'new-file' } | { type: 'delete-confirm'; path: string; name: string };

export function CommandPalette({
  open,
  onOpenChange,
  onToggleSidebar,
  onImportProject,
  onExportProject,
}: CommandPaletteProps) {
  const [subView, setSubView] = useState<SubView>(null);
  const [newFileName, setNewFileName] = useState('');
  const newFileNameRef = useRef('');
  const files = useWorkspaceStore((s) => s.files);
  const addFile = useWorkspaceStore((s) => s.addFile);
  const deleteFile = useWorkspaceStore((s) => s.deleteFile);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const editorMode = useWorkspaceStore((s) => s.editorMode);
  const toggleLineNumbers = useWorkspaceStore((s) => s.toggleLineNumbers);
  const toggleWordWrap = useWorkspaceStore((s) => s.toggleWordWrap);
  const toggleAutoSave = useWorkspaceStore((s) => s.toggleAutoSave);
  const setFontSize = useWorkspaceStore((s) => s.setFontSize);
  const fontSize = useWorkspaceStore((s) => s.fontSize);

  const closePalette = useCallback(() => {
    setSubView(null);
    setNewFileName('');
    newFileNameRef.current = '';
    onOpenChange(false);
  }, [onOpenChange]);

  const toggle = useCallback(() => {
    if (open) closePalette();
    else onOpenChange(true);
  }, [open, closePalette, onOpenChange]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Shift makes `key` uppercase in real browsers, so compare case-insensitively.
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggle]);

  const runCommand = (fn: () => void) => {
    fn();
    closePalette();
  };

  const handleCreateFile = () => {
    const name = newFileNameRef.current.trim();
    if (name) {
      addFile(name);
      closePalette();
    }
  };

  const handleDeleteConfirm = () => {
    if (subView?.type === 'delete-confirm') {
      deleteFile(subView.path);
      closePalette();
    }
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
          placeholder="Enter file name (e.g. notes.md)..."
          value={newFileName}
          onValueChange={(v) => { setNewFileName(v); newFileNameRef.current = v; }}
          onKeyDown={(e) => { if (e.key === 'Enter') handleCreateFile(); }}
        />
        <Command.List>
          <Command.Empty>
            Press Enter to create &quot;{newFileName || '...'}&quot;
          </Command.Empty>
        </Command.List>
      </Command.Dialog>
    );
  }

  // Sub-view: Delete confirmation
  if (subView?.type === 'delete-confirm') {
    return (
      <Command.Dialog
        open={true}
        onOpenChange={(v) => { if (!v) closePalette(); }}
        label="Delete File"
      >
        <Command.Input value={`Delete "${subView.name}"?`} onValueChange={() => {}} readOnly />
        <Command.List>
          <Command.Item
            value="confirm-delete"
            onSelect={handleDeleteConfirm}
          >
            <span className="cmd-icon">🗑️</span>
            Confirm — delete &quot;{subView.name}&quot;
          </Command.Item>
          <Command.Item
            value="cancel-delete"
            onSelect={closePalette}
          >
            <span className="cmd-icon">↩️</span>
            Cancel
          </Command.Item>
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
      <Command.Input placeholder="Type a command or search files..." />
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
            onSelect={() => setSubView({ type: 'new-file' })}
          >
            <span className="cmd-icon">+</span>
            New File...
          </Command.Item>
        </Command.Group>

        <Command.Group heading="View">
          <Command.Item
            value="edit-mode"
            onSelect={() => runCommand(() => setEditorMode('edit'))}
          >
            <span className="cmd-icon">✏️</span>
            Switch to Edit Mode
            {editorMode === 'edit' && <span className="cmd-badge">active</span>}
          </Command.Item>
          <Command.Item
            value="preview-mode"
            onSelect={() => runCommand(() => setEditorMode('preview'))}
          >
            <span className="cmd-icon">👁️</span>
            Switch to Preview Mode
            {editorMode === 'preview' && <span className="cmd-badge">active</span>}
          </Command.Item>
          <Command.Item
            value="split-mode"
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

        <Command.Group heading="File Operations">
          <Command.Item
            value="delete-file"
            onSelect={() => {
              const path = useWorkspaceStore.getState().selectedPath;
              if (path) {
                const file = useWorkspaceStore.getState().files.find(f => f.path === path);
                if (file) setSubView({ type: 'delete-confirm', path, name: file.name });
              }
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
