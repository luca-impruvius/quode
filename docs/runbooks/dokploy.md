# Runbook: Quode on Dokploy

How Quode runs on the shared Contabo server with Dokploy (ADR-0046). Test domain: `quode.dev.quode.app`.

## Shape

```
Browser ──HTTPS──> Traefik (Dokploy) ──HTTP :8080──> quode-frontend (Caddy + React)
                                                        │  /api/*  over the internal network
                                                        ▼
                                                     quode-backend (Spring Boot, :8080)
                                                        │
                                                        ▼
                                                     quode-db (PostgreSQL 18)
```

Only the frontend has a domain. The backend and the database are reachable only inside Dokploy's network.

## Environment variables

Never commit real values; they live only in Dokploy.

### quode-backend

| Name | What it does | Example |
|---|---|---|
| `PORT` | Port Spring listens on (optional, default 8080) | `8080` |
| `DB_URL` | JDBC address of the Dokploy database, built from its **Internal Host** (not its "Internal Connection URL", which has another format and breaks startup) | `jdbc:postgresql://quode-db-abc123:5432/quode` |
| `DB_USER` | Database user (from the database's page) | `quode` |
| `DB_PASSWORD` | Database password (from the database's page) | `long-random-password` |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID | `1234-abc.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret | `GOCSPX-…` |
| `QUODE_ALLOWED_EMAILS` | Google accounts allowed to sign in, comma-separated | `you@example.com` |

`SPRING_PROFILES_ACTIVE=prod` is already set in the image. Flyway creates and migrates the tables on every start.

### quode-frontend

| Name | What it does | Example |
|---|---|---|
| `PORT` | Port Caddy listens on (optional, default 8080) | `8080` |
| `BACKEND_URL` | The backend's address on the internal network: `http://` + its **App Name** + `:` + the backend's `PORT` (8080) | `http://quode-backend-def456:8080` |

## Google sign-in

In Google Cloud Console > Google Auth Platform > Clients, the client used here needs:

- Authorized JavaScript origin: `https://quode.dev.quode.app`
- Authorized redirect URI: `https://quode.dev.quode.app/api/login/oauth2/code/google`

## Setting it up in Dokploy (once)

Memory limits: Dokploy's Advanced > Resources fields take bytes. 512 MB = `536870912`, 768 MB = `805306368`, 128 MB = `134217728`.

0. **Before you start:**
   - Dokploy is linked to GitHub (Settings > Git > GitHub: the Dokploy GitHub App installed with access to `luca-impruvius/quode`);
   - `quode.dev.quode.app` resolves to the server's IP (a `*.dev.quode.app` record at Cloudflare, DNS only, not proxied), otherwise Let's Encrypt can't issue the certificate.
1. **Project.** Projects > **Create Project**, name `quode`.
2. **Database.** In the project, **Create Service** > **Database** > **PostgreSQL**:
   - name `quode-db`, database name `quode`, user `quode`, a long random password, image `postgres:18`;
   - don't set `PGDATA`: Dokploy (v0.31.8) already mounts the data volume where PostgreSQL 18 keeps its data (`/var/lib/postgresql/18/docker`; check under Advanced > Volumes). Setting `PGDATA` would move the data out of the volume. If it was set on the database earlier, dump the database first, remove `PGDATA`, redeploy, then restore the dump (removing it alone starts an empty database);
   - **Create**, then **Deploy**;
   - check once that the data survives: after the backend's first start (step 3), redeploy `quode-db` and confirm the app still signs in and shows its data (if the data is gone, check Advanced > Volumes);
   - from its page, note the **Internal Host** (for `DB_URL`);
   - Advanced > Resources: memory limit 512 MB (`536870912`).
3. **Backend.** **Create Service** > **Application**, name `quode-backend`:
   - General > Provider **GitHub**: repository `luca-impruvius/quode`, branch `main`;
   - Build Type **Dockerfile**: Docker File `backend/Dockerfile`, Docker Context Path `.` (the repository root);
   - Watch Paths (if offered): `backend/**`;
   - Environment (the application's own **Environment** tab, not the project's shared variables, which reach an application only through `${{project.NAME}}` references): the backend variables above, one `NAME=value` per line, **Save**;
   - Advanced > Resources: memory limit 768 MB (`805306368`);
   - no domain;
   - **Deploy**. The first build takes a few minutes. In Logs, wait for `Started QuodeApplication`;
   - note its **App Name** from the General tab (for `BACKEND_URL`).
4. **Frontend.** **Create Service** > **Application**, name `quode-frontend`:
   - same repository and branch; Build Type **Dockerfile**: `frontend/Dockerfile`, context `.`;
   - Watch Paths (if offered): `frontend/**`, `design-system/**`;
   - Environment (the application's own tab, as above): `BACKEND_URL=http://<backend App Name>:8080`;
   - Advanced > Resources: memory limit 128 MB (`134217728`);
   - Domains > **Add Domain**: host `quode.dev.quode.app`, path `/`, container port `8080`, **HTTPS** on, certificate **Let's Encrypt**;
   - **Deploy**.
5. **Auto deploy.** On both applications, turn on **Autodeploy**: every push to `main` rebuilds the application whose files changed.
6. **Check:**
   - `https://quode.dev.quode.app/api/health` shows `{"status":"UP"}`;
   - the login page loads and Google sign-in returns to the app.

## Backups

Dokploy > Settings > **S3 Destinations**: add the R2 bucket (endpoint `https://<account-id>.eu.r2.cloudflarestorage.com`, the bucket's access key and secret). Then on `quode-db` > **Backups**: daily, keep 14. The old cron scripts in `deploy/backup/` don't run here.

## Restoring the old data

The last nightly dump of the old server is in the R2 bucket (`deploy/README.md`, "Restoring production from a dump"). It restores into `quode-db` with `pg_restore` from the database's terminal in Dokploy, before the backend's first start or after stopping it.

## Day to day

- **Logs:** each application's Logs tab (the backend logs one JSON object per line).
- **Redeploy or roll back:** Deployments tab, redeploy an earlier deployment.
- **Resources:** keep the memory limits; the server is shared.
