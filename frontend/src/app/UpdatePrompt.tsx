import { useRegisterSW } from 'virtual:pwa-register/react';
import { messages } from '../messages';

const m = messages.update;

/**
 * The installable app's update bar (docs/specs/M4-polish.md). A new deploy installs a new service
 * worker that waits; this bar offers to switch to it. It never reloads on its own, so a review in
 * progress is never cut off.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) {
    return null;
  }
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-space-3 border-b-bold border-outline bg-surface px-space-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-space-3 text-ink"
    >
      <span className="font-semibold">{m.available}</span>
      <span className="flex gap-space-2">
        <button
          type="button"
          className="min-h-11 rounded-pill px-space-3 font-semibold text-ink-muted"
          onClick={() => setNeedRefresh(false)}
        >
          {m.later}
        </button>
        <button
          type="button"
          className="min-h-11 rounded-pill border-bold border-outline bg-accent px-space-4 font-bold text-on-accent"
          onClick={() => void updateServiceWorker(true)}
        >
          {m.reload}
        </button>
      </span>
    </div>
  );
}
