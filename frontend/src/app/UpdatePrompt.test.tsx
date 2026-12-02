import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../messages';
import { UpdatePrompt } from './UpdatePrompt';

const sw = vi.hoisted(() => ({
  needRefresh: false,
  setNeedRefresh: vi.fn(),
  updateServiceWorker: vi.fn(() => Promise.resolve()),
}));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [sw.needRefresh, sw.setNeedRefresh],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: sw.updateServiceWorker,
  }),
}));

describe('UpdatePrompt', () => {
  beforeEach(() => {
    sw.needRefresh = false;
  });

  it('shows nothing while no new version waits', () => {
    render(<UpdatePrompt />);

    expect(screen.queryByText(messages.update.available)).not.toBeInTheDocument();
  });

  it('offers Reload when a new version waits, and Reload switches to it', async () => {
    sw.needRefresh = true;
    render(<UpdatePrompt />);

    expect(screen.getByRole('status')).toHaveTextContent(messages.update.available);
    await userEvent.click(screen.getByRole('button', { name: messages.update.reload }));

    expect(sw.updateServiceWorker).toHaveBeenCalledWith(true);
  });

  it('hides the bar on Later without reloading', async () => {
    sw.needRefresh = true;
    render(<UpdatePrompt />);

    await userEvent.click(screen.getByRole('button', { name: messages.update.later }));

    expect(sw.setNeedRefresh).toHaveBeenCalledWith(false);
    expect(sw.updateServiceWorker).not.toHaveBeenCalled();
  });
});
