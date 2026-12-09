import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, LayoutGrid, LoaderCircle, Minus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { questionKey, questionQuery, useQuestion, type QuestionView } from '../api/questions';
import { reviewTodayKey, useAddToReview, useOutOfReview, useReviewToday } from '../api/review';
import {
  rememberedQuiz,
  rememberQuiz,
  sessionKey,
  studyApi,
  useSession,
  useStartQuiz,
  type AnswerResult,
  type QuestionCard,
  type QuestionState,
  type SelfGrade,
  type SessionView,
} from '../api/study';
import { AskAi } from '../components/AskAi';
import { ErrorNotice } from '../components/ErrorNotice';
import { Markdown } from '../components/Markdown';
import { Sheet } from '../components/Sheet';
import { useMe } from '../app/useMe';
import {
  buildAiPrompt,
  buildHintPrompt,
  fromCard,
  fromPromptOnly,
  fromView,
} from '../lib/aiPrompt';
import { daysFromToday } from '../lib/days';
import { messages } from '../messages';

const m = messages.quiz;
const r = messages.review;
const grades: SelfGrade[] = ['GOT_IT', 'PARTIAL', 'MISSED'];
// Above this many characters (a scenario question) the prompt is set in regular weight: a long
// paragraph in semibold is tiring to read.
const longPrompt = 200;
/**
 * A click on Next this soon after the feedback appeared was meant for Check: Next takes Check's
 * place in the bar, and on a slow answer you click again (#118). Keys aren't held back.
 */
export const nextGuardMs = 500;

interface Feedback {
  card: QuestionCard;
  chosen: string[];
  result: AnswerResult;
  // performance.now() when it arrived: an early click on Next keeps it on screen.
  shownAt: number;
  // Where the answered question is in the order: the session has moved on already.
  at: number;
  // Read back from the server: an answer given earlier, shown read-only (locked).
  stored?: boolean;
  grade?: SelfGrade;
}

/** The next unanswered question after `from`, wrapping round; null when there is none. */
function nextOpen(states: string[], from: number): number | null {
  for (let step = 1; step < states.length; step++) {
    const i = (from + step) % states.length;
    if (states[i] === 'UNANSWERED' || states[i] === 'SKIPPED') {
      return i;
    }
  }
  return null;
}

/** The answer given earlier to the question you're on, as feedback to show read-only. */
function storedFeedback(data: SessionView | undefined): Feedback | null {
  if (!data?.current || !data.currentAnswer) {
    return null;
  }
  const a = data.currentAnswer;
  return {
    card: data.current,
    chosen: a.selectedOptionIds,
    result: {
      outcome: a.outcome,
      correctOptionIds: a.correctOptionIds,
      answerMd: a.answerMd,
      explanationMd: a.explanationMd,
      session: data,
    },
    shownAt: 0,
    at: data.position,
    stored: true,
    ...(a.grade ? { grade: a.grade as SelfGrade } : {}),
  };
}

/**
 * One quick quiz (docs/specs/M2-exam-prep-mvp.md), or a review (kind REVIEW,
 * docs/specs/M3-daily-review.md): the same card, titled Review, leading back to Today. Progress
 * lives on the server, so reopening this URL resumes at the same question. Choice questions are
 * graded at once; flashcard and open ones reveal their answer, then you grade yourself. Skip moves
 * on, the navigator jumps to any question; an answered one comes back read-only (#124). After the
 * last answer, or Finish now, come the results.
 */
export function QuizPage() {
  const { id = '' } = useParams();
  // Keyed by id: Retry missed or back/forward starts with fresh state.
  return <Quiz key={id} id={id} />;
}

