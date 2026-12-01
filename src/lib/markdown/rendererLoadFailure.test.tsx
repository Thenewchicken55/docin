import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MarkdownPreview } from './renderer';

const loadState = vi.hoisted(() => ({ attempts: 0 }));

vi.mock('rehype-highlight', () => {
  loadState.attempts++;
  throw new Error('Highlighting chunk unavailable');
});

it('preserves fenced code and reports a highlighting load failure without retrying on edits', async () => {
  const { container, rerender } = render(<MarkdownPreview content={'```js\nconst first = 1;\n```'} />);
  expect(await screen.findByRole('status')).toHaveTextContent('Syntax highlighting could not load');
  expect(container.querySelector('pre > code')).toHaveTextContent('const first = 1;');
  expect(loadState.attempts).toBe(1);

  rerender(<MarkdownPreview content={'```js\nconst edited = 2;\n```'} />);
  expect(container.querySelector('pre > code')).toHaveTextContent('const edited = 2;');
  expect(screen.getByRole('status')).toHaveTextContent('code is shown as plain text');
  expect(loadState.attempts).toBe(1);
});
