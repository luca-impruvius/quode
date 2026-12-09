import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import duckMarkUrl from '../../../design-system/logos/duck-mark.svg';
import { ApiError } from '../api/client';
import { useReviewToday, useStartReview, type ReviewExtra, type ReviewToday } from '../api/review';
import { firstName, useMe } from '../app/useMe';
import { ErrorNotice } from '../components/ErrorNotice';
import { daysFromToday } from '../lib/days';
import { messages } from '../messages';

const m = messages.today;
// The screen's one obvious action: accent fill, shadow-pop, 56px (design-system/README.md).
const primary =
  'flex min-h-14 items-center justify-center rounded-md border-bold border-outline bg-accent px-space-4 font-bold text-on-accent shadow-pop active:translate-x-0.5 active:translate-y-0.5 active:shadow-none';
// A rough pace for the estimate: most questions take well under a minute.
const secondsPerQuestion = 45;

/**
 * Today (docs/specs/M3-daily-review.md, Screens): the greeting, the big number with a To review /
 * New / Time list, and Start review (or Continue while today's review is unfinished) docked in the
 * thumb zone; "All done for today" once the queue is empty, with Keep going / Learn more when more
 * questions wait.
 */
export function TodayPage() {
  const me = useMe();
  const today = useReviewToday();

  return (
    // On desktop the column stays phone-width: a 900px button reads as a banner, not an action.
    <section className="flex flex-col gap-space-5 lg:max-w-md">
      <p className="type-label text-ink-muted uppercase">{m.title}</p>
      <div className="flex items-center gap-space-3">
        <img src={duckMarkUrl} alt={m.duckAlt} className="size-12" />
        <h1 className="type-title">{m.greeting(firstName(me.data?.name))}</h1>
      </div>
      {today.isPending && <p className="text-ink-muted">{messages.loading}</p>}
      {today.isError && <ErrorNotice error={today.error} />}
      {today.data && <Queue today={today.data} timeZone={me.data?.timeZone} />}
    </section>
  );
}

/**
 * "17 questions today", then a quiet breakdown (to review, new, about how long) so the space
 * above the docked action reads as today's plan, not an empty screen.
 */
function Counts({ due, fresh }: { due: number; fresh: number }) {
  const total = due + fresh;
  const minutes = Math.max(1, Math.round((total * secondsPerQuestion) / 60));
  const rows = [
    { label: m.toReview, value: String(due) },
    { label: m.fresh, value: String(fresh) },
    { label: m.time, value: m.estimate(minutes) },
  ];
  return (
    <div className="flex flex-col gap-space-4">
      <p>
        <span className="type-display">{total}</span>{' '}
        <span className="type-title whitespace-nowrap">{m.questionsToday(total)}</span>
      </p>
      <dl className="flex flex-col rounded-lg bg-surface-sunken px-space-4">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="flex min-h-12 items-center justify-between gap-space-3 border-b border-line last:border-b-0"
          >
            <dt className="text-ink-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Queue({ today, timeZone }: { today: ReviewToday; timeZone: string | undefined }) {
  const start = useStartReview();
  const navigate = useNavigate();

  function onStart(extra: ReviewExtra) {
    if (start.isPending) {
      return;
    }
    start.mutate(extra, { onSuccess: (session) => void navigate(`/quiz/${session.id}`) });
  }

  // A 409 (nothing left after all) just refreshes the counts; they say why.
  const error =
    start.isError && !(start.error instanceof ApiError && start.error.status === 409) ? (
      <ErrorNotice error={start.error} />
    ) : null;
  const waiting = today.due + today.newWaiting > 0;

  if (today.sessionId !== null || waiting) {
    return (
      <div className="flex flex-col gap-space-4">
        {/* During Keep going / Learn more both counts are 0 (past today's limits): no "0 · 0". */}
        {waiting && <Counts due={today.due} fresh={today.newWaiting} />}
        {/* In the flow, not in the docked bar: a taller bar would cover the list. */}
        {error}
        <Docked>
          {today.sessionId !== null ? (
            <Link to={`/quiz/${today.sessionId}`} className={`${primary} flex-col`}>
              <span>{m.continue}</span>
              <span className="font-normal type-body-sm">{m.continueHint}</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-disabled={start.isPending}
              onClick={() => onStart('NONE')}
              // While starting it goes quiet, like any primary that can't be pressed.
              className={`${primary} aria-disabled:primary-disabled aria-disabled:active:translate-none`}
            >
              {start.isPending ? m.starting : m.start}
            </button>
          )}
        </Docked>
      </div>
    );
  }

  const nothingAtAll =
    today.doneToday + today.newToday + today.moreDue + today.moreNew === 0 &&
    today.nextDueAt === null;
  if (nothingAtAll) {
    return <p className="text-ink-muted">{m.nothingYet}</p>;
  }

  const secondary =
    'flex min-h-12 flex-col items-start rounded-md border-bold border-outline p-space-3';
  return (
    <div className="flex flex-col gap-space-4">
      <h2 className="type-title">{m.allDone}</h2>
      {today.nextDueAt !== null && (
        <p className="text-ink-muted">{m.nextDue(daysFromToday(today.nextDueAt, timeZone))}</p>
      )}
      {today.moreDue > 0 && (
        <button
          type="button"
          aria-disabled={start.isPending}
          onClick={() => onStart('KEEP_GOING')}
          className={secondary}
        >
          <span className="font-semibold">{m.keepGoing}</span>
          <span className="text-ink-muted type-body-sm">{m.keepGoingHint(today.moreDue)}</span>
        </button>
      )}
      {today.moreNew > 0 && (
        <button
          type="button"
          aria-disabled={start.isPending}
          onClick={() => onStart('LEARN_MORE')}
          className={secondary}
        >
          <span className="font-semibold">{m.learnMore}</span>
          <span className="text-ink-muted type-body-sm">{m.learnMoreHint(today.moreNew)}</span>
        </button>
      )}
      {error}
    </div>
  );
}

/**
 * Thumb zone (design-system principle 2): on a phone the action docks just above the tab bar,
 * whatever the screen holds; from 1024px it sits in the column under the plan.
 */
function Docked({ children }: { children: ReactNode }) {
  return (
    <>
      {/* The raised add button pokes 14px above the tab bar: the bottom padding clears it. */}
      <div className="fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] mx-auto flex max-w-md flex-col border-t border-line bg-bg px-space-4 pt-space-3 pb-[calc(14px+var(--spacing-space-4))] lg:static lg:mx-0 lg:max-w-none lg:border-0 lg:bg-transparent lg:p-0">
        {children}
      </div>
      {/* Keeps the end of the screen clear of the docked action on a phone. */}
      <div aria-hidden="true" className="h-28 lg:hidden" />
    </>
  );
}
