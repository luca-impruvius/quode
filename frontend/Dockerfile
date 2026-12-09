# syntax=docker/dockerfile:1
# Frontend image (M0-10, ADR-0046): Caddy serving the built React app and forwarding /api to the
# backend. Build from the repository root, because the theme is generated from ../design-system:
#   docker build -f frontend/Dockerfile .
# Runtime settings: PORT (default 8080) and BACKEND_URL (default http://backend:8080).

FROM node:26-alpine AS build
WORKDIR /workspace/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY design-system /workspace/design-system
COPY frontend ./
RUN npm run build

FROM caddy:2-alpine
# Runs as an unprivileged user. Caddy ships with the "bind ports below 1024" capability, which an
# unprivileged process can't start with in some sandboxes; it isn't needed on port 8080.
RUN apk add --no-cache libcap \
    && setcap -r /usr/bin/caddy \
    && apk del libcap \
    && addgroup -S -g 10001 quode \
    && adduser -S -D -H -u 10001 -G quode quode \
    && mkdir -p /data /config \
    && chown -R quode:quode /data /config
COPY frontend/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /workspace/frontend/dist /srv
ENV PORT=8080 \
    BACKEND_URL=http://backend:8080
USER quode
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
