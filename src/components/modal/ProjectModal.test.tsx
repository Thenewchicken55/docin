import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectModal } from './ProjectModal';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { projectEntriesToZip, readProjectZip } from '../../lib/project/webTransfer';
import type { ProjectFileEntry } from '../../lib/project/format';

const projectEntries: ProjectFileEntry[] = [
  {
    path: 'project.json',
    text: JSON.stringify({
      schemaVersion: 1,
      app: 'docin',
      name: 'Imported Docs',
      selectedPath: 'docs/imported.md',
      files: [{ path: 'docs/imported.md' }],
      settings: { theme: 'light' },
    }),
  },
  { path: 'docs/imported.md', text: '# Imported' },
];

function zipInput(): HTMLInputElement {
  return document.querySelector('input[accept]') as HTMLInputElement;
}

async function uploadZip(contents: BlobPart, name: string) {
  const user = userEvent.setup();
  await user.upload(zipInput(), new File([contents], name, { type: 'application/zip' }));
}

beforeEach(() => {
  useWorkspaceStore.getState().reset();
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:project'),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ProjectModal', () => {
  it('configures the mounted directory input and imports all folder files before resetting it', async () => {
    const user = userEvent.setup();
    render(<ProjectModal mode="import" onClose={vi.fn()} />);
    const input = screen.getByLabelText<HTMLInputElement>('Project folder');
    expect(input).toHaveAttribute('webkitdirectory', '');
    expect(input).toHaveAttribute('directory', '');
    const text = '# Literal\n<b>plain text</b>';
    const entries = [
      ...projectEntries.slice(0, 1).map(entry => ({
        ...entry,
        text: JSON.stringify({ schemaVersion: 1, app: 'docin', name: 'Folder docs', files: [{ path: 'docs/nested/guide.md' }, { path: 'docs/raw.TXT' }] }),
      })),
      { path: 'docs/nested/guide.md', text: '# Nested' },
      { path: 'docs/raw.TXT', text },
    ];
    const files = entries.map(entry => {
      const file = new File([entry.text], entry.path.split('/').pop()!);
      Object.defineProperty(file, 'webkitRelativePath', { value: `folder-project/${entry.path}` });
      return file;
    });
    await user.upload(input, files);
    expect(await screen.findByText(/Folder docs/)).toBeInTheDocument();
    expect(input.value).toBe('');
    await user.upload(input, files);
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(useWorkspaceStore.getState().files.map(file => file.path)).toEqual(['docs/nested/guide.md', 'docs/raw.TXT']);
    expect(useWorkspaceStore.getState().files[1].content).toBe(text);
  });

  it('downloads a zip containing project.json and the documents', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ProjectModal mode="export" onClose={onClose} />);

    expect(screen.getByText('Export Project')).toBeInTheDocument();
    expect(screen.getByLabelText('Project name')).toHaveValue('Untitled project');

    await user.click(screen.getByText('Download .zip'));

    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    const entries = await readProjectZip(new File([blob], 'project.zip'));
    expect(entries.map((entry) => entry.path)).toContain('project.json');
    expect(entries.some((entry) => entry.path.startsWith('docs/'))).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('imports a zip by replacing the workspace', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ProjectModal mode="import" onClose={onClose} />);

    await uploadZip(projectEntriesToZip(projectEntries), 'docs.zip');

    expect(await screen.findByText(/Imported Docs/)).toBeInTheDocument();
    await user.click(screen.getByText('Import'));

    const state = useWorkspaceStore.getState();
    expect(state.files.map((file) => file.path)).toEqual(['docs/imported.md']);
    expect(state.selectedPath).toBe('docs/imported.md');
    expect(state.projectName).toBe('Imported Docs');
    expect(state.theme).toBe('light');
    expect(onClose).toHaveBeenCalled();
  });

  it('merges into the workspace instead of replacing it', async () => {
    const user = userEvent.setup();
    render(<ProjectModal mode="import" onClose={vi.fn()} />);
    const before = useWorkspaceStore.getState().files.length;

    await uploadZip(projectEntriesToZip(projectEntries), 'docs.zip');
    await screen.findByText(/Imported Docs/);
    await user.click(screen.getByLabelText('Merge into current workspace'));
    await user.click(screen.getByText('Import'));

    const state = useWorkspaceStore.getState();
    expect(state.files.length).toBe(before + 1);
    expect(state.files.some((file) => file.path === 'docs/imported.md')).toBe(true);
  });

  it('explains why an archive could not be read', async () => {
    render(<ProjectModal mode="import" onClose={vi.fn()} />);

    await uploadZip('definitely not a zip', 'bad.zip');

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be read as a .zip/);
  });

  it('reports a missing project.json', async () => {
    render(<ProjectModal mode="import" onClose={vi.fn()} />);

    await uploadZip(
      projectEntriesToZip([{ path: 'docs/only.md', text: '# Only' }]),
      'no-metadata.zip'
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/project\.json is missing/);
  });
});
