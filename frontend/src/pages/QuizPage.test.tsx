import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestionCard, SessionView } from '../api/study';
import { messages } from '../messages';
import { nextGuardMs } from './QuizPage';
import { questionView, topics } from '../test/questionFixtures';
import { me, mockApi, renderAt } from '../test/renderApp';

const m = messages.quiz;
const a = messages.askAi;
const q = messages.quizzes;

const single: QuestionCard = {
  id: 'q1',
  type: 'SINGLE_CHOICE',
  promptMd: 'Which runs containers serverless?',
  options: [
    { id: 'o1', textMd: 'GKE' },
    { id: 'o2', textMd: 'Cloud Run' },
  ],
  answerMd: null,
  explanationMd: null,
};

const card: QuestionCard = {
  id: 'q2',
  type: 'FLASHCARD',
  promptMd: 'What is IAM?',
  options: [],
  answerMd: 'Access control.',
  explanationMd: 'Who can do what.',
};

// Answered in order unless the test says otherwise: you are on the first unanswered question.
const view = (overrides: Partial<SessionView>): SessionView => {
  const total = overrides.total ?? 2;
  const answered = overrides.answered ?? 0;
  return {
    id: 's1',
    kind: 'ADHOC',
    total,
    answered,
    correct: 0,
    partial: 0,
    wrong: 0,
    position: answered,
    states: Array.from({ length: total }, (_, i) => (i < answered ? 'CORRECT' : 'UNANSWERED')),
    currentAnswer: null,
    current: single,
    finishedAt: null,
    ...overrides,
  };
};

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

function bodyOf(fetchMock: ReturnType<typeof mockApi>, url: string): unknown {
  const call = fetchMock.mock.calls.findLast(([u]) => String(u) === url);
  return JSON.parse(String(call?.[1]?.body));
}

// The Next guard reads performance.now(): tests move this clock instead of waiting.
let frozenAt: number | null = null;
let clockOffset = 0;
beforeEach(() => {
  frozenAt = null;
  clockOffset = 0;
  const real = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => frozenAt ?? real() + clockOffset);
});
function passNextGuard() {
  if (frozenAt !== null) {
    frozenAt += nextGuardMs;
  }
  clockOffset += nextGuardMs;
}
function answerCalls(fetchMock: ReturnType<typeof mockApi>) {
  return fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/answers'));
}

afterEach(() => {
  localStorage.clear();
  // jsdom has no scrollIntoView; some tests stub it.
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const enrolledReview = { enrolled: true, learnNext: false, dueAt: null, isNew: true };
const removedReview = { enrolled: false, learnNext: false, dueAt: null, isNew: false };

const finishedWithMissed = {
  total: 3,
  answered: 3,
  correct: 0,
  partial: 1,
  wrong: 2,
  missedQuestionIds: ['q1', 'q2', 'q3'],
  missed: [
    { id: 'q1', promptMd: 'Which runs containers serverless?' },
    { id: 'q2', promptMd: 'What is IAM?' },
    { id: 'q3', promptMd: 'What is a VPC?' },
  ],
};
// The results load each missed question for Ask AI.
const storedMissed = Object.fromEntries(
  ['q1', 'q2', 'q3'].map((id) => [`/api/v1/questions/${id}`, json(questionView({ id }))]),
);

describe('Quiz results: Add missed to review', () => {
  it('adds only the missed questions that are out of review', async () => {
    const enrolled: Record<string, boolean> = { q1: true, q2: false, q3: false };
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 3, answered: 3, current: null })),
      'POST /api/v1/study/sessions/s1/finish': json(finishedWithMissed),
      ...storedMissed,
      ...Object.fromEntries(
        ['q1', 'q2', 'q3'].flatMap((id) => [
          [
            `/api/v1/questions/${id}/review`,
            () => Response.json(enrolled[id] ? enrolledReview : removedReview),
          ],
          [
            `PUT /api/v1/questions/${id}/review`,
            () => {
              enrolled[id] = true;
              return Response.json(enrolledReview);
            },
          ],
        ]),
      ),
      '/api/v1/review/today': json({}),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.addMissed(2) }));

    expect(await screen.findByText(m.addedMissed(2))).toBeInTheDocument();
    const puts = fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([url, init]) => [String(url), JSON.parse(String(init?.body)) as unknown]);
    expect(puts).toEqual(
      expect.arrayContaining([
        ['/api/v1/questions/q2/review', { enrolled: true, learnNext: false }],
        ['/api/v1/questions/q3/review', { enrolled: true, learnNext: false }],
      ]),
    );
    expect(puts).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /to review/ })).not.toBeInTheDocument();
  });

  it('offers nothing when every missed question is in review', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 3, answered: 3, current: null })),
      'POST /api/v1/study/sessions/s1/finish': json(finishedWithMissed),
      ...storedMissed,
      '/api/v1/questions/q1/review': json(enrolledReview),
      '/api/v1/questions/q2/review': json(enrolledReview),
      '/api/v1/questions/q3/review': json(enrolledReview),
    });
    renderAt('/quiz/s1');

    expect(await screen.findByRole('button', { name: m.retryMissed(3) })).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/review'))).toHaveLength(
        3,
      ),
    );
    // Let the answers resolve and React render them before checking that the button stays away.
    await act(async () => {
      await Promise.all(fetchMock.mock.results.map((result) => result.value as unknown));
    });
    expect(screen.queryByRole('button', { name: /to review/ })).not.toBeInTheDocument();
  });

  it('shows the reference when adding fails, and stays usable', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 3, answered: 3, current: null })),
      'POST /api/v1/study/sessions/s1/finish': json(finishedWithMissed),
      ...storedMissed,
      '/api/v1/questions/q1/review': json(removedReview),
      '/api/v1/questions/q2/review': json(enrolledReview),
      '/api/v1/questions/q3/review': json(enrolledReview),
      'PUT /api/v1/questions/q1/review': json(
        { status: 500, traceId: 'abcdef0123456789abcdef0123456789' },
        500,
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.addMissed(1) }));

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.reference('abcdef'));
    expect(screen.getByRole('button', { name: m.addMissed(1) })).toBeInTheDocument();
  });
});

