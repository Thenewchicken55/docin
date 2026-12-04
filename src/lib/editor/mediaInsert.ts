import type { EditorView } from '@codemirror/view';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useWorkspaceIO } from '../files/desktopWorkspace';
import { createImageEntry, renderImageEntry } from '../images/imageSupport';
import { imageExtension, readImageFile, relativeAssetHref } from '../images/assets';
import { isMarkdownPath } from '../project/format';

function imageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter(file => imageExtension(file.name));
}

/** True when a drag carries files, so dragover/drop can be handled. */
export function carriesFiles(data: DataTransfer | null): boolean {
  return Array.from(data?.types ?? []).includes('Files');
}

/**
 * Adds dropped/pasted image files to the project and inserts figure Markdown
 * at the cursor. Returns true when at least one image file was found (the
 * caller should prevent the default edit/paste/drop behavior).
 */
export function insertImageFiles(
  data: DataTransfer | null,
  view: EditorView,
  documentPath: string | undefined,
): boolean {
  if (documentPath !== undefined && !isMarkdownPath(documentPath)) return false;
  const files = imageFiles(data);
  if (!files.length) return false;

  void (async () => {
    const blocks: string[] = [];
    for (const file of files) {
      try {
        const image = await readImageFile(file);
        const result = useWorkspaceStore.getState().addImageAsset(image);
        if (!result.ok) {
          useWorkspaceIO.setState({ error: result.error });
          continue;
        }
        const src = documentPath ? relativeAssetHref(documentPath, result.path) : result.path;
        const alt = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
        blocks.push(renderImageEntry(createImageEntry(src, alt, view.state.doc.toString(), alt)));
      } catch (error) {
        useWorkspaceIO.setState({ error: `Could not add ${file.name}: ${String(error)}` });
      }
    }
    if (!blocks.length) return;
    const insert = `\n\n${blocks.join('\n\n')}\n\n`;
    const pos = view.state.selection.main.head;
    view.dispatch({
      changes: { from: pos, insert },
      selection: { anchor: pos + insert.length - 2 },
    });
    view.focus();
  })();

  return true;
}
