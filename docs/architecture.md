# Architecture

Living document. Constraint: total running cost ≤ €6/month; free plans everywhere else.

## 1. Tech stack

| Layer | Choice | ADR |
|---|---|---|
| Language | Java 25 (LTS) | 0009 |
| Backend | Spring Boot 4.x + Spring Modulith; Gradle (Kotlin DSL), self-contained in `backend/` (own `settings.gradle.kts`, wrapper and version catalog `gradle/libs.versions.toml`) | 0014 |
| Concurrency | Spring MVC on virtual threads; `RestClient` for outgoing HTTP | 0034 |
| Persistence | Spring Data JPA; native SQL where needed | 0028 |
| Database | PostgreSQL 18 (official `postgres:18` image, the same locally, in tests and in production) in Docker on the VPS; Flyway migrations | 0019, 0037 |
| Auth | Google sign-in (Spring Security OAuth2), email allowlist; sessions in Postgres (Spring Session JDBC) | 0015, 0017 |
| API | REST under `/api/v1`, OpenAPI via springdoc, Problem Details (RFC 9457), page-based pagination, Java records as DTOs | 0030, 0033 |
| Frontend | React + TypeScript (strict) + Vite, TanStack Query, React Router, Tailwind CSS v4 (theme generated from `design-system/tokens.json`), React Hook Form + Zod, self-hosted fonts (Fontsource), Lucide icons (lucide-react), API types generated from the backend's OpenAPI spec (springdoc, off in production), vite-plugin-pwa, react-markdown; English UI, translation-ready | 0031, 0032 |
| Hosting | Test deployment on Luca's shared Contabo VPS (6 vCPU, 12 GB RAM, Ubuntu 26.04) running Dokploy (Docker Swarm, Traefik); domain `quode.dev.quode.app`. Runbook: `docs/runbooks/dokploy.md` | 0046 |
| Reverse proxy | Traefik (Dokploy) for HTTPS and the domain; the frontend's Caddy serves the app and forwards `/api` (single origin) | 0020, 0046 |
| Domain & DNS | `quode.app` at Cloudflare Registrar; Cloudflare DNS, DNS only (no proxy) | 0020, 0040 |
| Backups | Dokploy's scheduled database backups to Cloudflare R2 (EU), 14 kept (`docs/runbooks/dokploy.md`) | 0036, 0046 |
| Code, tasks, CI/CD | Public GitHub repo, GitHub Issues + Projects, GitHub Actions | 0021, 0024 |
| Time | UTC `timestamptz`; per-user time zone for "today" | 0029 |

## 2. System overview

```mermaid
flowchart LR
  U["Phone / Browser<br>React PWA"] -->|"HTTPS"| T["Traefik<br>(Dokploy)"]
  subgraph VPS["Shared Contabo VPS · Dokploy · Docker Swarm"]
    T -->|"HTTP :8080"| C["quode-frontend<br>Caddy + static React build"]
    C -->|"/api/*"| BE["quode-backend<br>Spring Boot"]
    BE --> DB[("quode-db<br>PostgreSQL, internal network only")]
  end
  BE -->|OAuth2 login| G["Google Identity"]
  DB -.->|scheduled backup| BK["Cloudflare R2"]
  GH["GitHub (push to main)"] -->|"Dokploy builds the images on the server"| VPS
```

## 3. Deployment shape

- **Two images, any platform** (ADR-0046). Frontend and backend are separate images built from `frontend/Dockerfile` and `backend/Dockerfile`. Both listen on plain HTTP on `$PORT` (8080), run as an unprivileged user, take every setting from environment variables and have a health check, so they run unchanged on Dokploy, Compose or another host. The frontend image is Caddy with a baked-in Caddyfile (`frontend/Caddyfile`): static files plus `/api` forwarded to `BACKEND_URL`. HTTPS is the platform's job.
- **Every push to `main` deploys itself.** Dokploy builds the image of each application whose files changed and replaces the running container once its health check passes. The old SSH deploy (ADR-0042) is not in use.
- **One origin.** Caddy serves the React app at `/` and forwards `/api/*` to the backend. No CORS; the login cookie is first-party everywhere, including Safari.
- **Installable app (PWA, M4).** vite-plugin-pwa builds a service worker that precaches the app shell only. `/api/*` is never cached and is excluded from the navigation fallback, so sign-in, logout and data always go to the server. A new deploy waits behind a "New version available" bar; the app never reloads on its own. Caddy must keep `sw.js`, `workbox-*.js` and `manifest.webmanifest` at `Cache-Control: no-cache` (today the catch-all does this); a long cache there would freeze phones on an old version. Emergency: build once with vite-plugin-pwa's `selfDestroying: true` to remove the worker from every client.
- **Postgres** is a Dokploy database on the internal network, never exposed to the internet. Flyway migrates it when the backend starts.
- **Portability.** Moving hosts = run the same two images behind any HTTPS proxy with the variables from `docs/runbooks/dokploy.md`, restore a dump, repoint DNS.

