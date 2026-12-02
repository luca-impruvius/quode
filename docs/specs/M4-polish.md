# Polish: install, streak, stats and the duck

- Milestone: M4 (the last MVP milestone, Notion roadmap "M4 · Polish")
- Status: Draft
- Issues: M4-01 to M4-06 (numbers added once created)
- Design: reuse the design system (ADR-0035). The Stats screen is built from existing components, and Luca reviews it from screenshots in its PR. The new duck expressions are drawn in the existing mascot style (`design-system/README.md`, Mascot).

## Goal
Quode installs on the phone's home screen like an app. Today shows how many days in a row Luca has studied. The Stats tab shows how the learning is going, and the duck reacts to the day's work. End-to-end tests guard the main flows from here on. With M4 shipped, the MVP (Phase 1) is complete.

## Scope
- **In:**
  - installable PWA: manifest, icons, a service worker for the app shell, and an "update available" prompt;
  - streak (current and best), shown on Today and the session end screen;
  - a Stats screen behind the existing Stats tab;
  - three new duck expressions and the rules for when each one shows;
  - Playwright end-to-end smoke tests in CI.
- **Out:**
  - offline studying (answers need the server; the PWA shows an offline notice instead);
  - push notifications and reminders (backlog);
  - streak freezes or a grace day;
  - charts beyond simple bars, and date-range pickers;
  - stats for quizzes by quiz (only per topic and overall);
  - FSRS and any scheduler change.

## Behaviour

### Install (PWA)
- `vite-plugin-pwa` (already chosen in architecture.md) generates the manifest and a Workbox service worker.
- **Manifest:** name "Quode", short name "Quode", `display: standalone`, `start_url: /`, and theme and background colours from `tokens.json` (light surface; the theme-init script keeps handling dark mode).
- **Icons:** 192 and 512 px PNGs plus a maskable 512 px, all generated from `design-system/logos/app-icon.svg`, plus an `apple-touch-icon` (180 px) and the iOS meta tags, so "Add to Home Screen" on iPhone gets the icon and a standalone window.
- **Service worker:**
  - precaches the built app shell (HTML, JS, CSS, fonts, icons), so the app opens instantly and shows its own offline screen instead of the browser's;
  - never caches `/api/*` (network only), so data is never stale and sign-in keeps working;
  - `registerType: 'prompt'`: when a new version is deployed, a small bar says "New version available" with a Reload button. It never reloads on its own in the middle of a session.
- **Offline:** if a request fails because the phone is offline, the existing error state says "You're offline. Reconnect to keep studying." No queueing of answers.
- **Caddy:** `sw.js`, `registerSW.js` and `manifest.webmanifest` are served `Cache-Control: no-cache`. Hashed assets keep their long cache.

### Streak
- **A study day** is a calendar day in the user's time zone (`app_user.time_zone`, ADR-0029) with at least one answered attempt, from a review or a quiz. Any real answering counts; just opening the app doesn't.
- **Current streak:** consecutive study days ending today. If today has no answer yet but yesterday does, the streak is still alive and shows yesterday's count ("Keep your 6-day streak"). It drops to 0 only when yesterday and today both have no answer.
- **Best streak:** the longest run ever, computed from the same data.
- Computed from `attempt.answered_at`, nothing stored. For a single user this is a small query (one row per day); revisit if it gets slow.
- **On Today:** a small chip under the greeting: "🔥 6-day streak" when today counts, "Keep your 6-day streak" when only yesterday does, nothing at 0.
- **On the session end screen:** "Day 7 in a row" when this session made today count for the first time.

### Stats screen
One scrolling screen with four cards, top to bottom:
1. **Streak:** current and best.
2. **Last 30 days:** a bar per day with the number of answers, and the share of right, partial and missed answers over the 30 days (choice answers count as right or missed, self-grades as given).
3. **Review pipeline:** how many questions are new, learning (interval under 21 days) and mature (21 days or more), plus a 7-day forecast: reviews due per day for the next 7 days.
4. **Topics:** each top-level topic with its number of questions and its accuracy over the last 30 days, weakest first, with at most 10 shown. A topic with fewer than 5 answers in the period shows "Not enough answers yet" instead of a percentage.

Empty state, when there are no answers yet: the full duck and "Answer a few questions and your stats show up here."

### The duck
- **New expressions,** drawn as SVG in the same style (thick black outline, white body, orange beak, never recoloured):
  - **proud:** a streak of 3 days or more, or a session with at least 80% right;
  - **confused:** a session where more than half the answers were missed;
  - **sleepy:** nothing due and no new questions left today ("All done for today").

  The current duck stays the default.
- **Where it shows:** only on Today and the session end screen, as the design system already says. Each place shows one duck and one short line.
- **Lines:** short, warm and never mocking. For example, proud: "Look at you go." Confused: "Tricky set. They'll come back soon." Sleepy: "All done. See you tomorrow."
- **Motion:** a small bounce when the end screen appears, turned off by `prefers-reduced-motion`.

