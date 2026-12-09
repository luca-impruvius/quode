import { Copy, Share } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { copyText } from '../lib/clipboard';
import { messages } from '../messages';

const a = messages.askAi;

/**
 * A touch device that can share (#116): the share sheet sends the prompt straight to an AI app.
 * A desktop browser's share dialog is no help there: it copies instead.
 */
function shares(): boolean {
  return (
    typeof navigator.share === 'function' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/**
 * Ask AI: the question as a ready prompt, shared on a phone and copied elsewhere. `text` builds it
 * at the click; it may wait for the question to load (it must not fail). The copy starts inside the
 * click, as Safari needs. Secondary style: the screen's accent stays its own.
 */
export function AskAi({
  text,
  describedBy,
}: {
  text: () => string | Promise<string>;
  describedBy?: string;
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
    const prompt = text();
    if (share) {
      try {
        await navigator.share({ text: await prompt });
        return;
      } catch (error) {
        // Closing the sheet is a choice, not a failure. Anything else: copy instead.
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
  return (
    <div className="flex flex-col gap-space-2">
      <button
        type="button"
        onClick={() => void run()}
        aria-describedby={describedBy ? `${hintId} ${describedBy}` : hintId}
        className="flex min-h-11 items-center gap-space-2 self-start rounded-md border-bold border-outline px-space-4 font-semibold"
      >
        <Icon aria-hidden="true" size={18} strokeWidth={2} />
        {share ? a.share : a.copy}
      </button>
      <span id={hintId} className="sr-only">
        {share ? a.shareHint : a.copyHint}
      </span>
      <p role="status" className="type-body-sm text-ink-muted empty:hidden">
        {copied ? a.copied : ''}
      </p>
      {failed !== null && (
        <>
          <p role="alert" className="rounded-md bg-missed-bg px-space-4 py-space-3 text-ink">
            {a.copyFailed}
          </p>
          <textarea
            ref={manual}
            readOnly
            value={failed}
            rows={6}
            aria-label={a.promptLabel}
            className="scroll-mb-40 rounded-md border-2 border-outline bg-surface p-space-3 type-body-sm"
          />
        </>
      )}
    </div>
  );
}
