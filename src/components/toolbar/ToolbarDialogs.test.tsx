import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ImageEntryDialog, ReferencePickerDialog } from './ToolbarDialogs';
import { isSafeImageSource } from '../../lib/images/imageSupport';
import { parseHeadings } from '../../lib/markdown/headingParser';

describe('ReferencePickerDialog', () => {
  it('searches workspace paths and distinguishes duplicate heading destinations', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(<ReferencePickerDialog
      kind="heading" markdown="# Local" currentPath="docs/local/intro.md" onInsert={onInsert}
      index={{
        loading: false, error: null, documents: [
          { path: 'docs/local/intro.md', identity: 1, headings: parseHeadings('# Local') },
          { path: 'docs/other/intro.md', identity: 2, headings: parseHeadings('# Target\n# Target') },
        ],
      }}
      trigger={<button>Heading reference</button>}
    />);
    await user.click(screen.getByRole('button', { name: 'Heading reference' }));
    await user.type(screen.getByLabelText('Search headings or file paths'), 'other/intro');
    expect(screen.queryByRole('button', { name: /# Local/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'docs/other/intro.md — # Target (line 2)' }));
    expect(onInsert).toHaveBeenCalledWith('[Target](../other/intro.md#target-1)');
  });
  it('inserts a selected heading from the current document', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ReferencePickerDialog
        kind="heading"
        markdown={'# Introduction\n\n```md\n# Example\n```'}
        onInsert={onInsert}
        trigger={<button type="button">Heading reference</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Heading reference' }));
    expect(screen.getByRole('button', { name: '# Introduction' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '# Example' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '# Introduction' }));

    expect(onInsert).toHaveBeenCalledWith('[Introduction](#introduction)');
  });

  it('uses the real caption when inserting a figure reference', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ReferencePickerDialog
        kind="figure"
        markdown={'*Figure 4: Actual caption*\n\n~~~md\n*Figure 99: Example*\n~~~'}
        onInsert={onInsert}
        trigger={<button type="button">Figure reference</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Figure reference' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Pick a figure caption from this document to insert a link to it');
    await user.click(screen.getByRole('button', { name: 'Figure 4: Actual caption' }));

    expect(onInsert).toHaveBeenCalledWith('[Figure 4: Actual caption](#figure-4)');
  });

  it('shows an explicit empty state and Cancel returns focus to its trigger', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ReferencePickerDialog
        kind="figure"
        markdown=""
        onInsert={onInsert}
        trigger={<button type="button">Figure reference</button>}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Figure reference' });
    await user.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('No figures are available in this document yet.');
    expect(screen.queryByRole('button', { name: /Figure \d+:/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onInsert).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });
});

describe('ImageEntryDialog', () => {
  it('accepts renderer-safe image sources and rejects unsafe schemes', () => {
    expect(isSafeImageSource('/assets/example.png')).toBe(true);
    expect(isSafeImageSource('https://example.com/image.png')).toBe(true);
    expect(isSafeImageSource('javascript:alert(1)')).toBe(false);
    expect(isSafeImageSource('data:image/png;base64,abc')).toBe(false);
    expect(isSafeImageSource('//example.com/image.png')).toBe(false);
  });

  it('inserts escaped markdown for a valid image', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ImageEntryDialog
        markdown="*Figure 2: Existing figure*"
        onInsert={onInsert}
        trigger={<button type="button">Insert figure action</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Insert figure action' }));
    await user.type(screen.getByLabelText('Image source'), 'https://example.com/image.png');
    fireEvent.change(screen.getByLabelText('Alt text'), { target: { value: 'Diagram [one]' } });
    await user.type(screen.getByLabelText('Caption'), 'Diagram overview');
    await user.click(screen.getByRole('button', { name: /^Insert figure$/i }));

    expect(onInsert).toHaveBeenCalledWith(
      '^^^\n![Diagram \\[one\\]](<https://example.com/image.png>)\n^^^ Figure 3: Diagram overview',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('rejects unsafe sources without inserting and allows cancellation', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ImageEntryDialog
        markdown=""
        onInsert={onInsert}
        trigger={<button type="button">Insert image action</button>}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Insert image action' });
    await user.click(trigger);
    await user.type(screen.getByLabelText('Image source'), 'javascript:alert(1)');
    await user.type(screen.getByLabelText('Alt text'), 'Descriptive alt');
    await user.type(screen.getByLabelText('Caption'), 'Descriptive caption');
    await user.click(screen.getByRole('button', { name: /^Insert figure$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an image URL using http, https, or a relative path.');
    expect(screen.getByLabelText('Image source')).toHaveAttribute('aria-invalid', 'true');
    expect(onInsert).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onInsert).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it('requires descriptive alt text and a caption', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    render(
      <ImageEntryDialog
        markdown=""
        onInsert={onInsert}
        trigger={<button type="button">Insert image action</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Insert image action' }));
    await user.type(screen.getByLabelText('Image source'), '/assets/example.png');
    await user.click(screen.getByRole('button', { name: /^Insert figure$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter descriptive alt text.');
    expect(screen.getByLabelText('Alt text')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Alt text')).toHaveAttribute('aria-describedby');
    expect(onInsert).not.toHaveBeenCalled();
  });
});