function Quiz({ id }: { id: string }) {
  const session = useSession(id);
  const queryClient = useQueryClient();
  // The answered card stays on screen with its feedback until Next.
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const answer = useMutation({
    mutationFn: (args: { card: QuestionCard; at: number; chosen?: string[]; grade?: SelfGrade }) =>
      studyApi.answer({
        id,
        questionId: args.card.id,
        ...(args.chosen ? { selectedOptionIds: args.chosen } : {}),
        ...(args.grade ? { grade: args.grade } : {}),
      }),
    onSuccess: (result, args) => {
      // Feedback and the next card arrive together, so the answered card keeps its marks.
      if (args.chosen) {
        setFeedback({
          card: args.card,
          chosen: args.chosen,
          result,
          shownAt: performance.now(),
          at: args.at,
        });
      }
      queryClient.setQueryData(sessionKey(id), result.session);
    },
    onError: (error) => {
      // Answered elsewhere (another tab): show where the quiz really is.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: sessionKey(id) });
      }
    },
  });

  const move = useMutation({
    mutationFn: (position: number) => studyApi.move({ id, position }),
    onSuccess: (view) => {
      answer.reset();
      setFeedback(null);
      queryClient.setQueryData(sessionKey(id), view);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: sessionKey(id) });
      }
    },
  });
  const [navigator, setNavigator] = useState(false);
  // Finish now, or Next on the last answered question you went back to.
  const [finished, setFinished] = useState(false);

  const data = session.data;
  const shown = feedback ?? storedFeedback(data);
  const card = shown?.card ?? data?.current ?? null;
  const done = data !== undefined && feedback === null && (finished || data.current === null);
  const review = data?.kind === 'REVIEW';
  const states = data?.states ?? [];
  // Where you are: on the answered card until Next, though the session has moved on.
  const at = feedback?.at ?? data?.position ?? 0;
  const position = data ? Math.min(at + 1, data.total) : 0;
  const allAnswered = data !== undefined && data.answered === data.total;
  const goTo = (to: number) => !move.isPending && move.mutate(to);
  const skipTo = data ? nextOpen(states, data.position) : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col lg:max-w-2xl">
      {/* Three columns: the title stays centred whether or not the progress shows. */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-line px-space-3 py-space-2">
        <Link
          to={review ? '/' : '/quizzes'}
          className="flex min-h-11 items-center gap-space-1 justify-self-start px-space-2 font-semibold"
        >
          <ChevronLeft aria-hidden="true" size={20} strokeWidth={2} />
          {review ? r.back : m.quit}
        </Link>
        {review && <p className="col-start-2 font-semibold">{r.title}</p>}
        {data && !done && (
          <span className="col-start-3 justify-self-end px-space-2 text-ink-muted">
            <span aria-hidden="true">{m.progress(position, data.total)}</span>
            <span className="sr-only">{m.progressLong(position, data.total)}</span>
          </span>
        )}
      </header>
      {data && !done && (
        <div className="flex flex-col gap-space-2 px-space-4 pt-space-3">
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-pill bg-surface-sunken">
            <div
              data-progress
              className="h-full rounded-pill bg-ink transition-[width] motion-reduce:transition-none"
              style={{ width: `${Math.round((data.answered / Math.max(data.total, 1)) * 100)}%` }}
            />
          </div>
          <div className="flex items-center gap-space-3">
            <SessionStats data={data} />
            <button
              type="button"
              onClick={() => setNavigator(true)}
              className="ml-auto flex min-h-11 items-center gap-space-1 rounded-md px-space-2 font-semibold transition-colors duration-100 hover:bg-surface"
            >
              <LayoutGrid aria-hidden="true" size={18} strokeWidth={2} />
              {m.questions}
            </button>
          </div>
        </div>
      )}
      {navigator && data && (
        <NavigatorSheet
          data={data}
          at={at}
          onClose={() => setNavigator(false)}
          onGo={(to) => {
            setNavigator(false);
            if (to !== data.position || feedback !== null) {
              goTo(to);
            }
          }}
          onFinish={() => {
            setNavigator(false);
            answer.reset();
            setFeedback(null);
            setFinished(true);
          }}
        />
      )}
      <main className="flex flex-1 flex-col gap-space-4 px-space-4 py-space-4">
        {session.isPending && <p className="text-ink-muted">{messages.loading}</p>}
        {session.isError && <ErrorNotice error={session.error} />}
        {done && (review ? <ReviewDone id={id} /> : <Results id={id} />)}
        {!done && card && (
          <Card
            // A stored answer gets its own key: going back to it is a new card, not this one answered.
            key={`${card.id}${shown?.stored ? ':stored' : ''}`}
            card={card}
            feedback={shown}
            busy={answer.isPending}
            moving={move.isPending}
            // A failed answer belongs to its own card; a failed Skip's error goes once you answer.
            error={(answer.variables?.card.id === card.id ? answer.error : null) ?? move.error}
            onChoose={(chosen) => {
              if (!answer.isPending && !move.isPending) {
                move.reset();
                answer.mutate({ card, at, chosen });
              }
            }}
            onGrade={(grade) => {
              if (!answer.isPending && !move.isPending) {
                move.reset();
                answer.mutate({ card, at, grade });
              }
            }}
            onSkip={skipTo === null ? null : () => goTo(skipTo)}
            onNext={() => {
              answer.reset();
              if (feedback) {
                setFeedback(null);
              } else if (allAnswered) {
                setFinished(true);
              } else if (data) {
                const to = nextOpen(states, data.position);
                if (to !== null) {
                  goTo(to);
                }
              }
            }}
            last={feedback ? feedback.result.session.current === null : allAnswered}
          />
        )}
      </main>
    </div>
  );
}

