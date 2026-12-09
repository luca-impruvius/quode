import type { QuestionView } from '../api/questions';
import type { AnswerResult, QuestionCard } from '../api/study';
import { messages } from '../messages';

const p = messages.askAi.prompt;

/** What a prompt says about a question; options keep the order they were shown in. */
export interface PromptQuestion {
  type: QuestionView['type'];
  promptMd: string;
  options: { id: string; textMd: string; correct: boolean }[];
  answerMd: string | null;
  explanationMd: string | null;
  topicPath: string | null;
}

/** From the question as stored (question screen, Library panel, quiz results). */
export function fromView(q: QuestionView): PromptQuestion {
  return {
    type: q.type,
    promptMd: q.promptMd,
    options: q.options,
    answerMd: q.answerMd,
    explanationMd: q.explanationMd,
    topicPath: (q.topics.find((t) => t.primary) ?? q.topics[0])?.path ?? null,
  };
}

/** Only the prompt: a missed question whose stored copy can't load. */
export function fromPromptOnly(promptMd: string): PromptQuestion {
  return {
    type: 'FLASHCARD',
    promptMd,
    options: [],
    answerMd: null,
    explanationMd: null,
    topicPath: null,
  };
}

/**
 * From a quiz card once checked or revealed: options in the card's order, marked from the answer's
 * result. The stored question, when loaded, adds the topic.
 */
export function fromCard(
  card: QuestionCard,
  result: AnswerResult | null,
  stored: QuestionView | undefined,
): PromptQuestion {
  const correct = new Set(
    result?.correctOptionIds ?? stored?.options.filter((o) => o.correct).map((o) => o.id) ?? [],
  );
  return {
    type: card.type,
    promptMd: card.promptMd,
    options: card.options.map((o) => ({ ...o, correct: correct.has(o.id) })),
    answerMd: result?.answerMd ?? card.answerMd ?? stored?.answerMd ?? null,
    explanationMd: result?.explanationMd ?? card.explanationMd ?? stored?.explanationMd ?? null,
    topicPath: stored ? fromView(stored).topicPath : null,
  };
}

const letter = (i: number) => String.fromCharCode(65 + i);

/**
 * Before answering (#127): what it asks and a hint, never the answer. Only what the card shows
 * before Check or Reveal: the prompt and the options, unmarked; a card's answer stays out.
 */
export function buildHintPrompt(card: QuestionCard): string {
  const choice = card.options.length > 0;
  const parts = [
    choice ? p.introHintChoice : p.introHintCard,
    `${p.question}\n${card.promptMd.trim()}`,
  ];
  if (choice) {
    const lines = card.options.map((o, i) => `${letter(i)}. ${o.textMd.trim()}`);
    const heading = card.type === 'MULTIPLE_CHOICE' ? p.optionsAll : p.options;
    parts.push(`${heading}\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

/** The prompt: a request to explain, then the question as plain Markdown, ready to paste. */
export function buildAiPrompt(q: PromptQuestion, chosen: string[] = []): string {
  const choice = q.options.length > 0;
  const parts: string[] = [choice ? p.introChoice : p.introCard];
  if (q.topicPath) {
    parts.push(p.topic(q.topicPath));
  }
  parts.push(`${p.question}\n${q.promptMd.trim()}`);
  if (choice) {
    const lines = q.options.map((o, i) => {
      const marks = [o.correct ? p.right : '', chosen.includes(o.id) ? p.mine : '']
        .filter((mark) => mark !== '')
        .join(' ');
      return `${letter(i)}. ${o.textMd.trim()}${marks ? ` ${marks}` : ''}`;
    });
    parts.push(`${p.options}\n${lines.join('\n')}`);
  }
  if (q.answerMd?.trim()) {
    parts.push(`${p.answer}\n${q.answerMd.trim()}`);
  }
  if (q.explanationMd?.trim()) {
    parts.push(`${p.explanation}\n${q.explanationMd.trim()}`);
  }
  return parts.join('\n\n');
}
