import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { useWorkspaceStore } from './store/workspaceStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('./hooks/useUnsupportedViewport', () => ({
  useUnsupportedViewport: () => false,
}));

beforeEach(() => {
  useWorkspaceStore.getState().reset();
});

describe('App', () => {
  it('opens the command palette from the Insert menu', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('menuitem', { name: 'Insert' }));
    await user.click(screen.getByRole('menuitem', { name: /Command Palette/ }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Switch to Split Mode/)).toBeInTheDocument();
  });
});
