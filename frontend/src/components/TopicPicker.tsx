import { Search } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { toggleTopic, type TopicRow } from '../lib/topicTree';
import { messages } from '../messages';
import { Sheet } from './Sheet';

const m = messages.quizzes;

// Case and accents don't matter when searching ("Sisteme" finds "sistéme").
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

// One step per level, as on the Topics screen; deeper levels stay at the last step.
const indent = ['pl-0', 'pl-6', 'pl-12', 'pl-18', 'pl-24', 'pl-30'];

/**
 * The quiz's topic choice: a search field over the topic tree with checkboxes. Changes apply at
 * once; Done (or Escape, or the backdrop) closes the sheet.
 */
export function TopicPickerSheet({
  rows,
  chosen,
  onChange,
  onClose,
}: {
  rows: TopicRow[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const searchBox = useRef<HTMLInputElement>(null);
  const query = fold(text.trim());
  const shown = useMemo(
    () => (query === '' ? rows : rows.filter((row) => fold(row.path).includes(query))),
    [rows, query],
  );
  const pathOf = useMemo(() => new Map(rows.map((row) => [row.id, row.path])), [rows]);
  const chosenSet = new Set(chosen);

  return (
    <Sheet title={m.topics} onClose={onClose}>
      <label className="relative block">
        <span className="sr-only">{m.searchTopics}</span>
        <Search
          aria-hidden="true"
          size={18}
          strokeWidth={2}
          className="pointer-events-none absolute top-1/2 left-space-3 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={searchBox}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={m.searchTopics}
          className="h-12 w-full rounded-md border-2 border-outline bg-surface pr-space-3 pl-10"
        />
      </label>

      {/* A long tree keeps one height while searching, so the sheet doesn't jump at every key. */}
      <div
        className={`-mt-space-2 overflow-y-auto ${rows.length > 8 ? 'h-[50dvh]' : 'max-h-[50dvh]'}`}
      >
        {/* Always there, so screen readers announce the text when it appears. */}
        <p role="status" className="text-ink-muted">
          {shown.length === 0 && (
            <span className="block px-space-2 pt-space-3">{m.noMatch(text.trim())}</span>
          )}
        </p>
        {shown.length > 0 && (
          <ul aria-label={m.topics}>
            {shown.map((row) => {
              const by = row.ancestors.find((a) => chosenSet.has(a));
              return (
                <TopicOption
                  key={row.id}
                  row={row}
                  // Search results stand alone, so they show where they sit instead of indenting.
                  flat={query !== ''}
                  checked={chosenSet.has(row.id) || by !== undefined}
                  includedWith={by === undefined ? undefined : pathOf.get(by)}
                  onToggle={() => onChange(toggleTopic(rows, chosen, row.id))}
                />
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex gap-space-3">
        {chosen.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onChange([]);
              // Clear goes away with the choice; focus stays in the sheet.
              searchBox.current?.focus();
            }}
            className="h-12 rounded-md border-bold border-outline px-space-4 font-semibold"
          >
            {m.clear}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="h-12 flex-1 rounded-md border-bold border-outline bg-accent font-bold text-on-accent shadow-pop active:translate-x-0.5 active:translate-y-0.5 active:shadow-none"
        >
          {m.done(chosen.length)}
        </button>
      </div>
    </Sheet>
  );
}

function TopicOption({
  row,
  flat,
  checked,
  includedWith,
  onToggle,
}: {
  row: TopicRow;
  flat: boolean;
  checked: boolean;
  /** The chosen ancestor's path, when that ancestor already brings this topic along. */
  includedWith: string | undefined;
  onToggle: () => void;
}) {
  const ids = { name: useId(), count: useId(), where: useId(), note: useId() };
  const where = flat && row.depth > 0;
  const described = [where ? ids.where : '', includedWith ? ids.note : ''].join(' ').trim();
  return (
    <li className="border-b border-line">
      <label
        className={`flex min-h-11 items-center gap-space-3 px-space-2 py-space-1 ${
          includedWith ? '' : 'cursor-pointer'
        } ${flat ? '' : indent[Math.min(row.depth, indent.length - 1)]}`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={includedWith !== undefined}
          // Named "Collections, 8 questions"; where it sits and why it's locked come as descriptions.
          aria-labelledby={`${ids.name} ${ids.count}`}
          aria-describedby={described === '' ? undefined : described}
          onChange={onToggle}
          className="size-5 shrink-0 accent-ink"
        />
        <span className="flex min-w-0 flex-1 flex-col">
          {where && (
            <span id={ids.where} className="type-body-sm text-ink-muted">
              {row.parentPath}
            </span>
          )}
          <span id={ids.name} className={row.depth === 0 ? 'font-semibold' : ''}>
            {row.name}
          </span>
          {includedWith && (
            <span id={ids.note} className="type-body-sm text-ink-muted">
              {m.includedWith(includedWith)}
            </span>
          )}
        </span>
        <span className="type-body-sm text-ink-muted">
          <span aria-hidden="true">{row.questionCount}</span>
          <span id={ids.count} className="sr-only">
            {m.questions(row.questionCount)}
          </span>
        </span>
      </label>
    </li>
  );
}