/** Right, partly, missed and left in this session, beside the progress (#124). */
function SessionStats({ data }: { data: SessionView }) {
  const s = m.stats;
  const left = data.total - data.answered;
  return (
    <p className="flex flex-wrap items-center gap-x-space-3 gap-y-space-1 type-body-sm">
      <span className="flex items-center gap-1">
        <Check aria-hidden="true" size={16} strokeWidth={2.5} className="text-correct" />
        {s.correct(data.correct)}
      </span>
      <span className="flex items-center gap-1">
        <Minus aria-hidden="true" size={16} strokeWidth={2.5} className="text-partial" />
        {s.partial(data.partial)}
      </span>
      <span className="flex items-center gap-1">
        <X aria-hidden="true" size={16} strokeWidth={2.5} className="text-missed" />
        {s.wrong(data.wrong)}
      </span>
      <span className="text-ink-muted">{s.left(left)}</span>
    </p>
  );
}

const stateStyle: Record<QuestionState, string> = {
  UNANSWERED: 'border-line',
  SKIPPED: 'border-dashed border-outline',
  CORRECT: 'border-correct bg-correct-bg',
  PARTIAL: 'border-partial bg-partial-bg',
  WRONG: 'border-missed bg-missed-bg',
};

function StateIcon({ state }: { state: QuestionState }) {
  const props = { 'aria-hidden': true, size: 12, strokeWidth: 3 } as const;
  if (state === 'CORRECT') return <Check {...props} className="text-correct" />;
  if (state === 'PARTIAL') return <Minus {...props} className="text-partial" />;
  if (state === 'WRONG') return <X {...props} className="text-missed" />;
  return null;
}

/**
 * Every question of the session with its state; tap one to go there. A sheet on phones and
 * desktops alike. Finish now ends the session with what's answered.
 */