## 4. Authentication flow

1. The SPA calls `GET /api/me`; without a session it gets **401** and shows the Login screen, whose "Continue with Google" button is a full page load of `/api/oauth2/authorization/google`.
2. Google signs the user in and redirects to `/api/login/oauth2/code/google`. Spring Security checks the email against `quode.security.allowed-emails`; anyone else is sent back to `/login?error=no-access`.
3. On the first allowed login the `app_user` row is created (email lowercased, Google `sub`, display name, default time zone); later logins find it by `sub`.
4. Session cookie `SESSION`: HttpOnly, Secure, SameSite=Lax, stored in Postgres (Spring Session JDBC), ending after **30 days without a request**. CSRF: the cookie `XSRF-TOKEN`, which the SPA sends back in the `X-XSRF-TOKEN` header on every POST/PUT/PATCH/DELETE (`apiSend` in `frontend/src/api/client.ts`). Only `POST /api/client-errors` is exempt (anonymous, no session).
5. Errors: API calls while signed out → **401** Problem Details ("Sign in to continue."), never a redirect; the SPA then shows its Login screen. A failed Google sign-in is a browser navigation, so it goes back to the SPA: account not on the allowlist or email not verified → `/login?error=no-access` ("This account has no access."); anything else (cancelled, expired) → `/login?error=failed`. `GET /api/me` returns name, email and time zone. `POST /api/logout` → 204.
6. Public without sign-in: `/api/health`, `POST /api/client-errors`, the sign-in endpoints, and `/api/v3/api-docs` where springdoc is on (never in prod). Actuator stays on the management port.

Google OAuth clients: **Quode local** (redirects to `localhost:5173` and `localhost:8080` under `/api/login/oauth2/code/google`) and **Quode production** (origin `https://quode.app`, redirect `https://quode.app/api/login/oauth2/code/google`). The production secret exists only on the server.

## 5. Repository structure

```
quode/
├── CLAUDE.md, AGENTS.md
├── docs/            architecture, domain, spaced-repetition, conventions, adr/, specs/, runbooks/
├── backend/         settings.gradle.kts, build.gradle.kts, gradlew, gradle/libs.versions.toml, src/main/java/com/quode/{shared,user,taxonomy,question,quiz,study,review}
├── frontend/        src/{api,features,components,routes}
├── deploy/          compose.yml, Caddyfile, backup/
├── compose.dev.yml  local stack
├── .claude/         settings, agents, skills
└── .github/         workflows, templates
```

## 6. Backend modules

Each module is a top-level package. Its root package holds the public API (services, DTOs, events); implementation lives in `internal`. Spring Modulith verifies the rules in a test.

| Module | Owns | Depends on |
|---|---|---|
| `user` | app_user, login linking, daily study limits (`StudyLimits`) | — |
| `taxonomy` | topic tree, descendant queries | user |
| `question` | question, answer_option, question_topic | taxonomy, user |
| `quiz` | quiz, quiz_question, filter evaluation | question |
| `study` | study_session, attempt, grading; declares the `ReviewQueueSource` port, exposes `StudySessions` | question (`QuestionCatalog`), user; later quiz |
| `review` | review_state, scheduler, daily queue | study (implements `ReviewQueueSource`, reads `StudySessions`, listens to `AttemptRecorded`), question (`QuestionCatalog`, listens to `QuestionCreated`), user (`StudyLimits`, time zone) |