describe('Quiz: Ask AI', () => {
  it('offers a hint before answering: no right answer, and the stored question is not loaded', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    const hint = await screen.findByRole('button', { name: a.hintCopy });
    expect(hint).toHaveAccessibleDescription(a.hintCopyHint);
    await user.click(hint);

    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toContain('give me a hint'),
    );
    const prompt = await navigator.clipboard.readText();
    expect(prompt).toContain("Don't tell me which option is right");
    expect(prompt).toContain('Question:\nWhich runs containers serverless?');
    expect(prompt).toContain('Options:\nA. GKE\nB. Cloud Run');
    expect(prompt).not.toContain(a.prompt.right);
    expect(screen.getByText(a.copied)).toBeInTheDocument();
    // The stored question carries the right answers: not fetched before the answer.
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/v1/questions/'))).toBe(
      false,
    );
  });

  it('offers a hint on a card before Reveal, without its answer', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: a.hintCopy }));

    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(
        [
          "Help me understand this question before I answer it: explain what it asks and the concepts behind it, and give me a hint. Don't give me the answer.",
          'Question:\nWhat is IAM?',
        ].join('\n\n'),
      ),
    );
  });

  it('offers the prompt only once checked, with my choice, the right answer and the topic', async () => {
    // The stored question (for the topic) arrives only after the click: the copy waits for it.
    let stored: (response: Response) => void = () => undefined;
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'WRONG',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: 'No cluster to run.',
        session: view({ answered: 1, current: card }),
      }),
      '/api/v1/questions/q1': () => new Promise<Response>((resolve) => (stored = resolve)),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await navigator.clipboard.writeText('before');

    await user.click(await screen.findByRole('radio', { name: 'GKE' }));
    // Before Check it would give the answer away: only the hint is offered.
    expect(screen.queryByRole('button', { name: a.copy })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: a.hintCopy })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: m.check }));
    // Focus still goes to Next, the main way on.
    expect(await screen.findByRole('button', { name: m.next })).toHaveFocus();
    expect(screen.queryByRole('button', { name: a.hintCopy })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: a.copy }));
    expect(await navigator.clipboard.readText()).toBe('before');
    stored(Response.json(questionView({ id: 'q1', type: 'SINGLE_CHOICE' })));

    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toContain(
        'Topic: Languages › Java › Collections',
      ),
    );
    const prompt = await navigator.clipboard.readText();
    expect(prompt).toContain('Question:\nWhich runs containers serverless?');
    expect(prompt).toContain('A. GKE (my choice)\nB. Cloud Run (right answer)');
    expect(prompt).toContain('No cluster to run.');
    expect(screen.getByText(a.copied)).toBeInTheDocument();
  });

  it('shares at once on a phone, without the topic if the question has not loaded yet', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
      // Never arrives.
      '/api/v1/questions/q2': () => new Promise<Response>(() => undefined),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    try {
      await user.click(await screen.findByRole('button', { name: m.reveal }));
      await user.click(screen.getByRole('button', { name: a.share }));

      expect(share).toHaveBeenCalledOnce();
      const text = share.mock.calls[0]?.[0].text ?? '';
      expect(text).toContain('What is IAM?');
      expect(text).not.toContain('Topic:');
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('offers it on a revealed card, without its topic if the question cannot load', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
      '/api/v1/questions/q2': () => Response.json({ status: 500 }, { status: 500 }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.reveal }));
    expect(screen.queryByRole('button', { name: a.hintCopy })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: a.copy }));

    expect(await navigator.clipboard.readText()).toBe(
      [
        'Explain this question and its answer to me.',
        'Question:\nWhat is IAM?',
        'Answer:\nAccess control.',
        'Explanation from my notes:\nWho can do what.',
      ].join('\n\n'),
    );
  });

  it('offers it for each missed question in the results, built from the stored question', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 3, answered: 3, current: null })),
      'POST /api/v1/study/sessions/s1/finish': json(finishedWithMissed),
      ...storedMissed,
      '/api/v1/questions/q1/review': json(enrolledReview),
      '/api/v1/questions/q2/review': json(enrolledReview),
      '/api/v1/questions/q3/review': json(enrolledReview),
      '/api/v1/questions/q2': json(
        questionView({ id: 'q2', promptMd: 'What is IAM?', answerMd: 'Access control.' }),
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await screen.findByRole('heading', { name: m.missedTitle });
    const buttons = screen.getAllByRole('button', { name: a.copy });
    expect(buttons).toHaveLength(3);
    // Each says which question it copies.
    expect(buttons[1]).toHaveAccessibleDescription(`${a.copyHint} What is IAM?`);

    await user.click(buttons[1] as HTMLElement);

    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toContain('Answer:\nAccess control.'),
    );
    expect(await navigator.clipboard.readText()).toContain(
      'Topic: Languages › Java › Collections\n\nQuestion:\nWhat is IAM?',
    );
  });
});

