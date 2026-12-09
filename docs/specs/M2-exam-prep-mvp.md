# Exam-prep MVP: import, quizzes, desktop

- Milestone: M2
- Status: Implemented in #68, #69, #70, #71, #72, #73, #74, #75 (approved by Luca, 2026-11-24)
- Issues: #60, #61, #62, #63, #64, #65, #66
- Design: reuse the design system; no new hi-fi screens (ADR-0035)

## Goal
In two to three days Luca can drop 1000+ questions (GCP Professional Cloud Developer, networking and other fields) into Quode, practise one topic at a time in quizzes, and do all of it on the phone or at a desktop screen.

## Scope
- In: bulk import (strict JSON plus one simple pasted-text layout), preview before saving, duplicate skipping, "Needs answer" list, export of unanswered questions and re-import of their answers, quick quizzes by topic with results and "Retry missed", desktop layout, backups running before real data goes in.
- Out: in-app AI generation (answers are produced outside the app and imported), scraping websites, saved FIXED quizzes, the daily review queue (existing [spaced-repetition](../spaced-repetition.md) design, built last if time allows), community features.

## Behaviour
Domain rules: [domain.md](../domain.md) §4. This spec adds rules 12 and 13 there when shipped.

### Import
- **Input:** one JSON document, or a pasted/uploaded `.json`, `.md` or `.txt` file. Up to 2,000 questions per import.
- **Shape:**
  ```json
  { "topic": "Cloud › GCP › Professional Cloud Developer",
    "questions": [
      { "type": "SINGLE_CHOICE",
        "prompt": "…",
        "options": [ { "text": "…", "correct": true }, { "text": "…", "correct": false } ],
        "explanation": "…", "difficulty": 2, "sourceUrl": "https://…",
        "topics": ["Cloud › GCP › IAM"] } ] }
  ```
  `type` is one of the four existing types. `answer`, `explanation`, `difficulty` (default 2), `sourceUrl` and extra `topics` are optional. Topic paths use `›` and are created when missing (limits of [M1-topics](M1-topics.md) apply).
