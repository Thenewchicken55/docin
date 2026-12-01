import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, fireEvent } from '@testing-library/react';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { useWorkspaceStore } from '../store/workspaceStore';

function press(key: string, options: KeyboardEventInit = {}) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
  });
}

beforeEach(() => {
  useWorkspaceStore.getState().reset();
});

describe('useKeyboardShortcuts', () => {
  it('does not repeat an editor-handled shortcut or intercept ordinary dialog inputs', () => {
    const onSave = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onSave }));
    const handled = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
    handled.preventDefault();
    act(() => window.dispatchEvent(handled));
    const input = document.createElement('input');
    document.body.append(input);
    fireEvent.keyDown(input, { key: 's', ctrlKey: true });
    input.remove();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves on Ctrl/Cmd+S', () => {
    const onSave = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onSave }));
    useWorkspaceStore.setState({ isDirty: true });

    press('s', { ctrlKey: true });

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().isDirty).toBe(true);
  });

  it('opens the palette on Ctrl+Shift+P, which reports an uppercase P', () => {
    const onOpenCommandPalette = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onOpenCommandPalette }));

    press('P', { ctrlKey: true, shiftKey: true });

    expect(onOpenCommandPalette).toHaveBeenCalledTimes(1);
  });

  it('toggles the sidebar on Ctrl+B', () => {
    const onToggleSidebar = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onToggleSidebar }));
    press('b', { ctrlKey: true });
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('creates a file on Ctrl+N', () => {
    const onNewFile = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onNewFile }));
    press('n', { ctrlKey: true });
    expect(onNewFile).toHaveBeenCalledTimes(1);
  });

  it('switches editor mode on Ctrl+1/2/3', () => {
    renderHook(() => useKeyboardShortcuts({}));

    press('1', { ctrlKey: true });
    expect(useWorkspaceStore.getState().editorMode).toBe('edit');

    press('2', { ctrlKey: true });
    expect(useWorkspaceStore.getState().editorMode).toBe('preview');

    press('3', { ctrlKey: true });
    expect(useWorkspaceStore.getState().editorMode).toBe('split');
  });

  it('changes font size on Ctrl+= and Ctrl+- and clamps it', () => {
    renderHook(() => useKeyboardShortcuts({}));

    press('=', { ctrlKey: true });
    expect(useWorkspaceStore.getState().fontSize).toBe(16);

    press('-', { ctrlKey: true });
    expect(useWorkspaceStore.getState().fontSize).toBe(14);

    act(() => useWorkspaceStore.setState({ fontSize: 32 }));
    press('+', { ctrlKey: true, shiftKey: true });
    expect(useWorkspaceStore.getState().fontSize).toBe(32);

    act(() => useWorkspaceStore.setState({ fontSize: 10 }));
    press('-', { ctrlKey: true });
    expect(useWorkspaceStore.getState().fontSize).toBe(10);
  });

  it('ignores keys pressed without a modifier', () => {
    const onSave = vi.fn();
    const onNewFile = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onSave, onNewFile }));

    press('s');
    press('n');

    expect(onSave).not.toHaveBeenCalled();
    expect(onNewFile).not.toHaveBeenCalled();
  });

  it('works with Meta (macOS) as well as Control', () => {
    const onNewFile = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onNewFile }));
    press('n', { metaKey: true });
    expect(onNewFile).toHaveBeenCalledTimes(1);
  });
});
