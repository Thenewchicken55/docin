import { create } from 'zustand';

type EditorCommands = {
  undo: () => boolean;
  redo: () => boolean;
  find: () => boolean;
  replace: () => boolean;
  navigate: (line: number, reveal?: boolean) => void;
};

export const useEditorCommands = create<{
  path: string | null;
  revision: number | null;
  commands: EditorCommands | null;
  canUndo: boolean;
  canRedo: boolean;
}>(() => ({ path: null, revision: null, commands: null, canUndo: false, canRedo: false }));
