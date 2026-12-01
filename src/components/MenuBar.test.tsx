import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MenuBar } from './MenuBar';

describe('MenuBar', () => {
  it('opens a menu with ARIA roles and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<MenuBar />);
    const file = screen.getByRole('menuitem', { name: 'File' });
    expect(file.getAttribute('aria-expanded')).toBe('false');
    await user.click(file);
    expect(file.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(file).toHaveFocus();
  });

  it('disables undo when there is no active editor history', async () => {
    const user = userEvent.setup();
    render(<MenuBar />);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('menuitem', { name: /Undo/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('marks toggle items as menuitemcheckbox', async () => {
    const user = userEvent.setup();
    render(<MenuBar />);
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    expect(screen.getByRole('menuitemcheckbox', { name: /Auto-Save/ })).toBeTruthy();
  });
});
