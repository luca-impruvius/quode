import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../messages';
import { UpdatePrompt } from './UpdatePrompt';

const sw = vi.hoisted(() => ({
  needRefresh: false,
  setNeedRefresh: vi.fn(),
  updateServiceWorker: vi.fn(() => Promise.resolve()),
  options: {} as { onNeedReload?: () => void },
}));

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (options: { onNeedReload?: () => void }) => {
    sw.options = options;
    return {
      needRefresh: [sw.needRefresh, sw.setNeedRefresh],
      offlineReady: [false, vi.fn()],
      updateServiceWorker: sw.updateServiceWorker,
    };
  },
}));

describe('UpdatePrompt', () => {
  beforeEach(() => {
    sw.needRefresh = false;
    vi.clearAllMocks();
  });

  it('shows nothing while no new version waits', () => {
    render(<UpdatePrompt />);

    expect(screen.queryByText(messages.update.available)).not.toBeInTheDocument();
  });

  it('offers Reload when a new version waits, and Reload switches to it', async () => {
    sw.needRefresh = true;
    render(<UpdatePrompt />);

    expect(screen.getByText(messages.update.available)).toBeInTheDocument();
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

  it("never reloads when another window's Reload hands over to the new version", () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    render(<UpdatePrompt />);

    sw.options.onNeedReload?.();

    expect(reload).not.toHaveBeenCalled();
    expect(sw.setNeedRefresh).toHaveBeenCalledWith(true);
  });

  it('reloads once its own Reload was pressed', async () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    sw.needRefresh = true;
    render(<UpdatePrompt />);

    await userEvent.click(screen.getByRole('button', { name: messages.update.reload }));
    sw.options.onNeedReload?.();

    expect(reload).toHaveBeenCalled();
  });

  it('reloads directly when another window already switched to the new version', async () => {
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    sw.needRefresh = true;
    render(<UpdatePrompt />);

    sw.options.onNeedReload?.();
    await userEvent.click(screen.getByRole('button', { name: messages.update.reload }));

    expect(reload).toHaveBeenCalled();
    expect(sw.updateServiceWorker).not.toHaveBeenCalled();
  });
});
