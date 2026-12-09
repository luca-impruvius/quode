# ADR-0046: Quode runs on a shared Dokploy server, not its own VPS

- **Status:** Accepted (Luca, 2026-12-09)
- **Date:** 2026-12-09
- **Supersedes:** the hosting parts of ADR-0040 (FreakHosting VPS), ADR-0041 (production container layout) and ADR-0042 (continuous deployment over SSH). The images, the single origin (ADR-0020) and the R2 backups (ADR-0036) stay.

## Context

The FreakHosting VPS (`quode-prod`) went offline in December 2026, and Luca moved to a larger Contabo VPS (6 vCPU, 12 GB RAM, Ubuntu 26.04) that he shares with other projects. It runs Dokploy, a self-hosted deployment platform: it builds images from GitHub on every push, runs them on Docker Swarm, and puts Traefik in front for domains and Let's Encrypt certificates. Quode is not in production for now; it runs as a test deployment at `quode.dev.quode.app`.

## Options considered

- Rebuild the old setup (Compose, Caddy with its own HTTPS, deploy over SSH) on the new server: it would fight Traefik for ports 80/443 and duplicate what Dokploy does.
- One image that serves both the React app and the API: one Dokploy application, but the backend's `/api` context path and Caddy's caching and security headers would have to move into Spring.
- **Keep the two images, make them platform-neutral:** plain HTTP on `$PORT`, no certificates, every setting from environment variables. Two Dokploy applications and a Dokploy PostgreSQL.

## Decision

- Two Dokploy applications built from this repository with their Dockerfiles: `backend/Dockerfile` and `frontend/Dockerfile` (build context: the repository root). A Dokploy PostgreSQL 18 database on the same internal network.
- Only the frontend gets a domain. Its Caddy serves the React build and forwards `/api/*` to the backend over the internal network (`BACKEND_URL`), so the site stays a single origin and the backend is never public.
- Both images listen on `0.0.0.0:$PORT` (8080), run as an unprivileged user, and have a container health check. The frontend's Caddyfile is baked in, with HTTPS off: Traefik terminates TLS and Caddy trusts its `X-Forwarded-*` headers from private networks.
- Flyway migrates the database when the backend starts; no separate migration step.
- Every container gets a memory limit in Dokploy (backend 768 MB, frontend 128 MB, database 512 MB), because the server is shared and the JVM sizes its heap from the limit.
- Setup, variables and steps: `docs/runbooks/dokploy.md`.

## Consequences

- The same two images run on any Docker host or platform (Dokploy, Coolify, a Compose file, Kubernetes, a Hetzner or OVHcloud VPS provisioned with Terraform): set `PORT`, `BACKEND_URL` and the backend's variables, put any HTTPS proxy in front.
- The SSH deploy (`deploy/deploy.sh`, the `deploy` job in `.github/workflows/images.yml`), the server runbook (`docs/runbooks/server-setup.md`), `deploy/compose.yml`, `deploy/Caddyfile` and the cron backups (`deploy/backup/`) no longer describe a running system. They stay until Luca decides to remove or archive them.
- Backups move to Dokploy's scheduled database backups, pointed at the same R2 bucket.
- Builds now run on the shared server (a Gradle build takes a few minutes and about 2 GB of RAM), so Dokploy's watch paths limit each application to rebuilding only when its own files change.
