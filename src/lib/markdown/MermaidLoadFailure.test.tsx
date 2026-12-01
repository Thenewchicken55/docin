import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MermaidDiagram } from './MermaidDiagram';

const loadState = vi.hoisted(() => ({ attempts: 0 }));

vi.mock('mermaid', () => {
  loadState.attempts += 1;
  throw new Error('Mermaid chunk unavailable');
});

describe('MermaidDiagram lazy-load failures', () => {
  it('keeps source visible and does not retry failed module loads on edits', async () => {
    const { rerender } = render(<MermaidDiagram source="first source" />);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('local Mermaid renderer could not be loaded');
    });
    expect(screen.getByText('first source')).toBeInTheDocument();
    expect(loadState.attempts).toBe(1);

    rerender(<MermaidDiagram source="edited source" />);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('local Mermaid renderer could not be loaded');
    });
    expect(screen.getByText('edited source')).toBeInTheDocument();
    expect(loadState.attempts).toBe(1);
  });
});
