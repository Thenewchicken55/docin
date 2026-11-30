import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownPreview } from './renderer';

describe('MarkdownPreview reference targets', () => {
  it('updates heading anchors when the displayed heading is edited', () => {
    const { rerender } = render(<MarkdownPreview content="# Before" />);
    expect(screen.getByRole('heading', { name: 'Before' })).toHaveAttribute('id', 'before');
    rerender(<MarkdownPreview content="# After" />);
    expect(screen.getByRole('heading', { name: 'After' })).toHaveAttribute('id', 'after');
  });

  it('provides figure anchors and keeps fragment links in the current document', () => {
    render(<MarkdownPreview content={'*Figure 3: Application*\n\n[Jump](#figure-3)\n\n[External](https://example.com)'} />);
    expect(screen.getByText('Figure 3: Application')).toHaveAttribute('id', 'figure-3');
    expect(screen.getByRole('link', { name: 'Jump' })).not.toHaveAttribute('target');
    expect(screen.getByRole('link', { name: 'External' })).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
