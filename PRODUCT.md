# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Mobile-first web app, installable as a PWA (M4). Used mostly on a phone; desktop gets a wider layout of the same screens.

## Users

One user for now (Phase 1): Luca, a software developer who stores what he learns (Java, Spring, databases, cloud, fundamentals) as questions and reviews a few every day to keep them for exams and interviews. The typical scene is a short, tired session on a phone, often in the evening. Adding and organising questions happens more often on desktop.

## Product Purpose

Quode turns what you learn into questions and brings back the right ones each day, so you remember them. Success is a daily habit that stays easy: open the app, see how much is due, finish a review in a few minutes, and trust that the schedule will bring each question back before it is forgotten.

## Positioning

A personal question bank with spaced repetition built in, made for technical knowledge: your own topic tree with many-to-many tagging, four question types (flashcard, single choice, multiple choice, open text), Markdown with code in prompts and answers, and quizzes from fixed lists or saved filters. It is not a shared deck marketplace or a course; the content is the user's own.

## Operating Context

- **Today:** the daily queue (due reviews plus a few new questions), started with one action.
- **Review / quiz session:** one question at a time, answer, then grade (Got it / Partial / Missed) or auto-grade for choice questions; a summary at the end.
- **Library:** browse, filter and search questions by topic, type, status and difficulty; import questions.
- **Question detail:** read, edit, flag or archive one question; its schedule.
- **Quizzes, Topics, Settings:** saved quizzes, the topic tree, daily limits and time zone.
- Sign-in with Google; the user's time zone decides what "today" is.

## Capabilities and Constraints

- Frontend: React, TanStack Query, React Hook Form + Zod, Tailwind generated from `design-system/tokens.json`; all UI text in `frontend/src/messages.ts`.
- Backend: Spring Boot modular monolith, API under `/api/v1`. Design work must not need API changes unless agreed.
- Archive instead of delete; nothing in the UI destroys data.
- Phase 2 (undecided, do not design as shipped): AI grading of open-text answers, more users.

## Brand Commitments

- Name: **Quode** (quode.app). Mascot: the Quode duck, a white, slightly puzzled duck with an orange beak and three question marks. Rules for the duck, voice, colour, type and components live in [`design-system/README.md`](design-system/README.md), the source of truth.
- Voice: short, plain, a little warm. The duck may be playful; the interface copy is not. Feedback is honest and kind ("Not quite · counted as Missed", never "Wrong!").

## Evidence on Hand

- Logos and mascot: `design-system/logos/` (Duck.svg, duck-mark.svg, app-icon.svg).
- Real content is Luca's own questions on quode.app; no testimonials, users, metrics or press exist and none may be invented.

## Product Principles

1. The daily review comes first: every screen should make starting and finishing it easier.
2. Calm and readable when tired beats clever or dense.
3. The user's content is the hero: questions and code must read well.
4. Honest about progress: numbers carry units, outcomes carry words.
5. Nothing is lost: archive, never delete.

## Accessibility & Inclusion

WCAG 2.1 AA as a floor: touch targets at least 44px (primary 56px), 3px focus ring, outcome state never shown by colour alone (blue / purple / orange chosen for colour-blind users), dark mode as a first-class theme.
