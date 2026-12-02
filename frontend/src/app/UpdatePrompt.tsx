import { useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { messages } from '../messages';

const m = messages.update;

/**
 * The installable app's update bar (docs/specs/M4-polish.md). A new deploy installs a new service
 * worker that waits; this bar offers to switch to it. It never reloads on its own, so a review in
 * progress is never cut off: when Reload in another window hands control to the new worker, this
 * window only shows the bar again.
 */
export function UpdatePrompt() {
  const reloadRequested = useRef(false);
  // Set once another window's Reload made the new version active: nothing waits any more, so this
  // window's Reload just reloads the page.
  const handedOver = useRef(false);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload() {
      if (reloadRequested.current) {
        window.location.reload();
      } else {
        handedOver.current = true;
        setNeedRefresh(true);
      }
    },
    // An installed app resumed from the background never navigates, so check for a new version
    // whenever it comes back to the front.
    onRegisteredSW(_url, registration) {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          registration?.update().catch(() => {});
        }
      });
    },
  });

  return (
    <div role="status" className="sticky top-0 z-50">
      {needRefresh && (
        <div className="flex items-center justify-between gap-space-3 border-b-2 border-outline bg-surface px-space-4 pt-[max(var(--spacing-space-3),env(safe-area-inset-top))] pb-space-3 text-ink">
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
              className="min-h-11 rounded-pill border-bold border-outline bg-surface px-space-4 font-bold text-ink"
              onClick={() => {
                if (handedOver.current) {
                  window.location.reload();
                  return;
                }
                reloadRequested.current = true;
                void updateServiceWorker(true);
              }}
            >
              {m.reload}
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
