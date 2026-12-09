import { describe, expect, it } from 'vitest';
import type { QuestionCard } from '../api/study';
import { questionView } from '../test/questionFixtures';
import { buildAiPrompt, fromCard, fromPromptOnly, fromView } from './aiPrompt';

const choice = questionView({
  type: 'SINGLE_CHOICE',
  promptMd: 'Which map is thread-safe?',
  answerMd: null,
  explanationMd: 'It locks per bucket.',
  options: [
    { id: 'o1', textMd: 'HashMap', correct: false },
    { id: 'o2', textMd: 'ConcurrentHashMap', correct: true },
  ],
});

describe('Ask AI prompt', () => {
  it('asks why, with the topic, lettered options, the right one, my choice and the explanation', () => {
    expect(buildAiPrompt(fromView(choice), ['o1'])).toBe(
      [
        'Explain this quiz question to me: why the right answer is right and why the other options are wrong.',
        'Topic: Languages › Java › Collections',
        'Question:\nWhich map is thread-safe?',
        'Options:\nA. HashMap (my choice)\nB. ConcurrentHashMap (right answer)',
        'Explanation from my notes:\nIt locks per bucket.',
      ].join('\n\n'),
    );
  });

  it('gives a card its answer and no options; leaves out what is missing', () => {
    const prompt = buildAiPrompt(fromView(questionView({ topics: [] })));
    expect(prompt).toBe(
      [
        'Explain this question and its answer to me.',
        'Question:\nHow does **HashMap** handle collisions?',
        'Answer:\nEntries are **chained**.',
      ].join('\n\n'),
    );
  });

  it('asks about the prompt alone when that is all there is', () => {
    expect(buildAiPrompt(fromPromptOnly('What is IAM?'))).toBe(
      'Explain this question and its answer to me.\n\nQuestion:\nWhat is IAM?',
    );
  });

  it('marks both choices when I picked the right one', () => {
    expect(buildAiPrompt(fromView(choice), ['o2'])).toContain(
      'B. ConcurrentHashMap (right answer) (my choice)',
    );
  });

  it('takes the primary topic, not the first', () => {
    const q = questionView({
      topics: [
        { id: 'java', name: 'Java', path: 'Languages › Java', primary: false },
        { id: 'coll', name: 'Collections', path: 'Languages › Java › Collections', primary: true },
      ],
    });
    expect(fromView(q).topicPath).toBe('Languages › Java › Collections');
  });

  it('keeps a quiz card in the order shown, marked from the result, with the stored topic', () => {
    const card: QuestionCard = {
      id: 'q1',
      type: 'SINGLE_CHOICE',
      promptMd: 'Which map is thread-safe?',
      options: [
        { id: 'o2', textMd: 'ConcurrentHashMap' },
        { id: 'o1', textMd: 'HashMap' },
      ],
      answerMd: null,
      explanationMd: null,
    };
    const result = {
      answerMd: null,
      correctOptionIds: ['o2'],
      explanationMd: 'From the check.',
      outcome: 'WRONG',
      session: {} as never,
    };
    const q = fromCard(card, result, choice);
    expect(q.options).toEqual([
      { id: 'o2', textMd: 'ConcurrentHashMap', correct: true },
      { id: 'o1', textMd: 'HashMap', correct: false },
    ]);
    expect(q.explanationMd).toBe('From the check.');
    expect(q.topicPath).toBe('Languages › Java › Collections');
    expect(fromCard(card, result, undefined).topicPath).toBeNull();
  });
});