`study` publishes `AttemptRecorded`; `review` applies the asymmetric quiz rule (ADR-0012). Dependencies run one way (`review` → `study`, never back), so `study` reaches the queue through the `ReviewQueueSource` port that `review` implements. Listeners are synchronous, in the publisher's transaction (M3): a failing listener rolls the answer back rather than losing it. There is no event publication registry yet.

## 7. Server baseline

> The list below describes the old self-hosted VPS (`quode-prod`), not in use since ADR-0046. On the shared Dokploy server: no public ports of Quode's own (Traefik is the only entry), secrets only in Dokploy's environment variables, memory limits frontend 128 MB, backend 768 MB, database 512 MB (`docs/runbooks/dokploy.md`).

- Set up step by step in `docs/runbooks/server-setup.md` (Ubuntu 24.04).
- Non-root deploy user; SSH keys only; root and password login disabled. `deploy` is in the `docker` group, which is root-equivalent; acceptable because SSH is keys-only.
- Firewall: only 22, 80, 443. Automatic security updates for Ubuntu packages (security sources only, no automatic reboot); Docker's packages are upgraded by hand monthly. fail2ban on SSH.
- Docker publishes ports past ufw, so only Caddy publishes ports on public interfaces (80/443); Postgres publishes only `127.0.0.1:5432` and the backend only `127.0.0.1:8081` (Actuator).
- Dokploy restarts unhealthy containers (image health checks); health via `/api/health` (public, status only). All Actuator endpoints (`health`, `info`, `loggers`) are on management port 8081, bound to `MANAGEMENT_SERVER_ADDRESS` (default `127.0.0.1`), reachable only from the backend container's terminal in Dokploy.
- Secrets only in the server's `.env` and the GitHub `production` environment (deploy key, server address, host key). The deploy key is restricted to `deploy.sh` in `authorized_keys` (ADR-0042).
- Container memory limits: Caddy 256 MB, backend 1280 MB (heap 65% of it, about 830 MB; it restarts on out-of-memory), Postgres 1 GB; about 1.5 GB is left for the system and the nightly dump.

## 8. Backups & recovery

- Daily database backup by Dokploy to Cloudflare R2 (EU jurisdiction) with a bucket-scoped token; 14 kept (`docs/runbooks/dokploy.md`).
- Monthly: copy the latest dump to the laptop (a copy outside Cloudflare).
- Provider snapshots are not part of the plan: the R2 dumps are the backup (ADR-0040).
- Restore test in M0 and after every Postgres upgrade. Target: a lost server is rebuilt in under one hour.
- Since ADR-0046, Dokploy's database backups replace the old server's cron scripts (`deploy/backup/`, with their healthchecks.io alerts). Setup: `docs/runbooks/dokploy.md`; restoring an old dump: `deploy/README.md`.

## 9. CI/CD

- **Pull request:** backend build + unit, Modulith and Testcontainers tests; frontend lint, type-check, tests, build; backup scripts (ShellCheck and stub tests), gitleaks; PR-title check.
- **Merge to main:** Dokploy builds the image of each application whose files changed on the server and replaces the container once its health check passes (ADR-0046). GitHub Actions still pushes both images to GitHub Container Registry; its SSH deploy job is off.
- Flyway runs on backend startup.

## 10. Testing strategy

- **Unit:** domain logic and the scheduler (pure Java, injected `Clock`).
- **Architecture:** Spring Modulith `verify()`.
- **Integration:** Testcontainers Postgres for repositories, migrations and recursive topic queries.
- **Web:** controller slice tests including security rules.
- **Frontend:** Vitest + Testing Library. Playwright end-to-end tests are parked (Luca, 2026-12-02; M4 spec).

## 11. Cost

| Item | Monthly (as quoted; VAT to confirm from the first invoices) |
|---|---|
| FreakHosting Budget VPS (24 RON) | ≈ €4.80 |
| Domain `quode.app` (≈ $13 a year) | ≈ €0.95 |
| GitHub, Cloudflare DNS + R2, Google sign-in, UptimeRobot, healthchecks.io | €0 (free plans) |
| **Total** | **≈ €5.75** |

R2 is the only usage-billed service; a Cloudflare budget alert at $1 warns early.

## 12. Deferred decisions

Revisit only when the trigger happens: server-side caching (measured slowness), message broker (Phase 2 AI jobs), rate limiting (Phase 3 sign-up), full-text search (Library search too limited), feature flags / CDN / scaling (Phase 3).
