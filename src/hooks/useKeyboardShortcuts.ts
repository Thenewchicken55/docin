import { useEffect, useCallback } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useEditorCommands } from '../lib/editor/commands';
import { matchesShortcut } from '../lib/shortcuts';
import { isMarkdownPath } from '../lib/project/format';

type KeyboardShortcutHandlers = {
  onNewFile?: () => void;
  onSave?: () => void;
  onToggleSidebar?: () => void;
  onOpenCommandPalette?: () => void;
  onTogglePreview?: () => void;
  onOpenHelp?: () => void;
};

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers) {
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const setFontSize = useWorkspaceStore((s) => s.setFontSize);
  const fontSize = useWorkspaceStore((s) => s.fontSize);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [role="dialog"]')) return;
      if (matchesShortcut(e, 'replace') || matchesShortcut(e, 'find')) {
        const commands = useEditorCommands.getState().commands;
        if (commands) {
          e.preventDefault();
          if (matchesShortcut(e, 'replace')) commands.replace();
          else commands.find();
        }
      }

      if (matchesShortcut(e, 'save')) {
        e.preventDefault();
        handlers.onSave?.();
      }

      if (matchesShortcut(e, 'palette')) {
        e.preventDefault();
        handlers.onOpenCommandPalette?.();
      }

      if (matchesShortcut(e, 'sidebar')) {
        e.preventDefault();
        handlers.onToggleSidebar?.();
      }

      if (matchesShortcut(e, 'newFile')) {
        e.preventDefault();
        handlers.onNewFile?.();
      }

      const markdownSelected = isMarkdownPath(useWorkspaceStore.getState().selectedPath ?? '');
      if (markdownSelected && matchesShortcut(e, 'edit')) {
        e.preventDefault();
        setEditorMode('edit');
      }
      if (markdownSelected && matchesShortcut(e, 'preview')) {
        e.preventDefault();
        setEditorMode('preview');
      }
      if (markdownSelected && matchesShortcut(e, 'split')) {
        e.preventDefault();
        setEditorMode('split');
      }

      if (matchesShortcut(e, 'increaseFont')) {
        e.preventDefault();
        setFontSize(Math.min(fontSize + 2, 32));
      }
      if (matchesShortcut(e, 'decreaseFont')) {
        e.preventDefault();
        setFontSize(Math.max(fontSize - 2, 10));
      }
      if (matchesShortcut(e, 'help')) {
        e.preventDefault();
        handlers.onOpenHelp?.();
      }
    },
    [handlers, setEditorMode, setFontSize, fontSize]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}
