import { ListTree, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { rememberedQuiz, useSession, useStartQuiz, type QuizMode } from '../api/study';
import { useTopics } from '../api/topics';
import { ErrorNotice } from '../components/ErrorNotice';
import { TopicPickerSheet } from '../components/TopicPicker';
import { topicRows } from '../lib/topicTree';
import { messages } from '../messages';

const m = messages.quizzes;
const counts = ['10', '20', '50', 'all'] as const;
const modes: QuizMode[] = ['ALL', 'UNSEEN', 'MISSED'];

/**
 * The Quizzes tab (docs/specs/M2-exam-prep-mvp.md): start a quick quiz on one or more topics (their
 * sub-topics included), or continue the unfinished one. `?topicId=` preselects a topic (from the
 * Library).
 */
export function QuizzesPage() {
  const [params] = useSearchParams();
  const topics = useTopics();
  const rows = useMemo(() => topicRows(topics.data ?? []), [topics.data]);
  const [picked, setPicked] = useState<string[]>(() => {
    const preset = params.get('topicId');
    return preset === null ? [] : [preset];
  });
  const [picking, setPicking] = useState(false);
  // A removed chip takes its focus with it; focus goes to the topics button instead.
  const pickButton = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState<(typeof counts)[number]>('20');
  const [mode, setMode] = useState<QuizMode>('ALL');
  const [shuffle, setShuffle] = useState(true);
  const start = useStartQuiz();
  const navigate = useNavigate();
  const ids = { topics: useId(), count: useId(), mode: useId(), shuffle: useId(), why: useId() };

  // A topic from the URL, or one deleted meanwhile, that isn't the user's counts as not chosen.
  const chosen = rows
    .filter((row) => picked.includes(row.id))
    .sort((a, b) => a.path.localeCompare(b.path));
  const size = chosen.reduce((sum, row) => sum + row.questionCount, 0);

  function onStart() {
    if (chosen.length === 0 || start.isPending) {
      return;
    }
    start.mutate(
      {
        kind: 'ADHOC',
        topicIds: chosen.map((row) => row.id),
        mode,
        shuffle,
        ...(count === 'all' ? {} : { count: Number(count) }),
      },
      { onSuccess: (session) => void navigate(`/quiz/${session.id}`) },
    );
  }

  return (
    <section className="flex flex-col gap-space-4">
      <h1 className="type-title">{m.title}</h1>
      <ContinueQuiz />

      <h2 className="font-semibold">{m.start}</h2>
      {topics.isError && <ErrorNotice error={topics.error} />}
      {topics.isSuccess && rows.length === 0 ? (
        <p className="text-ink-muted">{m.noTopics}</p>
      ) : (
        <div className="flex flex-col gap-space-4">
          <div role="group" aria-labelledby={ids.topics} className="flex flex-col gap-space-2">
            <span id={ids.topics} className="font-semibold">
              {m.topics}
            </span>
            {chosen.length > 0 && (
              <>
                <ul className="flex flex-wrap gap-space-2">
                  {chosen.map((row) => (
                    <li key={row.id} className="max-w-full">
                      <button
                        type="button"
                        aria-label={m.removeTopic(row.path)}
                        onClick={() => {
                          setPicked(picked.filter((id) => id !== row.id));
                          pickButton.current?.focus();
                        }}
                        className="flex min-h-11 max-w-full items-center gap-space-1 rounded-pill border-2 border-outline bg-surface py-space-1 pr-space-2 pl-space-3 text-left type-body-sm"
                      >
                        <span className="min-w-0 break-words">{row.path}</span>
                        <X aria-hidden="true" size={16} strokeWidth={2.5} className="shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="text-ink-muted type-body-sm">
                  {m.choiceSize(size, chosen.length > 1)}
                </p>
              </>
            )}
            <button
              ref={pickButton}
              type="button"
              disabled={!topics.isSuccess}
              onClick={() => setPicking(true)}
              className="flex min-h-11 items-center justify-center gap-space-2 self-start rounded-md border-bold border-outline bg-surface px-space-4 font-semibold disabled:opacity-45"
            >
              <ListTree aria-hidden="true" size={18} strokeWidth={2} />
              {chosen.length === 0 ? m.chooseTopics : m.changeTopics}
            </button>
          </div>

          <Choice
            legend={m.count}
            name={ids.count}
            values={counts}
            labels={m.counts}
            value={count}
            onChange={setCount}
          />
          <Choice
            legend={m.mode}
            name={ids.mode}
            values={modes}
            labels={m.modes}
            value={mode}
            onChange={setMode}
          />

          <label htmlFor={ids.shuffle} className="flex min-h-11 items-center gap-space-2">
            <input
              id={ids.shuffle}
              type="checkbox"
              checked={shuffle}
              onChange={(e) => setShuffle(e.target.checked)}
              className="size-5"
            />
            {m.shuffle}
          </label>

          <button
            type="button"
            disabled={chosen.length === 0}
            aria-disabled={start.isPending}
            aria-describedby={chosen.length === 0 ? ids.why : undefined}
            onClick={onStart}
            className="min-h-12 rounded-md border-bold border-outline bg-accent font-semibold text-on-accent disabled:primary-disabled"
          >
            {start.isPending ? m.starting : m.start}
          </button>
          {chosen.length === 0 && (
            <p id={ids.why} className="-mt-space-2 text-ink-muted type-body-sm">
              {m.chooseTopicFirst}
            </p>
          )}
          {start.isError && <ErrorNotice error={start.error} />}
        </div>
      )}
      {picking && (
        <TopicPickerSheet
          rows={rows}
          chosen={chosen.map((row) => row.id)}
          onChange={setPicked}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  );
}

function Choice<T extends string>(props: {
  legend: string;
  name: string;
  values: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-space-1">
      <legend className="font-semibold">{props.legend}</legend>
      <div className="flex flex-wrap gap-space-2">
        {props.values.map((v) => (
          <label
            key={v}
            className={`flex min-h-11 items-center rounded-pill border-bold px-space-4 has-focus-visible:outline-3 has-focus-visible:outline-focus ${
              v === props.value ? 'border-outline bg-accent text-on-accent' : 'border-line'
            }`}
          >
            <input
              type="radio"
              name={props.name}
              value={v}
              checked={v === props.value}
              onChange={() => props.onChange(v)}
              className="sr-only"
            />
            {props.labels[v]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The quiz this browser started last, while it still has questions left. */
function ContinueQuiz() {
  const id = rememberedQuiz();
  return id === null ? null : <ContinueLink id={id} />;
}

function ContinueLink({ id }: { id: string }) {
  const session = useSession(id);
  const data = session.data;
  if (!data || data.finishedAt !== null || data.current === null) {
    return null;
  }
  return (
    <Link
      to={`/quiz/${id}`}
      className="flex flex-col rounded-md border-bold border-outline bg-surface-sunken p-space-4"
    >
      <span className="font-semibold">{m.continue}</span>
      <span className="text-ink-muted type-body-sm">
        {m.continueHint(data.answered, data.total)}
      </span>
    </Link>
  );
}
