# Polish: install Quode as an app

- Milestone: M4 (the last MVP milestone, Notion roadmap "M4 · Polish")
- Status: Approved (Luca, 2026-12-02), trimmed to the PWA; the rest of the roadmap's M4 is parked
- Issues: M4-01 (number added once created)
- Design: no new screens; the update bar and offline message use existing design-system components (ADR-0035).

## Goal
Quode installs on the phone's home screen like an app, opens in its own window, says clearly when it's offline, and offers a reload when a new version is deployed. Luca decided on 2026-12-02 that this is the only part of the roadmap's M4 worth building now; it closes the MVP.

## Scope
- **In:** installable PWA: manifest, icons, a service worker for the app shell, an "update available" prompt, the offline message, Caddy cache headers.
- **Out (parked in the Notion backlog, not planned):**
  - streak, the Stats screen and new duck expressions (the Stats tab stays a placeholder);
  - Playwright end-to-end tests (architecture.md is updated to say so);
  - offline studying (answers need the server);
  - push notifications and reminders.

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

## API
None.

## Data
None.

## Work (one issue, one PR per ADR-0044)
1. **M4-01 · Install as an app (PWA):** everything above. Frontend and infra only. After the deploy, run the checklist below on quode.app and close the milestone.

## Acceptance criteria (checked by Luca on quode.app)
- [ ] On the phone, "Add to Home Screen" (Android Chrome: Install app) installs Quode with the duck icon, and it opens in its own window without a browser bar.
- [ ] After a deploy, the installed app shows "New version available", and Reload loads it.
- [ ] In airplane mode the installed app opens and says it's offline instead of showing a browser error.
- [ ] Sign-in with Google still works from the installed app.
- [ ] Existing screens (Today, review, quizzes, Library, import, Me) still work on phone and desktop.

## Verification
- **Frontend tests:** the update prompt (shown when a new worker waits, Reload calls the update), the offline message on a network failure.
- **Build check:** the build output contains `manifest.webmanifest`, `sw.js` and the icons; the service worker's navigation fallback excludes `/api/`.
- **Manual:** Lighthouse "installable" in the browser pane, install on Luca's phone, then the checklist.
