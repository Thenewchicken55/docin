import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CompositionModal } from './CompositionModal';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DocumentFile } from '../../types/workspace';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockFiles: DocumentFile[] = [
  { path: 'docs/intro.md', name: 'intro.md', content: '# Introduction' },
  { path: 'docs/guide.md', name: 'guide.md', content: '# Guide' },
];

const defaultProps = {
  isOpen: false,
  onClose: vi.fn(),
  files: mockFiles,
  selectedPaths: ['docs/intro.md'],
  onTogglePath: vi.fn(),
  onSelectPaths: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.getState().reset();
});

describe('CompositionModal', () => {
  it('does not render when closed', () => {
    render(<CompositionModal {...defaultProps} />);
    expect(screen.queryByText('Compose Document')).not.toBeInTheDocument();
  });

  it('renders when open with file list', () => {
    render(<CompositionModal {...defaultProps} isOpen={true} />);
    expect(screen.getByText('Compose Document')).toBeInTheDocument();
    expect(screen.getByText('docs/intro.md')).toBeInTheDocument();
    expect(screen.getByText('docs/guide.md')).toBeInTheDocument();
  });

  it('shows file checkboxes', () => {
    render(<CompositionModal {...defaultProps} isOpen={true} />);
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();
  });

  it('copy button exists', () => {
    render(<CompositionModal {...defaultProps} isOpen={true} />);
    expect(screen.getByText('Copy to Clipboard')).toBeInTheDocument();
  });

  it('download button exists', () => {
    render(<CompositionModal {...defaultProps} isOpen={true} />);
    expect(screen.getByText('Download .md')).toBeInTheDocument();
  });

  it('close button calls onClose', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<CompositionModal {...defaultProps} isOpen={true} onClose={onClose} />);
    await user.click(screen.getByText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('checkbox click calls onTogglePath', async () => {
    const user = userEvent.setup();
    const onTogglePath = vi.fn();
    render(
      <CompositionModal
        {...defaultProps}
        isOpen={true}
        onTogglePath={onTogglePath}
      />
    );
    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[1]);
    expect(onTogglePath).toHaveBeenCalledWith('docs/guide.md');
  });

  it('renders composed Markdown and copies the exact composed bytes, reporting clipboard rejection', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<CompositionModal {...defaultProps} isOpen selectedPaths={mockFiles.map(file => file.path)} />);
    const content = '# Introduction\n\n# Guide';
    expect(await screen.findByRole('heading', { name: 'Introduction' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Guide' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy to Clipboard' }));
    expect(write).toHaveBeenCalledWith(content);
    expect(screen.getByRole('status')).toHaveTextContent('Composition copied');
    write.mockRejectedValueOnce(new Error('Permission denied'));
    await user.click(screen.getByRole('button', { name: 'Copy to Clipboard' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Permission denied');
  });

  it('keeps the download blob URL alive after clicking the link', async () => {
    vi.useFakeTimers();
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:composed');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(<CompositionModal {...defaultProps} isOpen />);
      fireEvent.click(screen.getByRole('button', { name: 'Download .md' }));
      expect(create).toHaveBeenCalledOnce();
      expect(click).toHaveBeenCalledOnce();
      expect(revoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(revoke).toHaveBeenCalledWith('blob:composed');
    } finally {
      vi.useRealTimers();
      click.mockRestore();
      revoke.mockRestore();
      create.mockRestore();
    }
  });

  it('offers bulk selection, excludes text files and disables empty output', async () => {
    const user = userEvent.setup();
    render(<CompositionModal {...defaultProps} isOpen selectedPaths={[]} files={[
      ...mockFiles, { path: 'docs/empty.md', name: 'empty.md', content: '' },
      { path: 'docs/plain.txt', name: 'plain.txt', content: '# Literal' },
    ]} />);
    expect(screen.getByLabelText('docs/empty.md (empty)')).toBeInTheDocument();
    expect(screen.queryByText('docs/plain.txt')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download .md' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(defaultProps.onSelectPaths).toHaveBeenLastCalledWith(['docs/intro.md', 'docs/guide.md', 'docs/empty.md']);
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(defaultProps.onSelectPaths).toHaveBeenLastCalledWith([]);
    await user.keyboard('{Escape}');
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });
});