describe('Quiz', () => {
  it('grades a choice at once, shows the right answer, then reveals and self-grades a card', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'WRONG',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: 'No cluster to run.',
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    expect(await screen.findByText('Which runs containers serverless?')).toBeInTheDocument();
    expect(screen.getByText(m.progress(1, 2))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.check })).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: 'GKE' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    expect(await screen.findByText(m.wrong, { selector: 'p.font-semibold' })).toBeInTheDocument();
    expect(screen.getByText('No cluster to run.')).toBeInTheDocument();
    expect(screen.getByText(m.rightAnswer)).toBeInTheDocument();
    expect(screen.getByText(m.yourChoice)).toBeInTheDocument();
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/answers')).toEqual({
      questionId: 'q1',
      selectedOptionIds: ['o1'],
    });
    expect(screen.getByRole('button', { name: m.next })).toHaveFocus();
    // The outcome is read with the focused Next button.
    expect(screen.getByRole('button', { name: m.next })).toHaveAccessibleDescription(
      new RegExp(m.wrong),
    );
    expect(screen.getByRole('button', { name: m.next })).toHaveAccessibleDescription(
      /No cluster to run/,
    );

    passNextGuard();
    await user.click(screen.getByRole('button', { name: m.next }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('What is IAM?').closest('[tabindex="-1"]')).toHaveFocus(),
    );
    expect(screen.queryByText('Access control.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: m.reveal }));
    expect(screen.getByText('Access control.')).toBeInTheDocument();
    expect(screen.getByText('Who can do what.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: m.grades.GOT_IT })).toHaveFocus(),
    );
  });

  it('says Checking while a slow answer is sent, and sends it once', async () => {
    let answered: (response: Response) => void = () => {};
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': () =>
        new Promise<Response>((resolve) => (answered = resolve)),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('radio', { name: 'GKE' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    const checking = await screen.findByRole('button', { name: m.checking });
    expect(checking).toHaveAttribute('aria-busy', 'true');
    // Sending, Check stays pressed down: no shadow, no hover lift.
    expect(checking).toHaveClass('shadow-none', 'translate-x-[2px]', 'translate-y-[2px]');
    expect(checking).not.toHaveClass('shadow-pop', 'enabled:hover:-translate-y-px');
    expect(screen.getByRole('radio', { name: 'GKE' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Cloud Run' })).toBeDisabled();
    await user.click(checking);
    await user.keyboard('{Enter}');
    expect(answerCalls(fetchMock)).toHaveLength(1);

    await act(async () => {
      answered(
        Response.json({
          outcome: 'WRONG',
          correctOptionIds: ['o2'],
          answerMd: null,
          explanationMd: null,
          session: view({ answered: 1, current: card }),
        }),
      );
    });
    expect(await screen.findByText(m.rightAnswer)).toBeInTheDocument();
  });

  it('keeps the feedback when a click meant for Check lands on Next as it appears', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'WRONG',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('radio', { name: 'GKE' }));
    frozenAt = performance.now();
    await user.click(screen.getByRole('button', { name: m.check }));
    // The impatient second click arrives just after the answer did.
    await user.click(await screen.findByRole('button', { name: m.next }));
    expect(screen.getByText(m.rightAnswer)).toBeInTheDocument();
    expect(screen.queryByText('What is IAM?')).not.toBeInTheDocument();

    passNextGuard();
    await user.click(screen.getByRole('button', { name: m.next }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
  });

  it('shows the grades as sending while a slow self-grade is sent, and sends it once', async () => {
    let answered: (response: Response) => void = () => {};
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ current: card })),
      'POST /api/v1/study/sessions/s1/answers': () =>
        new Promise<Response>((resolve) => (answered = resolve)),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.reveal }));
    await user.click(screen.getByRole('button', { name: m.grades.GOT_IT }));
    for (const grade of ['GOT_IT', 'PARTIAL', 'MISSED'] as const) {
      expect(screen.getByRole('button', { name: m.grades[grade] })).toHaveAttribute(
        'aria-busy',
        'true',
      );
    }
    await user.click(screen.getByRole('button', { name: m.grades.PARTIAL }));
    await user.keyboard('2');
    expect(answerCalls(fetchMock)).toHaveLength(1);

    await act(async () => {
      answered(
        Response.json({
          outcome: 'CORRECT',
          correctOptionIds: [],
          answerMd: 'Access control.',
          explanationMd: null,
          session: view({ answered: 1, current: single }),
        }),
      );
    });
    expect(await screen.findByText('Which runs containers serverless?')).toBeInTheDocument();
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/answers')).toEqual({
      questionId: 'q2',
      grade: 'GOT_IT',
    });
  });

  it('moves on after a self-grade that is not the last question', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ current: card })),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: [],
        answerMd: 'Access control.',
        explanationMd: null,
        session: view({ answered: 1, current: single }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.reveal }));
    await user.click(screen.getByRole('button', { name: m.grades.GOT_IT }));
    expect(await screen.findByText('Which runs containers serverless?')).toBeInTheDocument();
  });

  it('jumps to where the quiz really is after answering in another tab', async () => {
    let calls = 0;
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': () => {
        calls++;
        return Response.json(calls === 1 ? view({}) : view({ answered: 1, current: card }));
      },
      'POST /api/v1/study/sessions/s1/answers': () =>
        Response.json(
          { status: 409, detail: 'Not the current question.' },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('radio', { name: 'GKE' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers no retry when nothing was missed', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 2, current: null })),
      'POST /api/v1/study/sessions/s1/finish': json({
        total: 2,
        answered: 2,
        correct: 2,
        partial: 0,
        wrong: 0,
        missedQuestionIds: [],
        missed: [],
      }),
    });
    localStorage.setItem('quode.quiz.current', 'other');
    renderAt('/quiz/s1');

    expect(await screen.findByText(m.score(2, 2))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    // Nothing partly or missed: no breakdown line at all.
    expect(screen.queryByText(/partly|missed/)).not.toBeInTheDocument();
    // Another quiz stays the one to continue.
    expect(localStorage.getItem('quode.quiz.current')).toBe('other');
  });

  it('sends a self-grade and shows the results with Retry missed', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'PARTIAL',
        correctOptionIds: [],
        answerMd: 'Access control.',
        explanationMd: null,
        session: view({ answered: 2, current: null }),
      }),
      'POST /api/v1/study/sessions/s1/finish': json({
        total: 2,
        answered: 2,
        correct: 1,
        partial: 1,
        wrong: 0,
        missedQuestionIds: ['q2'],
        missed: [{ id: 'q2', promptMd: 'What is IAM?' }],
      }),
      '/api/v1/questions/q2/review': json(enrolledReview),
      'POST /api/v1/study/sessions': json(view({ id: 's2', total: 1, current: card }), 201),
      '/api/v1/study/sessions/s2': json(view({ id: 's2', total: 1, current: card })),
    });
    const user = userEvent.setup();
    const router = renderAt('/quiz/s1');

    await user.click(await screen.findByRole('button', { name: m.reveal }));
    await user.click(screen.getByRole('button', { name: m.grades.PARTIAL }));
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/answers')).toEqual({
      questionId: 'q2',
      grade: 'PARTIAL',
    });

    expect(await screen.findByRole('heading', { name: m.doneTitle })).toBeInTheDocument();
    expect(screen.getByText(m.score(1, 2))).toBeInTheDocument();
    expect(screen.getByText(m.breakdown(1, 0))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: m.missedTitle })).toBeInTheDocument();
    expect(screen.getByText('What is IAM?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: m.retryMissed(1) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/quiz/s2'));
    expect(bodyOf(fetchMock, '/api/v1/study/sessions')).toEqual({
      kind: 'ADHOC',
      questionIds: ['q2'],
    });
  });

  it('resumes at the question the server says, after a reload', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
    });
    renderAt('/quiz/s1');
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    expect(screen.getByText(m.progress(2, 2))).toBeInTheDocument();
  });

  it('marks every right option of a multiple-choice question', async () => {
    const multiple: QuestionCard = {
      ...single,
      id: 'q3',
      type: 'MULTIPLE_CHOICE',
      options: [
        { id: 'a', textMd: 'Cloud SQL' },
        { id: 'b', textMd: 'Compute Engine' },
        { id: 'c', textMd: 'Spanner' },
      ],
    };
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 1, current: multiple })),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: ['a', 'c'],
        answerMd: null,
        explanationMd: null,
        session: view({ total: 1, answered: 1, current: null }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    expect(await screen.findByText(m.chooseAll)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Cloud SQL' }));
    await user.click(screen.getByRole('checkbox', { name: 'Spanner' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    expect(await screen.findByText(m.correct, { selector: 'p.font-semibold' })).toBeInTheDocument();
    expect(screen.getAllByText(m.rightAnswer)).toHaveLength(2);
    expect(screen.getByRole('button', { name: m.results })).toBeInTheDocument();
  });
});

describe('Quiz layout', () => {
  it('lets open options answer the mouse, and pops the right one once answered', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'WRONG',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    const gke = (await screen.findByRole('radio', { name: 'GKE' })).closest('label');
    // Hover and press styles apply only while the option's input is enabled.
    expect(gke).toHaveClass(
      'has-[input:enabled]:cursor-pointer',
      'has-[input:enabled]:hover:border-outline',
    );
    expect(screen.getByRole('article')).toHaveClass('animate-enter');

    await user.click(screen.getByRole('radio', { name: 'GKE' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    await screen.findByText(m.rightAnswer);
    expect(screen.getByRole('radio', { name: /Cloud Run/ }).closest('label')).toHaveClass(
      'animate-pop',
    );
    expect(gke).not.toHaveClass('animate-pop');
    expect(screen.getByText(m.wrong, { selector: 'p' })).toHaveClass('animate-reveal');
    // Next is the screen's primary action: shadow-pop, pressed flat.
    expect(screen.getByRole('button', { name: m.next })).toHaveClass(
      'shadow-pop',
      'animate-reveal',
      'enabled:active:shadow-none',
    );
  });

  it('gives Reveal and the grades a quiet hover and press, and reveals the answer', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ current: card })),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    const reveal = await screen.findByRole('button', { name: m.reveal });
    expect(reveal).toHaveClass('hover:bg-surface', 'active:translate-y-[2px]');
    expect(reveal).not.toHaveClass('shadow-pop');
    await user.click(reveal);
    expect(screen.getByRole('button', { name: m.grades.GOT_IT })).toHaveClass('hover:bg-surface');
    expect(screen.getByText('Access control.').closest('.animate-reveal')).not.toBeNull();
  });

  it('keeps Check, then the outcome and Next, in the bar pinned to the bottom', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    const check = await screen.findByRole('button', { name: m.check });
    const bar = check.closest('.sticky');
    expect(bar).not.toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Cloud Run' }));
    await user.click(check);
    const next = await screen.findByRole('button', { name: m.next });
    expect(next.closest('.sticky')).toBe(bar);
    expect(within(bar as HTMLElement).getByText(m.correct)).toBeInTheDocument();
  });

  it('scrolls what Check and Reveal show into view above the bar', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'WRONG',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: 'No cluster to run.',
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('radio', { name: 'GKE' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    await screen.findByText('No cluster to run.');
    expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' });
    expect(scroll.mock.contexts.at(-1)).toContainElement(screen.getByText('No cluster to run.'));

    passNextGuard();
    await user.click(screen.getByRole('button', { name: m.next }));
    await user.click(await screen.findByRole('button', { name: m.reveal }));
    expect(scroll.mock.contexts.at(-1)).toContainElement(screen.getByText('Access control.'));
  });

  it('scrolls the marked options into view when there is no explanation', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');

    await user.click(await screen.findByRole('radio', { name: 'Cloud Run' }));
    await user.click(screen.getByRole('button', { name: m.check }));
    await screen.findByRole('button', { name: m.next });
    expect(scroll.mock.contexts.at(-1)).toBe(screen.getByRole('group', { name: m.chooseOne }));
  });

  it('fills the progress bar with the answered questions', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ total: 4, answered: 1 })),
    });
    renderAt('/quiz/s1');

    await screen.findByText('Which runs containers serverless?');
    const fill = document.querySelector<HTMLElement>('[data-progress]');
    expect(fill?.style.width).toBe('25%');
  });

  it('sets a long question in regular weight, a short one as usual', async () => {
    const long = 'You run a service. '.repeat(15) + 'What should you do?';
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({ current: { ...single, promptMd: long } })),
      '/api/v1/study/sessions/s2': json(view({ id: 's2' })),
    });
    const router = renderAt('/quiz/s1');
    const prompt = await screen.findByText(long);
    expect(prompt.closest('.type-question')).toHaveClass('long-prompt');

    await act(() => router.navigate('/quiz/s2'));
    const short = await screen.findByText('Which runs containers serverless?');
    expect(short.closest('.type-question')).not.toHaveClass('long-prompt');
  });
});

