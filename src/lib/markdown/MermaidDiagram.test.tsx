import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MermaidDiagram } from './MermaidDiagram';

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock('mermaid', () => ({ default: mermaidMock }));

function safeSvg(id: string, label = 'Diagram') {
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="0 0 100 50"><title id="diagram-title">${label}</title><g id="diagram-node" aria-labelledby="diagram-title"><use href="#diagram-node" /></g></svg>`;
}

describe('MermaidDiagram', () => {
  beforeEach(() => {
    mermaidMock.initialize.mockReset();
    mermaidMock.render.mockReset().mockImplementation(async (id: string) => ({ svg: safeSvg(id) }));
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders sanitized SVG while preserving accessibility labels and internal references', async () => {
    mermaidMock.render.mockImplementation(async (id: string) => ({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="0 0 100 50"><title id="label">Flowchart</title><script>window.pwned = true</script><foreignObject><p>Unsafe</p></foreignObject><a href="https://example.com">External</a><g id="node" aria-labelledby="label" onload="alert(1)" style="filter:url(https://example.com/filter)"><use href="#node" xlink:href="javascript:alert(1)" /></g></svg>`,
    }));
    const { container } = render(<MermaidDiagram source="flowchart LR; A-->B" />);
    const svg = await waitFor(() => {
      const result = container.querySelector('.md-mermaid-svg svg');
      expect(result).toBeInTheDocument();
      return result;
    });

    expect(svg?.querySelector('script, foreignObject, a')).not.toBeInTheDocument();
    expect(svg?.querySelector('[onload]')).not.toBeInTheDocument();
    expect(svg?.querySelector('[style]')).not.toBeInTheDocument();
    expect(svg?.querySelector('title')).toHaveTextContent('Flowchart');
    const node = svg?.querySelector('g');
    expect(node?.getAttribute('aria-labelledby')).toBe(svg?.querySelector('title')?.id);
    expect(svg?.querySelector('use')?.getAttribute('href')).toBe(`#${node?.id}`);
    expect(svg?.querySelector('use')).not.toHaveAttribute('xlink:href');
  });

  it('uses a bounded source/theme cache and gives duplicate diagrams distinct SVG IDs', async () => {
    const source = 'duplicate diagram cache case';
    const { container } = render(
      <>
        <MermaidDiagram source={source} />
        <MermaidDiagram source={source} />
      </>,
    );
    await waitFor(() => expect(container.querySelectorAll('.md-mermaid-svg svg')).toHaveLength(2));

    const ids = [...container.querySelectorAll('.md-mermaid-svg svg')].map(svg => svg.id);
    expect(new Set(ids).size).toBe(2);
    expect(mermaidMock.render).toHaveBeenCalledTimes(1);
  });

  it('re-renders for light and dark themes with strict renderer settings', async () => {
    const { container } = render(<MermaidDiagram source="theme cache case" />);
    await waitFor(() => expect(container.querySelector('.md-mermaid-svg svg')).toBeInTheDocument());
    expect(mermaidMock.initialize).toHaveBeenLastCalledWith(expect.objectContaining({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      theme: 'dark',
      flowchart: { htmlLabels: false },
    }));

    act(() => { document.documentElement.dataset.theme = 'light'; });
    await waitFor(() => expect(mermaidMock.render).toHaveBeenCalledTimes(2));
    expect(mermaidMock.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'default' }));
  });

  it('ignores stale async results after the source changes', async () => {
    let resolveFirst: ((value: { svg: string }) => void) | undefined;
    let resolveSecond: ((value: { svg: string }) => void) | undefined;
    mermaidMock.render.mockImplementation((_id: string, source: string) => new Promise(resolve => {
      if (source === 'first in flight') resolveFirst = resolve;
      else resolveSecond = resolve;
    }));

    const { container, rerender } = render(<MermaidDiagram source="first in flight" />);
    await waitFor(() => expect(resolveFirst).toBeDefined());
    rerender(<MermaidDiagram source="second current" />);
    await act(async () => { resolveFirst?.({ svg: safeSvg('first', 'Stale diagram') }); });
    await waitFor(() => expect(resolveSecond).toBeDefined());
    await act(async () => { resolveSecond?.({ svg: safeSvg('second', 'Current diagram') }); });

    await waitFor(() => expect(container.querySelector('.md-mermaid-svg')).toHaveTextContent('Current diagram'));
    expect(container.querySelector('.md-mermaid-svg')).not.toHaveTextContent('Stale diagram');
  });

  it.each([
    ['source length', 'x'.repeat(20_001), 'too large to render'],
    ['edge count', 'A-->B\n'.repeat(401), 'too many edges'],
    ['configuration directives', '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR', 'directives are disabled'],
  ])('keeps source and explains %s limits without rendering', async (_label, source, message) => {
    render(<MermaidDiagram source={source} />);
    expect(await screen.findByRole('status')).toHaveTextContent(message);
    expect(mermaidMock.render).not.toHaveBeenCalled();
    expect(screen.getByText('View Mermaid source')).toBeInTheDocument();
  });

  it('keeps source visible when Mermaid rejects invalid syntax', async () => {
    mermaidMock.render.mockRejectedValue(new Error('Invalid syntax'));
    render(<MermaidDiagram source="not a valid diagram" />);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Mermaid could not render this diagram'));
    expect(screen.getByText('View Mermaid source')).toBeInTheDocument();
    expect(screen.getByText('not a valid diagram')).toBeInTheDocument();
  });
});
