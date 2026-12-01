import { create } from 'zustand';

type EditorCommands = {
  undo: () => boolean;
  redo: () => boolean;
  find: () => boolean;
  replace: () => boolean;
  navigate: (line: number) => void;
};

export const useEditorCommands = create<{
  path: string | null;
  commands: EditorCommands | null;
  canUndo: boolean;
  canRedo: boolean;
}>(() => ({ path: null, commands: null, canUndo: false, canRedo: false }));