- **Pasted-text layout** (parsed in the browser into the same JSON, then previewed): blocks separated by a blank line, each `Q:` prompt, options `A)`, `B)`, …, `Answer: B` or `Answer: B, D`, optional `Explanation:`. Anything messier is converted to JSON by Claude first; the app does not guess.
- **Missing answers:** a choice question with no correct option, or a flashcard/open question with no answer, is imported as `DRAFT`. Drafts never appear in quizzes or reviews (rule 3). The Library gets a **Needs answer** filter (the DRAFT list, `status=needs_answer`); the default Active list shows only questions ready to study.
- **Fill answers later:** *Export* on the Needs-answer list produces the same JSON, with each question's `id`. Importing an item that has an `id` fills in a DRAFT question's options, answer and explanation (and difficulty or source link when given; type, prompt and topics stay) and makes it `ACTIVE` once it satisfies the rules. A file that only fills answers creates no topics. A question that is already `ACTIVE` is never overwritten; the report says so. An export holds at most 2,000 questions (one import), oldest first, and says how many remain; import the filled file and export again for the next batch.
- **Duplicates:** a question whose prompt equals an existing one of the same user (ignoring case and repeated spaces) is skipped and counted.
- **Validation:** each question is checked with the existing question rules. Invalid ones are listed (position from 1, and reason); the valid ones are still imported. One import is one database transaction. A value of the wrong JSON kind (say `options` that isn't a list) rejects the whole file with a 400, since the file can't be read; a malformed `id` is reported for that question only.
- **Preview:** *Check* runs everything without saving and returns the same report. *Import* saves.

### Quick quiz
- Start from one or more topics (their sub-topics included; chosen in a searchable topic tree, #114) or from the current Library filter. Choose how many (10 / 20 / 50 / all, up to 2,000), which (all / not seen yet / missed before) and shuffle on or off. Only `ACTIVE`, non-archived questions are used.
- Choice questions are graded at once: the correct options and the explanation appear after the answer. Flashcard and open questions: reveal the answer, then self-grade Got it / Partial / Missed (ADR-0005). `MULTIPLE_CHOICE` is all-or-nothing.
- A quiz is a `study_session` of kind `ADHOC` that snapshots its question order and can be resumed (ADR-0002). It does not enrol questions into review (ADR-0012).
- The end screen shows the score and the missed questions, and **Retry missed** starts a new quiz from them. Missed means answered Missed or Partial (or a wrong choice); a retry is started with `questionIds` instead of `topicIds`. A quiz with nothing to ask is refused (409). In any study session (quiz or review) questions can be answered in any order, one answer per question: **Skip** moves on, the navigator jumps to any question, and the session remembers where you are (its position, column `current_index`) so it resumes there (#124). After an answer the position moves to the next unanswered question, wrapping round to skipped ones, and past the end once all are answered. **An answered question is locked**: going back shows the answer and its feedback read-only (the stored outcome; answer and explanation as the question is now), and re-sending the same answer (a retry whose first response was lost) replays its stored result with 200 and records nothing (no second attempt or event); a different answer, or any answer after finishing, is refused (409) and the client reloads the session (#122). During the session the screen shows correct / partial / wrong / remaining counts and each question's state: unanswered, skipped (unanswered with a later question answered or where you are), correct, partial or wrong. *Not seen yet* means never answered by this user; *missed before* means the latest answer was wrong or partial. A question archived or edited during a quiz stays in that quiz (the order is a snapshot, rule 8); new quizzes leave it out.
- **Ask AI (#116):** once a card is checked or revealed, and for each missed question on the end screen, one button builds a ready prompt: a request to explain, the primary topic path, the question, lettered options with the right one and my choice, the answer and the explanation. On a touch device with the Web Share API it opens the share sheet (straight into an AI app); elsewhere it copies to the clipboard, and a refused clipboard shows the prompt selected to copy by hand. No question text goes into a URL.
- **Ask AI for a hint (#127):** before a card is checked or revealed, the same button asks for a hint instead ("Ask AI for a hint" / "Copy for AI hint"): explain what the question asks and the concepts behind it, without saying which option is right or ruling any out. The prompt holds only what the card shows (the question and unmarked options; a card's answer stays out), and the stored question, which holds the right answers, isn't loaded before answering.

### Desktop layout
- From 1024 px wide: a left sidebar replaces the bottom tab bar; content is centred up to about 1100 px. The Library shows the list and the selected question side by side. The editor uses two columns. Quiz cards are centred, with keyboard shortcuts (option letters, Enter for reveal/next, 1/2/3 for the grade).
- Below 1024 px the phone layout does not change.

## API
All under `/api/v1`, signed in, CSRF token on writes, errors as Problem Details.

| Method | Path | Body / query | Success |
|---|---|---|---|
| POST | `/imports?dryRun=true\|false` | the JSON above | 200 `{created, filled, drafts, skippedDuplicates, topicsCreated, problems[{index, reason}]}` |
| GET | `/questions/export?status=DRAFT&topicId=…` | — | 200 the same JSON with ids |
| POST | `/study/sessions` | `{kind:"ADHOC", topicIds[], count, mode:"ALL\|UNSEEN\|MISSED", shuffle}` | 201 session with first question |
| GET | `/study/sessions/{id}` | — | 200 position, the question there (with your stored answer if answered), counts and each question's state |
| PUT | `/study/sessions/{id}/position` | `{position}` (0 to total − 1) | 200 session; skip or go back (409 once finished) |
| POST | `/study/sessions/{id}/answers` | `{questionId, selectedOptionIds[]}` or `{questionId, grade}` | 200 outcome, correct options, explanation |
| POST | `/study/sessions/{id}/finish` | — | 200 score and missed question ids |

## Module boundary
- `taxonomy` exposes `TopicPaths.resolve(ownerId, paths)`: finds topics by path ("A › B", names matched ignoring case) and creates the missing ones in the caller's transaction, under the topic tree lock. `question` uses it for imports.

- `question` exposes `QuestionCatalog` to `study`: studyable ids by topic trees, filtering given ids, and questions with their options for grading. `study` publishes `AttemptRecorded` after each answer; nothing listens yet (review comes later).

## Data
- `V6__create_study_session_and_attempt.sql`: `study_session` and `attempt` as in [domain.md](../domain.md) §2. Additive only.
- No change to `question` (the DRAFT status already exists).

## Order of work and time box
1. **Backups (M0-12, `review:careful`): deferred by Luca's decision (2026-11-24).** Until they run, Luca keeps the original import files: re-importing them restores everything, because duplicates are skipped. Revisit before the data matters more than the originals.
2. **Day 1:** import, Needs-answer list, export and fill.
3. **Day 2:** quick quiz and results.
4. **Days 2–3:** desktop layout.
5. **Only if time remains:** daily review queue.

## Acceptance criteria (checked by Luca on quode.app)
- [ ] Importing a 200-question file puts 200 questions in the Library under the chosen topic; importing it again adds none and says 200 were skipped.
- [ ] A file with 3 broken questions imports the rest and names the 3 with a reason.
- [ ] Questions without answers show under Needs answer; after exporting them and importing the filled file, they leave that list and appear in quizzes.
- [ ] A 20-question quiz on one topic can be finished; choice answers are marked right or wrong at once with the explanation; the score is shown; Retry missed opens only the missed ones.
- [ ] Closing the browser in the middle of a quiz and reopening it resumes at the same question.
- [ ] On a desktop-width window the sidebar, side-by-side Library and two-column editor appear; on the phone nothing changed.
- [ ] Existing screens (sign-in, topics, library, editor) still work.

## Verification
- Backend tests: import rules at their limits, dedupe, DRAFT handling, fill-by-id never overwrites an active question, every query scoped to the current user, quiz scoring (single, multiple, self-graded), resume, retry missed.
- Frontend tests for the import screen (preview, problems list) and the quiz flow.
- After each phase deploys, Claude runs the checklist on quode.app in a signed-in browser and sends screenshots to Luca.