function NavigatorSheet({
  data,
  at,
  onClose,
  onGo,
  onFinish,
}: {
  data: SessionView;
  // The question on screen (an answered card stays until Next).
  at: number;
  onClose: () => void;
  onGo: (position: number) => void;
  onFinish: () => void;
}) {
  const [onlyOpen, setOnlyOpen] = useState(false);
  const here = useRef<HTMLButtonElement>(null);
  const states = data.states as QuestionState[];
  const left = data.total - data.answered;

  // Opens on where you are (after the Sheet's own first focus).
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: 'center' });
    here.current?.focus();
  }, []);
  const shownStates = states
    .map((state, i) => ({ state, i }))
    .filter(({ state }) => !onlyOpen || state === 'UNANSWERED' || state === 'SKIPPED');

  return (
    <Sheet title={m.questionsLong} onClose={onClose}>
      <SessionStats data={data} />
      <label className="flex min-h-11 items-center gap-space-2">
        <input
          type="checkbox"
          checked={onlyOpen}
          onChange={(event) => setOnlyOpen(event.target.checked)}
          className="size-5"
        />
        {m.onlyOpen}
      </label>
      {shownStates.length === 0 ? (
        <p className="text-ink-muted">{m.allAnswered}</p>
      ) : (
        <ol className="grid max-h-[50dvh] grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-space-2 overflow-y-auto p-1">
          {shownStates.map(({ state, i }) => (
            <li key={i}>
              <button
                ref={i === at ? here : undefined}
                type="button"
                aria-current={i === at ? 'step' : undefined}
                aria-label={m.goTo(i + 1, m.states[state]) + (i === at ? `, ${m.here}` : '')}
                onClick={() => onGo(i)}
                className={`relative flex min-h-11 w-full items-center justify-center rounded-md border-bold font-semibold transition-[translate,background-color] duration-100 ease-out hover:-translate-y-px aria-[current=step]:outline-3 aria-[current=step]:outline-offset-1 aria-[current=step]:outline-ink ${stateStyle[state]}`}
              >
                {i + 1}
                <span className="absolute top-0.5 right-0.5">
                  <StateIcon state={state} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-col gap-space-2">
        {left > 0 && <p className="type-body-sm text-ink-muted">{m.finishNowHint(left)}</p>}
        <button
          type="button"
          onClick={onFinish}
          className="min-h-12 rounded-md border-bold border-outline px-space-4 font-semibold transition-colors duration-100 hover:bg-surface"
        >
          {left > 0 ? m.finishNow : m.results}
        </button>
      </div>
    </Sheet>
  );
}

interface CardProps {
  card: QuestionCard;
  feedback: Feedback | null;
  busy: boolean;
  moving: boolean;
  error: unknown;
  last: boolean;
  onChoose: (chosen: string[]) => void;
  onGrade: (grade: SelfGrade) => void;
  // Null when there is no other unanswered question to skip to.
  onSkip: (() => void) | null;
  onNext: () => void;
}

function Card({
  card,
  feedback,
  busy,
  moving,
  error,
  last,
  onChoose,
  onGrade,
  onSkip,
  onNext,
}: CardProps) {
  const choice = card.type === 'SINGLE_CHOICE' || card.type === 'MULTIPLE_CHOICE';
  const multiple = card.type === 'MULTIPLE_CHOICE';
  const [chosenNow, setChosen] = useState<string[]>([]);
  // A self-graded card answered earlier comes back with its answer shown.
  const [revealed, setRevealed] = useState(feedback?.stored === true && !choice);
  const promptId = useId();
  const outcomeId = useId();
  const explanationId = useId();
  // Shown after Check or Reveal, scrolled into view: the focus goes to the pinned bar, which
  // never scrolls the page itself.
  const shown = useRef<HTMLElement>(null);
  const prompt = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const firstGrade = useRef<HTMLButtonElement>(null);
  const answered = feedback !== null;
  const chosen = feedback?.chosen ?? chosenNow;

  // A new card takes focus on its prompt; feedback moves it to Next; a reveal to the grades.
  useEffect(() => {
    prompt.current?.focus();
  }, []);
  useEffect(() => {
    if (answered) {
      next.current?.focus();
      shown.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [answered]);
  useEffect(() => {
    if (revealed) {
      firstGrade.current?.focus();
      shown.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [revealed]);

  function toggle(optionId: string) {
    if (answered || busy || moving) {
      return;
    }
    setChosen((current) =>
      multiple
        ? current.includes(optionId)
          ? current.filter((o) => o !== optionId)
          : [...current, optionId]
        : [optionId],
    );
  }

  // Keyboard (desktop, docs/specs/M2-exam-prep-mvp.md): A–F choose, Enter checks, reveals or goes
  // on, 1/2/3 grade. Keys aimed at a button, link or text field keep their own meaning.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // The navigator (or any sheet) is open: the card behind it takes no keys.
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('[aria-modal="true"]')
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      // A held key repeats: one press is one action, never "submit, then grade Got it".
      if (event.repeat) {
        if (key === 'enter' || /^[1-3]$/.test(key)) {
          event.preventDefault();
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && !['radio', 'checkbox'].includes((target as HTMLInputElement).type));
      // After a reveal, focus is on a grade button; the digits still grade from there.
      const gradeKey = !choice && revealed && !answered && /^[1-3]$/.test(key);
      if (typing || tag === 'A' || (tag === 'BUTTON' && !gradeKey)) {
        return;
      }
      if (choice && !answered && !busy && /^[a-f]$/.test(key)) {
        const option = card.options[key.charCodeAt(0) - 97];
        if (option) {
          event.preventDefault();
          toggle(option.id);
        }
      } else if (key === 'enter') {
        if (choice && !answered && chosen.length > 0 && !busy && !moving) {
          event.preventDefault();
          onChoose(chosen);
        } else if (answered) {
          event.preventDefault();
          onNext();
        } else if (!choice && !revealed && !moving) {
          event.preventDefault();
          setRevealed(true);
        }
      } else if (!choice && revealed && !answered && !busy && ['1', '2', '3'].includes(key)) {
        event.preventDefault();
        onGrade(grades[Number(key) - 1] ?? 'MISSED');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const correct = new Set(feedback?.result.correctOptionIds ?? []);
  const button = 'min-h-12 rounded-md border-bold border-outline px-space-4 font-semibold';
  // The screen's one action (design-system/README.md): shadow-pop, lifted a pixel under the mouse,
  // pressed flat. Hover only where there is a mouse: Tailwind's hover needs (hover: hover).
  const primary = `${button} bg-accent text-on-accent shadow-pop transition-[translate,box-shadow] duration-100 ease-out enabled:hover:-translate-x-px enabled:hover:-translate-y-px enabled:active:translate-x-[2px] enabled:active:translate-y-[2px] enabled:active:shadow-none`;
  // Sending: Check stays pressed down until the answer arrives.
  const pressed = `${button} bg-accent text-on-accent translate-x-[2px] translate-y-[2px] shadow-none`;
  const secondary = `${button} transition-[background-color,translate] duration-100 ease-out hover:bg-surface active:translate-y-[2px] active:bg-surface-sunken`;
  // Skip leaves the question unanswered, to come back to. It sits beside Check and Reveal, so it
  // is gone once the answer is checked or revealed; not while an answer is being sent.
  const skip = (
    <button
      type="button"
      disabled={onSkip === null}
      aria-disabled={moving || busy}
      onClick={() => !moving && !busy && onSkip?.()}
      className={`${secondary} disabled:opacity-50`}
    >
      {m.skip}
    </button>
  );
  return (
    <article aria-labelledby={promptId} className="flex flex-1 animate-enter flex-col gap-space-4">
      <div
        id={promptId}
        ref={prompt}
        tabIndex={-1}
        className={`type-question outline-none ${card.promptMd.length > longPrompt ? 'long-prompt' : ''}`}
      >
        <Markdown text={card.promptMd} />
      </div>

      {choice && (
        <fieldset
          // Without an explanation, the marked options are what Check shows.
          ref={
            feedback?.result.explanationMd ? undefined : (shown as RefObject<HTMLFieldSetElement>)
          }
          className="flex scroll-mb-40 flex-col gap-space-2"
        >
          <legend className="text-ink-muted type-body-sm">
            {multiple ? m.chooseAll : m.chooseOne}
          </legend>
          {card.options.map((option) => {
            const picked = chosen.includes(option.id);
            const state = !answered
              ? picked
                ? 'border-outline bg-surface-sunken'
                : 'border-line has-[input:enabled]:hover:bg-surface'
              : correct.has(option.id)
                ? 'animate-pop border-correct bg-correct-bg'
                : picked
                  ? 'border-missed bg-missed-bg'
                  : 'border-line opacity-70';
            return (
              <label
                key={option.id}
                // Open options answer the mouse: pointer, outline, a 2px lift; pressed sits back down.
                className={`flex min-h-12 items-start gap-space-3 rounded-md border-bold p-space-3 transition-[background-color,border-color,opacity,translate] duration-150 ease-out has-focus-visible:outline-3 has-focus-visible:outline-focus has-[input:enabled]:cursor-pointer has-[input:enabled]:hover:-translate-y-[2px] has-[input:enabled]:hover:border-outline has-[input:enabled]:active:translate-y-0 has-[input:enabled]:active:bg-surface-sunken ${state}`}
              >
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name={card.id}
                  checked={picked}
                  // While the answer is sent the choice is what's being checked.
                  disabled={answered || busy}
                  onChange={() => toggle(option.id)}
                  className="mt-1 size-5 scroll-mb-40"
                />
                <span className="flex-1">
                  <Markdown text={option.textMd} />
                  {answered && correct.has(option.id) && (
                    <span className="type-label text-ink-muted">{m.rightAnswer}</span>
                  )}
                  {answered && picked && !correct.has(option.id) && (
                    <span className="type-label text-ink-muted">{m.yourChoice}</span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}

      {choice && feedback?.result.explanationMd && (
        <div
          id={explanationId}
          ref={shown as RefObject<HTMLDivElement>}
          className="scroll-mb-40 animate-reveal rounded-md bg-surface-sunken p-space-3"
        >
          <p className="type-label text-ink-muted">{m.explanation}</p>
          <Markdown text={feedback.result.explanationMd} />
        </div>
      )}

      {!choice && revealed && (
        <div
          ref={shown as RefObject<HTMLDivElement>}
          className="flex scroll-mb-40 animate-reveal flex-col gap-space-2 rounded-md bg-surface-sunken p-space-3"
        >
          <p className="type-label text-ink-muted">{m.answer}</p>
          <Markdown text={card.answerMd ?? ''} />
          {card.explanationMd && (
            <>
              <p className="type-label text-ink-muted">{m.explanation}</p>
              <Markdown text={card.explanationMd} />
            </>
          )}
        </div>
      )}

      {/* Once answered, it explains the answer. Before, it asks for a hint (#127), built from the
          card alone: the stored question, with the right answers, isn't loaded yet. */}
      {answered || revealed ? (
        <QuizAskAi card={card} result={feedback?.result ?? null} chosen={chosen} />
      ) : (
        <AskAi hint text={() => buildHintPrompt(card)} />
      )}

      {/* Thumb zone: the next action, and the outcome it follows, stay pinned to the bottom of the
          screen however long the question is. */}
      <div className="sticky bottom-0 -mx-space-4 mt-auto -mb-space-4 flex flex-col gap-space-2 border-t border-line bg-bg px-space-4 pt-space-3 pb-[calc(var(--spacing-space-3)+env(safe-area-inset-bottom))]">
        {/* Read out: a focused button's new label usually isn't. */}
        <p role="status" className="sr-only">
          {busy ? m.checking : ''}
        </p>
        {choice && !answered && (
          <div className="flex gap-space-2">
            {skip}
            <button
              type="button"
              disabled={chosen.length === 0}
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => onChoose(chosen)}
              className={`${busy ? pressed : primary} flex flex-1 items-center justify-center gap-space-2 disabled:primary-disabled aria-busy:cursor-progress`}
            >
              {busy && (
                <LoaderCircle
                  aria-hidden="true"
                  size={20}
                  strokeWidth={2}
                  className="animate-spin motion-reduce:animate-none"
                />
              )}
              {busy ? m.checking : m.check}
            </button>
          </div>
        )}

        {choice && feedback && (
          <p id={outcomeId} className="animate-reveal font-semibold">
            {feedback.result.outcome === 'CORRECT'
              ? m.correct
              : feedback.result.outcome === 'PARTIAL'
                ? m.partly
                : m.wrong}
          </p>
        )}

        {!choice && feedback?.grade && (
          <p id={outcomeId} className="font-semibold">
            {m.yourGrade(m.grades[feedback.grade])}
          </p>
        )}
        {feedback?.stored && <p className="type-body-sm text-ink-muted">{m.locked}</p>}

        {!choice && !revealed && (
          <div className="flex gap-space-2">
            {skip}
            <button
              type="button"
              onClick={() => !moving && setRevealed(true)}
              className={`${secondary} flex-1`}
            >
              {m.reveal}
            </button>
          </div>
        )}

        {!choice && revealed && !answered && (
          <fieldset className="flex flex-col gap-space-2">
            <legend className="mb-space-2 font-semibold">{m.gradePrompt}</legend>
            <div className="flex gap-space-2">
              {grades.map((grade, i) => (
                <button
                  key={grade}
                  ref={i === 0 ? firstGrade : undefined}
                  type="button"
                  aria-disabled={busy}
                  aria-busy={busy}
                  onClick={() => onGrade(grade)}
                  className={`${busy ? button : secondary} flex-1 aria-busy:cursor-progress aria-busy:text-ink-muted`}
                >
                  {m.grades[grade]}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {answered && (
          <button
            ref={next}
            type="button"
            aria-describedby={
              choice
                ? feedback?.result.explanationMd
                  ? `${outcomeId} ${explanationId}`
                  : outcomeId
                : feedback?.grade
                  ? outcomeId
                  : undefined
            }
            onClick={(event) => {
              // detail 0: Enter or Space, which never stands for a click meant for Check.
              if (event.detail > 0 && performance.now() - (feedback?.shownAt ?? 0) < nextGuardMs) {
                return;
              }
              onNext();
            }}
            className={`${primary} animate-reveal`}
          >
            {last ? m.results : m.next}
          </button>
        )}
        {error !== null && <ErrorNotice error={error} />}
        <p className="hidden text-ink-muted type-body-sm lg:block">
          {choice ? m.keysChoice : m.keysCard}
        </p>
      </div>
    </article>
  );
}

/**
 * Ask AI's prompt with the stored question: a quiz card lacks the topic, a missed question in the
 * results everything but its prompt. Loaded ahead, once (not refetched when you come back from the
 * AI app), so a phone's share sheet has it inside the tap. A copy before it arrives waits for it;
 * a share goes without it, as does everything if it can't load.
 */
function useStoredPrompt(
  id: string,
  build: (stored: QuestionView | undefined) => string,
): (wait: boolean) => string | Promise<string> {
  useQuestion(id, { live: false });
  const queryClient = useQueryClient();
  return (wait) => {
    const cached = queryClient.getQueryData<QuestionView>(questionKey(id));
    if (cached !== undefined || !wait) {
      return build(cached);
    }
    return queryClient.ensureQueryData(questionQuery(id)).then(build, () => build(undefined));
  };
}

/** Ask AI on an answered card; the stored question adds the topic. */
function QuizAskAi({
  card,
  result,
  chosen,
}: {
  card: QuestionCard;
  result: AnswerResult | null;
  chosen: string[];
}) {
  const text = useStoredPrompt(card.id, (stored) =>
    buildAiPrompt(fromCard(card, result, stored), chosen),
  );
  return <AskAi text={text} />;
}

/** A missed question in the results, with Ask AI: only its prompt if the question can't load. */
function MissedQuestion({ id, promptMd }: { id: string; promptMd: string }) {
  const text = useStoredPrompt(id, (stored) =>
    buildAiPrompt(stored ? fromView(stored) : fromPromptOnly(promptMd)),
  );
  const promptId = useId();
  return (
    <li className="flex flex-col gap-space-2 rounded-md bg-surface-sunken p-space-3 type-body-sm">
      <div id={promptId}>
        <Markdown text={promptMd} />
      </div>
      <AskAi describedBy={promptId} text={text} />
    </li>
  );
}

/** The score and missed questions; Retry missed starts a new quiz from them. */
function Results({ id }: { id: string }) {
  const finish = useMutation({ mutationFn: studyApi.finish });
  const retry = useStartQuiz();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const { mutate } = finish;

  useEffect(() => {
    // Only forget the quiz to continue if it is this one.
    if (rememberedQuiz() === id) {
      rememberQuiz(null);
    }
    mutate(id);
  }, [id, mutate]);
  useEffect(() => {
    if (finish.data) {
      heading.current?.focus();
    }
  }, [finish.data]);

  if (finish.isError) {
    return (
      <>
        <ErrorNotice error={finish.error} />
        <Link to="/quizzes" className="font-semibold underline">
          {m.backToQuizzes}
        </Link>
      </>
    );
  }
  if (!finish.data) {
    return <p className="text-ink-muted">{messages.loading}</p>;
  }
  const r = finish.data;
  return (
    <section className="flex animate-enter flex-col gap-space-4">
      <h1 ref={heading} tabIndex={-1} className="type-title">
        {m.doneTitle}
      </h1>
      <p className="type-display">{m.score(r.correct, r.total)}</p>
      {(r.partial > 0 || r.wrong > 0) && (
        <p className="text-ink-muted">{m.breakdown(r.partial, r.wrong)}</p>
      )}
      {r.missed.length > 0 && (
        <>
          <h2 className="font-semibold">{m.missedTitle}</h2>
          <ul className="flex flex-col gap-space-2">
            {r.missed.map((q) => (
              <MissedQuestion key={q.id} id={q.id} promptMd={q.promptMd} />
            ))}
          </ul>
          <button
            type="button"
            aria-disabled={retry.isPending}
            onClick={() =>
              !retry.isPending &&
              retry.mutate(
                { kind: 'ADHOC', questionIds: r.missedQuestionIds },
                { onSuccess: (session) => void navigate(`/quiz/${session.id}`) },
              )
            }
            className="min-h-12 rounded-md border-bold border-outline bg-accent font-semibold text-on-accent"
          >
            {m.retryMissed(r.missed.length)}
          </button>
          <AddMissedToReview ids={r.missed.map((q) => q.id)} />
        </>
      )}
      {retry.isError && <ErrorNotice error={retry.error} />}
      <Link to="/quizzes" className="font-semibold underline">
        {m.backToQuizzes}
      </Link>
    </section>
  );
}

/**
 * Missed questions taken out of review earlier go back in, as new. Everything is enrolled when
 * created, so this shows only for those (docs/specs/M3-daily-review.md, quizzes and the schedule).
 */
function AddMissedToReview({ ids }: { ids: string[] }) {
  const outOfReview = useOutOfReview(ids);
  const add = useAddToReview();
  const [added, setAdded] = useState(0);

  return (
    <>
      {outOfReview.length > 0 && (
        <button
          type="button"
          aria-disabled={add.isPending}
          onClick={() =>
            !add.isPending &&
            add.mutate(outOfReview, { onSuccess: (saved) => setAdded(saved.length) })
          }
          className="min-h-12 rounded-md border-bold border-outline font-semibold"
        >
          {m.addMissed(outOfReview.length)}
        </button>
      )}
      <p role="status" className="type-body-sm text-ink-muted empty:hidden">
        {added > 0 ? m.addedMissed(added) : ''}
      </p>
      {add.isError && <ErrorNotice error={add.error} />}
    </>
  );
}

/** The end of a review: how many were reviewed, and when the next ones are due. */
function ReviewDone({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const finish = useMutation({
    mutationFn: studyApi.finish,
    // Today's counts follow the finished session.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reviewTodayKey }),
  });
  const today = useReviewToday();
  const me = useMe();
  const heading = useRef<HTMLHeadingElement>(null);
  const { mutate } = finish;

  useEffect(() => {
    mutate(id);
  }, [id, mutate]);
  useEffect(() => {
    if (finish.data) {
      heading.current?.focus();
    }
  }, [finish.data]);

  const back = (
    <Link to="/" className="font-semibold underline">
      {r.backToToday}
    </Link>
  );
  if (finish.isError) {
    return (
      <>
        <ErrorNotice error={finish.error} />
        {back}
      </>
    );
  }
  if (!finish.data) {
    return <p className="text-ink-muted">{messages.loading}</p>;
  }
  const counts = today.data;
  const nextDueAt = counts?.nextDueAt ?? null;
  // Reviews still due today (Keep going): said as well as when the next ones are due.
  const moreToday = counts !== undefined && counts.due + counts.moreDue > 0;
  return (
    <section className="flex animate-enter flex-col gap-space-4">
      <h1 ref={heading} tabIndex={-1} className="type-title">
        {r.doneTitle}
      </h1>
      <p className="type-display">{r.reviewed(finish.data.answered)}</p>
      {nextDueAt !== null && (
        <p className="text-ink-muted">
          {messages.today.nextDue(daysFromToday(nextDueAt, me.data?.timeZone))}
        </p>
      )}
      {moreToday && <p className="text-ink-muted">{r.moreToday}</p>}
      {back}
    </section>
  );
}