### End-to-end tests
- **Playwright,** run in CI against the Compose stack built from the PR, on a phone viewport and a desktop one.
- **Sign-in in tests:** Google sign-in can't run in CI, so a Spring profile `e2e` adds a test-only login endpoint for a seeded user. The profile is never active in production: the production compose file doesn't set it, and a backend test fails if the endpoint exists without the profile.
- **Smoke flows:** sign in, add a question, find it in the Library, run a quick quiz to the end screen, start today's review and answer one question, and check that Stats renders.
- E2E runs as its own CI job. It becomes a required check once it has been stable for a week (Luca changes the branch protection).

## API
All under `/api/v1`, signed in, errors as Problem Details.

| Method | Path | Body / query | Success | Errors |
|---|---|---|---|---|
| GET | `/review/today` | — | as today, plus `streak: {current, best, todayCounts}` | 401 |
| GET | `/stats` | — | 200 `{streak:{current,best,todayCounts}, days:[{date, answers, correct, partial, wrong}] (30, oldest first, zero days included), pipeline:{new, learning, mature}, forecast:[{date, due}] (7), topics:[{topicId, name, questions, answers, accuracy|null}]}` | 401 |

`accuracy` is `(correct + 0.5 × partial) / answers`, null when there are fewer than 5 answers.

## Data
No migration. Everything is derived from `attempt`, `review_state`, `question_topic` and `topic`. One index may be added if a query plan needs it: `attempt (owner_id, answered_at)`. If so, it's V8, additive.

## Module boundaries
- `study` exposes a public read, `StudyActivity`, with answers per local day (counts by outcome) for a user and date range. `review` and `stats` use it.
- `review` exposes `ReviewPipeline` (new, learning and mature counts, plus due per day).
- **A new `stats` module** owns `GET /stats`. It depends on `study` (`StudyActivity`), `review` (`ReviewPipeline`), `question`/`topic` (topic names and the question-to-topic map, through their public catalogs) and `user` (the time zone). Nothing depends on `stats`.
- The streak calculation is a pure function over the list of study days, in `stats`. `review` calls it for `/review/today`, through a small public `Streaks` API in `stats`, or the function lives in `shared` if that keeps the dependencies one-way; the implementation PR picks whichever keeps Modulith `verify()` green with no cycles.

## Work (issues, one PR each per ADR-0044)
1. **M4-01 · Install as an app (PWA):** vite-plugin-pwa, manifest, generated icons, iOS meta tags, the update prompt, the offline message, Caddy cache headers. Frontend and infra only.
2. **M4-02 · Streak on Today and the end screen:** `StudyActivity` in `study`, the pure streak function with unit tests (time zone, midnight, daylight saving, the yesterday rule), the `streak` field on `/review/today`, the Today chip and the end-screen line.
3. **M4-03 · Stats screen:** `ReviewPipeline`, the `stats` module and `GET /stats`, and the Stats screen with its empty state. Depends on M4-02.
4. **M4-04 · Duck expressions:** three SVGs added to `design-system/logos/` with README rules, the reaction logic on Today and the end screen, reduced motion. Depends on M4-02 (it uses the streak).
5. **M4-05 · End-to-end smoke tests:** the `e2e` profile and its guard test, Playwright set-up, the smoke flows, and the CI job. Can run in parallel with M4-02 to M4-04.
6. **M4-06 · Wrap-up:** the checklist below on quode.app, with screenshots; close the milestone. That completes the MVP.

## Order and time box
About two to three days. M4-01 and M4-05 are independent. M4-02 comes before M4-03 and M4-04.

## Decisions for Luca (defaults in this spec)
- Quiz answers count toward the streak, not only reviews. Alternative: only reviews count.
- No grace day: missing a full day resets the streak.
- E2E uses a test-only login behind the `e2e` profile.

## Acceptance criteria (checked by Luca on quode.app)
- [ ] On the phone, "Add to Home Screen" installs Quode with the duck icon, and it opens in its own window without a browser bar.
- [ ] After a deploy, the installed app shows "New version available", and Reload loads it.
- [ ] In airplane mode the installed app opens and says it's offline instead of showing a browser error.
- [ ] After answering one question today, Today shows the streak. The next day, before answering, it shows "Keep your N-day streak".
- [ ] Stats shows the 30-day bars, right/partial/missed, the pipeline, the 7-day forecast and the weakest topics, matching what Luca knows he did.
- [ ] The duck looks proud after a good session, confused after a rough one, and sleepy on "All done for today". Lines are short and kind.
- [ ] E2E smoke tests pass in CI on a PR.
- [ ] Existing screens (Today, review, quizzes, Library, import, Me) still work on phone and desktop.

## Verification
- **Unit tests:** the streak function (empty, today only, yesterday only, a gap, the time zone around midnight, daylight-saving days) and the accuracy and threshold rules.
- **API tests:** `/stats` per-user scoping, the 30 days including zero days, the 7-day forecast boundaries in the user's time zone, the topic ranking and the "not enough answers" threshold, and `streak` on `/review/today`.
- **Frontend tests:** the Today chip states, the end-screen line, Stats cards and the empty state, the duck choice per case, and the update prompt.
- **E2E:** the smoke flows above on phone and desktop viewports.
- **Manual:** install on Luca's phone (Android Chrome and/or iPhone Safari), then the checklist.
