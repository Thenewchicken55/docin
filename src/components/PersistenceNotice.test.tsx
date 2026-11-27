import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PersistenceNotice } from './PersistenceNotice';
import {
  getPersistenceStatus,
  resetPersistenceStatus,
  setPersistenceStatus,
} from '../lib/persistence/health';

beforeEach(() => {
  resetPersistenceStatus();
});

describe('PersistenceNotice', () => {
  it('renders nothing while saving works', () => {
    const { container } = render(<PersistenceNotice />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a quota failure as an alert that names the consequence', () => {
    setPersistenceStatus({
      kind: 'write-failed',
      at: 1,
      quotaExceeded: true,
      message:
        'Browser storage is full, so your latest changes are not being saved. Export the project to keep them.',
    });

    render(<PersistenceNotice />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/storage is full/i);
    expect(alert).toHaveTextContent(/not being saved/i);
    expect(alert).toHaveAttribute('data-quota-exceeded', 'true');
  });

  it('shows corruption as an alert', () => {
    setPersistenceStatus({
      kind: 'corrupt',
      at: 1,
      message: 'Your saved workspace could not be read.',
    });

    render(<PersistenceNotice />);

    expect(screen.getByRole('alert')).toHaveTextContent(/could not be read/i);
  });

  it('announces a recovery and lets the user dismiss it', async () => {
    const user = userEvent.setup();
    setPersistenceStatus({ kind: 'recovered', at: 1 });

    render(<PersistenceNotice />);

    expect(screen.getByRole('status')).toHaveTextContent(/backup copy/i);
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(getPersistenceStatus().kind).toBe('ok');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
