import { describe, expect, it } from 'vitest';
import { codeMirrorShortcut, matchesShortcut, shortcutLabel } from './shortcuts';

describe('platform shortcuts', () => {
  it('keeps Windows/Linux and macOS Replace and Redo labels consistent with their bindings', () => {
    expect(shortcutLabel('replace', false)).toBe('Ctrl+H');
    expect(shortcutLabel('replace', true)).toBe('⌘⌥F');
    expect(codeMirrorShortcut('replace', true)).toBe('Mod-Alt-f');
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'h', ctrlKey: true }), 'replace', false)).toBe(true);
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'h', metaKey: true }), 'replace', true)).toBe(false);
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'f', metaKey: true, altKey: true }), 'replace', true)).toBe(true);
    expect(shortcutLabel('redo', false)).toBe('Ctrl+Y');
    expect(shortcutLabel('redo', true)).toBe('⌘⇧Z');
  });

  it('normalizes shifted keys without swallowing unrelated modifier combinations', () => {
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true }), 'palette', false)).toBe(true);
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, shiftKey: true }), 'newFile', false)).toBe(false);
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: '+', ctrlKey: true, shiftKey: true }), 'increaseFont', false)).toBe(true);
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: '?', ctrlKey: true, shiftKey: true }), 'help', false)).toBe(true);
  });
});
