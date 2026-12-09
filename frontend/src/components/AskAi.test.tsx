import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../messages';
import { AskAi } from './AskAi';

const a = messages.askAi;

function touchScreen(share: (data: ShareData) => Promise<void>) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'share');
});

describe('Ask AI', () => {
  it('copies the prompt on a desktop and says so', async () => {
    const user = userEvent.setup();
    const text = vi.fn(() => 'Explain this.');
    render(<AskAi text={text} />);

    const button = screen.getByRole('button', { name: a.copy });
    expect(button).toHaveAccessibleDescription(a.copyHint);
    await user.click(button);

    expect(text).toHaveBeenCalledWith(true);
    expect(await navigator.clipboard.readText()).toBe('Explain this.');
    expect(screen.getByRole('status')).toHaveTextContent(a.copied);
  });

  it('copies, not shares, where share exists without a touch screen (a desktop browser)', async () => {
    const user = userEvent.setup();
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    render(<AskAi text={() => 'Explain this.'} />);

    await user.click(screen.getByRole('button', { name: a.copy }));

    expect(share).not.toHaveBeenCalled();
    expect(await navigator.clipboard.readText()).toBe('Explain this.');
  });

  it('names the hint button for what it asks, on a desktop and on a phone', () => {
    const { unmount } = render(<AskAi hint text={() => 'Hint, please.'} />);
    expect(screen.getByRole('button', { name: a.hintCopy })).toHaveAccessibleDescription(
      a.hintCopyHint,
    );
    unmount();

    touchScreen(() => Promise.resolve());
    render(<AskAi hint text={() => 'Hint, please.'} />);
    expect(screen.getByRole('button', { name: a.hintShare })).toHaveAccessibleDescription(
      a.hintShareHint,
    );
  });

  it('opens the share sheet on a phone', async () => {
    const user = userEvent.setup();
    const share = vi.fn(() => Promise.resolve());
    touchScreen(share);
    const text = vi.fn(() => 'Explain this.');
    render(<AskAi text={text} />);

    const button = screen.getByRole('button', { name: a.share });
    expect(button).toHaveAccessibleDescription(a.shareHint);
    await user.click(button);

    expect(share).toHaveBeenCalledWith({ text: 'Explain this.' });
    // The sheet opens only inside the tap: no waiting for anything to load.
    expect(text).toHaveBeenCalledWith(false);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('does nothing when the share sheet is closed', async () => {
    const user = userEvent.setup();
    touchScreen(() => Promise.reject(new DOMException('Cancelled', 'AbortError')));
    render(<AskAi text={() => 'Explain this.'} />);
    await navigator.clipboard.writeText('before');

    await user.click(screen.getByRole('button', { name: a.share }));

    expect(await navigator.clipboard.readText()).toBe('before');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('copies when sharing fails', async () => {
    const user = userEvent.setup();
    touchScreen(() => Promise.reject(new DOMException('Not allowed', 'NotAllowedError')));
    render(<AskAi text={() => 'Explain this.'} />);

    await user.click(screen.getByRole('button', { name: a.share }));

    expect(await navigator.clipboard.readText()).toBe('Explain this.');
    expect(await screen.findByRole('status')).toHaveTextContent(a.copied);
  });

  it('says so when the clipboard refuses, and shows the prompt to copy by hand', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<AskAi text={() => 'Explain this.'} />);

    await user.click(screen.getByRole('button', { name: a.copy }));

    expect(await screen.findByRole('alert')).toHaveTextContent(a.copyFailed);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    // The prompt to copy by hand, focused and selected.
    const manual = screen.getByRole<HTMLTextAreaElement>('textbox', { name: a.promptLabel });
    expect(manual).toHaveValue('Explain this.');
    expect(manual).toHaveFocus();
    expect(manual.selectionEnd - manual.selectionStart).toBe('Explain this.'.length);
  });

  it('adds what it is about to the description', () => {
    render(
      <>
        <p id="q">What is IAM?</p>
        <AskAi text={() => ''} describedBy="q" />
      </>,
    );
    expect(screen.getByRole('button', { name: a.copy })).toHaveAccessibleDescription(
      `${a.copyHint} What is IAM?`,
    );
  });
});
