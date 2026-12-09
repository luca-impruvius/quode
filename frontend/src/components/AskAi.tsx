import { Copy, Share } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { copyText } from '../lib/clipboard';
import { messages } from '../messages';

const a = messages.askAi;

/**
 * A touch device that can share (#116): the share sheet sends the prompt straight to an AI app.
 * A desktop browser's share dialog is no help there: it copies instead. Read at each render, not
 * followed (a convertible laptop switching modes is rare).
 */
function shares(): boolean {
  return (
    typeof navigator.share === 'function' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/**
 * Ask AI: the question as a ready prompt, shared on a phone and copied elsewhere. `text(wait)` builds
 * it at the click and must not fail. A copy may wait for the question to load (`wait` true): the
 * write starts inside the click, as Safari needs. A share may not: the sheet opens only inside the
 * tap, so `text(false)` answers at once with what is loaded. Secondary style: the screen's accent stays its own.
 */
export function AskAi({
  text,
  describedBy,
  hint = false,
}: {
  text: (wait: boolean) => string | Promise<string>;
  describedBy?: string;
  // Before answering (#127): the prompt asks for a hint, and the button says so.
  hint?: boolean;
}) {
  const share = shares();
  const hintId = useId();
  const [copied, setCopied] = useState(false);
  // A refused clipboard: the prompt is shown, selected, to copy by hand.
  const [failed, setFailed] = useState<string | null>(null);
  const manual = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (failed !== null) {
      // Scrolled clear of the quiz's pinned bar (its scroll margin), which focus alone ignores.
      manual.current?.focus({ preventScroll: true });
      manual.current?.select();
      manual.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [failed]);

  async function run() {
    setCopied(false);
    setFailed(null);
    const prompt = text(!share);
    if (share) {
      try {
        // Called straight from the tap when the text is ready (it always is for a share).
        await navigator.share({ text: typeof prompt === 'string' ? prompt : await prompt });
        return;
      } catch (error) {
        // Closing the sheet is a choice, not a failure. Anything else: copy instead. That copy
        // runs after the tap; a browser that refuses it gets the prompt to copy by hand.
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
      }
    }
    try {
      await copyText(prompt);
      setCopied(true);
    } catch {
      setFailed(await prompt);
    }
  }

  const Icon = share ? Share : Copy;
  const label = hint ? (share ? a.hintShare : a.hintCopy) : share ? a.share : a.copy;
  const description = hint
    ? share
      ? a.hintShareHint
      : a.hintCopyHint
    : share
      ? a.shareHint
      : a.copyHint;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => void run()}
        aria-describedby={describedBy ? `${hintId} ${describedBy}` : hintId}
        className="flex min-h-11 items-center gap-space-2 self-start rounded-md border-bold border-outline px-space-4 font-semibold"
      >
        <Icon aria-hidden="true" size={18} strokeWidth={2} />
        {label}
      </button>
      <span id={hintId} className="sr-only">
        {description}
      </span>
      {/* Always in the page, so screen readers announce what appears in it. */}
      <p role="status" className={copied ? 'mt-space-2 type-body-sm text-ink-muted' : undefined}>
        {copied ? a.copied : ''}
      </p>
      {failed !== null && (
        <>
          <p
            role="alert"
            className="mt-space-2 rounded-md bg-missed-bg px-space-4 py-space-3 text-ink"
          >
            {a.copyFailed}
          </p>
          <textarea
            ref={manual}
            readOnly
            value={failed}
            rows={6}
            aria-label={a.promptLabel}
            className="mt-space-2 scroll-mb-40 rounded-md border-2 border-outline bg-surface p-space-3 type-body-sm"
          />
        </>
      )}
    </div>
  );
}
