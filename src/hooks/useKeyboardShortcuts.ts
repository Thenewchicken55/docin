import { useEffect, useCallback } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useEditorCommands } from '../lib/editor/commands';
import { isApplePlatform } from '../lib/platform';

type KeyboardShortcutHandlers = {
  onNewFile?: () => void;
  onSave?: () => void;
  onToggleSidebar?: () => void;
  onOpenCommandPalette?: () => void;
  onTogglePreview?: () => void;
};

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers) {
  const setEditorMode = useWorkspaceStore((s) => s.setEditorMode);
  const setFontSize = useWorkspaceStore((s) => s.setFontSize);
  const fontSize = useWorkspaceStore((s) => s.fontSize);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [role="dialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      // Shift (and caps lock) make `key` uppercase in real browsers.
      const key = e.key.toLowerCase();

      const replace = isApplePlatform() ? key === 'f' && e.altKey : key === 'h';
      if (mod && (replace || key === 'f')) {
        const commands = useEditorCommands.getState().commands;
        if (commands) {
          e.preventDefault();
          if (replace) commands.replace();
          else commands.find();
        }
      }

      if (mod && key === 's') {
        e.preventDefault();
        handlers.onSave?.();
      }

      if (mod && e.shiftKey && key === 'p') {
        e.preventDefault();
        handlers.onOpenCommandPalette?.();
      }

      if (mod && key === 'b') {
        e.preventDefault();
        handlers.onToggleSidebar?.();
      }

      if (mod && key === 'n') {
        e.preventDefault();
        handlers.onNewFile?.();
      }

      if (mod && key === '1') {
        e.preventDefault();
        setEditorMode('edit');
      }
      if (mod && key === '2') {
        e.preventDefault();
        setEditorMode('preview');
      }
      if (mod && key === '3') {
        e.preventDefault();
        setEditorMode('split');
      }

      if (mod && (key === '=' || e.key === '+')) {
        e.preventDefault();
        setFontSize(Math.min(fontSize + 2, 32));
      }
      if (mod && key === '-') {
        e.preventDefault();
        setFontSize(Math.max(fontSize - 2, 10));
      }
    },
    [handlers, setEditorMode, setFontSize, fontSize]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}