// A second root and counts, for choosing several topics.
const tree = [
  { id: 'lang', parentId: null, name: 'Languages', questionCount: 30 },
  { id: 'java', parentId: 'lang', name: 'Java', questionCount: 20 },
  { id: 'coll', parentId: 'java', name: 'Collections', questionCount: 8 },
  { id: 'cloud', parentId: null, name: 'Cloud', questionCount: 12 },
  { id: 'sec', parentId: 'cloud', name: 'Sécurité', questionCount: 5 },
];

const option = (name: string, count: number) =>
  screen.getByRole('checkbox', { name: `${name} ${q.questions(count)}` });

/** Opens the topic sheet, ticks the named topics and closes it with Done. */
async function pickTopics(user: ReturnType<typeof userEvent.setup>, ...names: [string, number][]) {
  const open = await screen.findByRole('button', { name: /topics$/i });
  await waitFor(() => expect(open).toBeEnabled());
  await user.click(open);
  for (const [name, count] of names) {
    await user.click(option(name, count));
  }
  await user.click(screen.getByRole('button', { name: q.done(names.length) }));
}

describe('Quizzes tab', () => {
  it('starts a quiz on a topic with count, mode and shuffle', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(topics),
      'POST /api/v1/study/sessions': json(view({ id: 's9' }), 201),
      '/api/v1/study/sessions/s9': json(view({ id: 's9' })),
    });
    const user = userEvent.setup();
    const router = renderAt('/quizzes');

    const start = await screen.findByRole('button', { name: q.start });
    expect(start).toBeDisabled();
    // Says why it can't start yet, until a topic is chosen.
    expect(start).toHaveAccessibleDescription(q.chooseTopicFirst);
    await pickTopics(user, ['Java', 0]);
    expect(screen.queryByText(q.chooseTopicFirst)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: q.counts['10'] }));
    await user.click(screen.getByRole('radio', { name: q.modes.MISSED }));
    await user.click(screen.getByRole('checkbox', { name: q.shuffle }));
    await user.click(start);

    await waitFor(() => expect(router.state.location.pathname).toBe('/quiz/s9'));
    expect(bodyOf(fetchMock, '/api/v1/study/sessions')).toEqual({
      kind: 'ADHOC',
      topicIds: ['java'],
      mode: 'MISSED',
      shuffle: false,
      count: 10,
    });
    expect(localStorage.getItem('quode.quiz.current')).toBe('s9');
  });

  it('starts one quiz on several topics, shown as chips with their size', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(tree),
      'POST /api/v1/study/sessions': json(view({ id: 's9' }), 201),
      '/api/v1/study/sessions/s9': json(view({ id: 's9' })),
    });
    const user = userEvent.setup();
    renderAt('/quizzes');

    await pickTopics(user, ['Java', 20], ['Cloud', 12]);

    const topicsGroup = screen.getByRole('group', { name: q.topics });
    expect(
      within(topicsGroup)
        .getAllByRole('button', { name: /^Remove/ })
        .map((chip) => chip.textContent),
    ).toEqual(['Cloud', 'Languages › Java']);
    // Topics may share questions (and hold drafts), so the sum is an upper bound.
    expect(within(topicsGroup).getByText(q.choiceSize(32))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: q.start }));
    await waitFor(() =>
      expect(bodyOf(fetchMock, '/api/v1/study/sessions')).toMatchObject({
        topicIds: ['cloud', 'java'],
      }),
    );
  });

  it('includes the sub-topics of a ticked topic and sends only that topic', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(tree),
      'POST /api/v1/study/sessions': json(view({ id: 's9' }), 201),
      '/api/v1/study/sessions/s9': json(view({ id: 's9' })),
    });
    const user = userEvent.setup();
    renderAt('/quizzes');

    const open = await screen.findByRole('button', { name: q.chooseTopics });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    await user.click(option('Collections', 8));
    await user.click(option('Languages', 30));
    // Ticking the parent takes over the child already chosen; the child shows as included.
    expect(option('Collections', 8)).toBeChecked();
    expect(option('Collections', 8)).toBeDisabled();
    expect(option('Collections', 8)).toHaveAccessibleDescription(q.includedWith('Languages'));
    expect(option('Java', 20)).toBeDisabled();
    // Unticking the parent frees its sub-topics; the child it took over stays unchosen.
    await user.click(option('Languages', 30));
    expect(option('Java', 20)).toBeEnabled();
    expect(option('Collections', 8)).toBeEnabled();
    expect(option('Collections', 8)).not.toBeChecked();
    expect(screen.getByRole('button', { name: q.done(0) })).toBeInTheDocument();
    await user.click(option('Languages', 30));
    await user.click(screen.getByRole('button', { name: q.done(1) }));

    expect(screen.getByText(q.choiceSize(30))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: q.start }));
    await waitFor(() =>
      expect(bodyOf(fetchMock, '/api/v1/study/sessions')).toMatchObject({ topicIds: ['lang'] }),
    );
  });

  it('finds topics by name or path, ignoring case and accents', async () => {
    mockApi({ '/api/me': me(), '/api/v1/topics': Response.json(tree) });
    const user = userEvent.setup();
    renderAt('/quizzes');

    const open = await screen.findByRole('button', { name: q.chooseTopics });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const search = screen.getByRole('searchbox', { name: q.searchTopics });
    // The sheet opens on the search field.
    expect(search).toHaveFocus();
    await user.type(search, 'SECU');
    const list = screen.getByRole('list', { name: q.topics });
    expect(within(list).getAllByRole('checkbox')).toHaveLength(1);
    // A result shows where it sits.
    expect(option('Sécurité', 5)).toHaveAccessibleDescription('Cloud');

    await user.clear(search);
    await user.type(search, 'cloud');
    // A path match brings the sub-topics along.
    expect(within(list).getAllByRole('checkbox')).toHaveLength(2);

    await user.clear(search);
    // The live region is there before it has anything to say, so the message gets announced.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await user.type(search, 'rust');
    expect(screen.getByRole('status')).toHaveTextContent(q.noMatch('rust'));
  });

  it('removes a topic from its chip and clears the choice from the sheet', async () => {
    mockApi({ '/api/me': me(), '/api/v1/topics': Response.json(tree) });
    const user = userEvent.setup();
    renderAt('/quizzes');

    await pickTopics(user, ['Java', 20], ['Cloud', 12]);
    await user.click(screen.getByRole('button', { name: q.removeTopic('Cloud') }));
    expect(screen.queryByRole('button', { name: q.removeTopic('Cloud') })).not.toBeInTheDocument();
    expect(screen.getByText(q.choiceSize(20))).toBeInTheDocument();
    // Focus doesn't drop to the page when its chip goes.
    expect(screen.getByRole('button', { name: q.changeTopics })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: q.changeTopics }));
    await user.click(screen.getByRole('button', { name: q.clear }));
    // Clear goes away with the choice; focus stays in the sheet.
    expect(screen.getByRole('searchbox', { name: q.searchTopics })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: q.done(0) }));
    expect(screen.getByRole('button', { name: q.start })).toBeDisabled();
    expect(screen.getByRole('button', { name: q.chooseTopics })).toBeInTheDocument();
  });

  it('leaves out the count for All', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(topics),
      'POST /api/v1/study/sessions': json(view({ id: 's9' }), 201),
      '/api/v1/study/sessions/s9': json(view({ id: 's9' })),
    });
    const user = userEvent.setup();
    renderAt('/quizzes');

    await pickTopics(user, ['Java', 0]);
    await user.click(
      within(screen.getByRole('group', { name: q.count })).getByRole('radio', {
        name: q.counts.all,
      }),
    );
    await user.click(screen.getByRole('button', { name: q.start }));
    await waitFor(() =>
      expect(bodyOf(fetchMock, '/api/v1/study/sessions')).toEqual({
        kind: 'ADHOC',
        topicIds: ['java'],
        mode: 'ALL',
        shuffle: true,
      }),
    );
  });

  it('hides Continue when the remembered quiz is finished', async () => {
    localStorage.setItem('quode.quiz.current', 's1');
    mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(topics),
      '/api/v1/study/sessions/s1': json(view({ answered: 2, current: null })),
    });
    renderAt('/quizzes');
    // The topics button waits for the topics.
    await waitFor(() => expect(screen.getByRole('button', { name: q.chooseTopics })).toBeEnabled());
    expect(screen.queryByRole('link', { name: new RegExp(q.continue) })).not.toBeInTheDocument();
  });

  it('asks for topics first when there are none', async () => {
    mockApi({ '/api/me': me(), '/api/v1/topics': Response.json([]) });
    renderAt('/quizzes');
    expect(await screen.findByText(q.noTopics)).toBeInTheDocument();
  });

  it('offers to continue an unfinished quiz and preselects a topic from the Library', async () => {
    localStorage.setItem('quode.quiz.current', 's1');
    mockApi({
      '/api/me': me(),
      '/api/v1/topics': Response.json(topics),
      '/api/v1/study/sessions/s1': json(view({ answered: 1, current: card })),
    });
    renderAt('/quizzes?topicId=coll');

    expect(await screen.findByRole('link', { name: new RegExp(q.continue) })).toHaveAttribute(
      'href',
      '/quiz/s1',
    );
    expect(screen.getByText(q.continueHint(1, 2))).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: q.removeTopic('Languages › Java › Collections') }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: q.start })).toBeEnabled();
  });

  it('ignores a preselected topic that is not mine', async () => {
    mockApi({ '/api/me': me(), '/api/v1/topics': Response.json(topics) });
    renderAt('/quizzes?topicId=gone');
    // The topics button waits for the topics.
    await waitFor(() => expect(screen.getByRole('button', { name: q.chooseTopics })).toBeEnabled());
    expect(screen.getByRole('button', { name: q.start })).toBeDisabled();
  });
});

describe('Quiz navigator (#124)', () => {
  const answeredSingle = (outcome: string) =>
    view({
      total: 3,
      answered: 2,
      correct: outcome === 'CORRECT' ? 1 : 0,
      wrong: outcome === 'WRONG' ? 1 : 0,
      partial: 1,
      position: 0,
      states: [outcome, 'PARTIAL', 'SKIPPED'],
      current: single,
      currentAnswer: {
        outcome,
        selectedOptionIds: ['o1'],
        grade: null,
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: 'No cluster.',
      },
    });

  it('shows right, partly, missed and left beside the progress', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(
        view({
          total: 5,
          answered: 3,
          correct: 1,
          partial: 1,
          wrong: 1,
          states: ['CORRECT', 'PARTIAL', 'WRONG', 'UNANSWERED', 'UNANSWERED'],
        }),
      ),
    });
    renderAt('/quiz/s1');
    expect(await screen.findByText(m.stats.correct(1))).toBeInTheDocument();
    expect(screen.getByText(m.stats.partial(1))).toBeInTheDocument();
    expect(screen.getByText(m.stats.wrong(1))).toBeInTheDocument();
    expect(screen.getByText(m.stats.left(2))).toBeInTheDocument();
    expect(screen.getByText(m.progress(4, 5))).toBeInTheDocument();
  });

  it('skips to the next unanswered question and comes back to it later', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'PUT /api/v1/study/sessions/s1/position': json(
        view({ position: 1, current: card, states: ['SKIPPED', 'UNANSWERED'] }),
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    await user.click(screen.getByRole('button', { name: m.skip }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/position')).toEqual({ position: 1 });
    expect(answerCalls(fetchMock)).toHaveLength(0);
    expect(screen.getByText(m.progress(2, 2))).toBeInTheDocument();
  });

  it('offers no Skip when this is the only question left', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(
        view({ answered: 1, position: 1, current: card, states: ['CORRECT', 'UNANSWERED'] }),
      ),
    });
    renderAt('/quiz/s1');
    await screen.findByText('What is IAM?');
    expect(screen.getByRole('button', { name: m.skip })).toBeDisabled();
  });

  it('lists every question with its state and goes to the one tapped', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(
        view({
          total: 3,
          answered: 1,
          position: 2,
          current: card,
          states: ['WRONG', 'SKIPPED', 'UNANSWERED'],
        }),
      ),
      'PUT /api/v1/study/sessions/s1/position': json(answeredSingle('WRONG')),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('What is IAM?');
    await user.click(screen.getByRole('button', { name: m.questions }));
    const sheet = await screen.findByRole('dialog', { name: m.questionsLong });
    expect(
      within(sheet).getByRole('button', { name: m.goTo(2, m.states.SKIPPED) }),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole('button', { name: `${m.goTo(3, m.states.UNANSWERED)}, ${m.here}` }),
    ).toHaveAttribute('aria-current', 'step');

    await user.click(within(sheet).getByRole('button', { name: m.goTo(1, m.states.WRONG) }));
    expect(await screen.findByText('Which runs containers serverless?')).toBeInTheDocument();
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/position')).toEqual({ position: 0 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows an answered question read-only with its feedback, never to be answered again', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(answeredSingle('WRONG')),
      '/api/v1/questions/q1': json(questionView({ id: 'q1' })),
      'PUT /api/v1/study/sessions/s1/position': json(
        view({
          total: 3,
          answered: 2,
          position: 2,
          current: card,
          states: ['WRONG', 'PARTIAL', 'SKIPPED'],
        }),
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    expect(screen.getByText(m.wrong)).toBeInTheDocument();
    expect(screen.getByText(m.locked)).toBeInTheDocument();
    // Answered already: Ask AI explains, it doesn't hint.
    expect(screen.getByRole('button', { name: a.copy })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.hintCopy })).not.toBeInTheDocument();
    expect(screen.getByText('No cluster.')).toBeInTheDocument();
    expect(screen.getByText(m.yourChoice)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.check })).not.toBeInTheDocument();
    for (const option of screen.getAllByRole('radio')) {
      expect(option).toBeDisabled();
    }
    await user.keyboard('b');
    expect(answerCalls(fetchMock)).toHaveLength(0);

    // Next goes on to the next unanswered question.
    await user.click(screen.getByRole('button', { name: m.next }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    expect(bodyOf(fetchMock, '/api/v1/study/sessions/s1/position')).toEqual({ position: 2 });
  });

  it('shows a self-grade given earlier, and the grade keys send nothing', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/questions/q2': json(questionView({ id: 'q2' })),
      '/api/v1/study/sessions/s1': json(
        view({
          answered: 1,
          partial: 1,
          position: 1,
          current: card,
          states: ['UNANSWERED', 'PARTIAL'],
          currentAnswer: {
            outcome: 'PARTIAL',
            selectedOptionIds: [],
            grade: 'PARTIAL',
            correctOptionIds: [],
            answerMd: 'Access control.',
            explanationMd: null,
          },
        }),
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    expect(await screen.findByText(m.yourGrade(m.grades.PARTIAL))).toBeInTheDocument();
    expect(screen.getByText('Access control.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.grades.GOT_IT })).not.toBeInTheDocument();
    await user.keyboard('1');
    expect(answerCalls(fetchMock)).toHaveLength(0);
  });

  it('sends no keys to the card behind the open list', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    await user.click(screen.getByRole('button', { name: m.questions }));
    const sheet = await screen.findByRole('dialog');
    // Opens on where you are.
    expect(within(sheet).getByRole('button', { current: 'step' })).toHaveFocus();
    await user.click(within(sheet).getByRole('checkbox'));
    await user.keyboard('b{Enter}');
    expect(answerCalls(fetchMock)).toHaveLength(0);
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/position'))).toBe(false);
  });

  it('keeps the counter on the answered question until Next', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, correct: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    expect(screen.getByText(m.progress(1, 2))).toBeInTheDocument();
    await user.click(screen.getByLabelText('Cloud Run'));
    await user.click(screen.getByRole('button', { name: m.check }));
    expect(await screen.findByText(m.correct)).toBeInTheDocument();
    expect(screen.getByText(m.progress(1, 2))).toBeInTheDocument();
    expect(screen.getByText(m.stats.correct(1))).toBeInTheDocument();
    passNextGuard();
    await user.click(screen.getByRole('button', { name: m.next }));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
    expect(screen.getByText(m.progress(2, 2))).toBeInTheDocument();
  });

  it('goes on with Enter from an answered question, and to the results when all are answered', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/questions/q1': json(questionView({ id: 'q1' })),
      '/api/v1/study/sessions/s1': json(
        view({
          total: 2,
          answered: 2,
          correct: 0,
          wrong: 2,
          position: 0,
          states: ['WRONG', 'WRONG'],
          current: single,
          currentAnswer: {
            outcome: 'WRONG',
            selectedOptionIds: ['o1'],
            grade: null,
            correctOptionIds: ['o2'],
            answerMd: null,
            explanationMd: null,
          },
        }),
      ),
      'POST /api/v1/study/sessions/s1/finish': json({
        total: 2,
        answered: 2,
        correct: 0,
        partial: 0,
        wrong: 2,
        missedQuestionIds: [],
        missed: [],
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText(m.locked);
    expect(screen.getByRole('button', { name: m.results })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(m.score(0, 2))).toBeInTheDocument();
  });

  it('finishes a review now from the list, back to Today', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/review/today': json({
        due: 0,
        moreDue: 0,
        newWaiting: 0,
        moreNew: 0,
        doneToday: 1,
        newToday: 0,
        nextDueAt: null,
        sessionId: null,
      }),
      '/api/v1/study/sessions/s1': json(
        view({
          kind: 'REVIEW',
          answered: 1,
          position: 1,
          current: card,
          states: ['CORRECT', 'UNANSWERED'],
        }),
      ),
      'POST /api/v1/study/sessions/s1/finish': json({
        total: 2,
        answered: 1,
        correct: 1,
        partial: 0,
        wrong: 0,
        missedQuestionIds: [],
        missed: [],
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('What is IAM?');
    await user.click(screen.getByRole('button', { name: m.questions }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: m.finishNow }),
    );
    expect(await screen.findByText(messages.review.doneTitle)).toBeInTheDocument();
  });

  it('drops a failed Skip error once you answer, and it stays gone after Next', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'PUT /api/v1/study/sessions/s1/position': json({ title: 'Down', status: 503 }, 503),
      'POST /api/v1/study/sessions/s1/answers': json({
        outcome: 'CORRECT',
        correctOptionIds: ['o2'],
        answerMd: null,
        explanationMd: null,
        session: view({ answered: 1, correct: 1, current: card }),
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    await user.click(screen.getByRole('button', { name: m.skip }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Cloud Run'));
    await user.click(screen.getByRole('button', { name: m.check }));
    await screen.findByText(m.correct);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    passNextGuard();
    await user.click(screen.getByRole('button', { name: m.next }));
    await screen.findByText('What is IAM?');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('holds Skip while an answer is sent, and the answer while a Skip is sent', async () => {
    let moved: (response: Response) => void = () => {};
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(view({})),
      'PUT /api/v1/study/sessions/s1/position': () =>
        new Promise<Response>((resolve) => {
          moved = resolve;
        }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    await user.click(screen.getByLabelText('Cloud Run'));
    await user.click(screen.getByRole('button', { name: m.skip }));
    await user.click(screen.getByRole('button', { name: m.check }));
    await user.keyboard('{Enter}');
    expect(answerCalls(fetchMock)).toHaveLength(0);
    act(() => moved(Response.json(view({ position: 1, current: card }))));
    expect(await screen.findByText('What is IAM?')).toBeInTheDocument();
  });

  it('says so when the filter leaves nothing to answer', async () => {
    mockApi({
      '/api/me': me(),
      '/api/v1/questions/q1': json(questionView({ id: 'q1' })),
      '/api/v1/study/sessions/s1': json(
        view({
          answered: 2,
          position: 0,
          states: ['CORRECT', 'CORRECT'],
          currentAnswer: {
            outcome: 'CORRECT',
            selectedOptionIds: ['o2'],
            grade: null,
            correctOptionIds: ['o2'],
            answerMd: null,
            explanationMd: null,
          },
        }),
      ),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText(m.locked);
    await user.click(screen.getByRole('button', { name: m.questions }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('checkbox', { name: m.onlyOpen }));
    expect(within(sheet).getByText(m.allAnswered)).toBeInTheDocument();
    expect(within(sheet).queryByRole('list')).not.toBeInTheDocument();
  });

  it('finishes now from the list, with the unanswered ones left out', async () => {
    const fetchMock = mockApi({
      '/api/me': me(),
      '/api/v1/study/sessions/s1': json(
        view({
          total: 3,
          answered: 1,
          correct: 1,
          position: 1,
          states: ['CORRECT', 'UNANSWERED', 'UNANSWERED'],
        }),
      ),
      'POST /api/v1/study/sessions/s1/finish': json({
        total: 3,
        answered: 1,
        correct: 1,
        partial: 0,
        wrong: 0,
        missedQuestionIds: [],
        missed: [],
      }),
    });
    const user = userEvent.setup();
    renderAt('/quiz/s1');
    await screen.findByText('Which runs containers serverless?');
    await user.click(screen.getByRole('button', { name: m.questions }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(m.finishNowHint(2))).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: m.finishNow }));
    expect(await screen.findByText(m.score(1, 3))).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/finish'))).toBe(true);
  });
});
