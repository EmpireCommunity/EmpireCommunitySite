# Site image: static files in nginx-unprivileged (docs/adr/0001-stack.md section 3, docs/contracts/deploy.md section 4).
# Both base images are pinned by digest; Dependabot (docker ecosystem) keeps them current.
ARG NODE_IMAGE=node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30-alpine-slim@sha256:5d8bb9437d74a600ec5dbf90c035451c724dc33eac8d3a71078f6f8612c345f6

# ---- build: dist/ is built and checked here, so the files that ship are the files that were checked ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# pnpm comes from "packageManager" in package.json; installs use the lockfile only.
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build \
 && node scripts/check-dist.ts \
 && find dist -type f \( -name '*.html' -o -name '*.css' -o -name '*.js' -o -name '*.svg' -o -name '*.xml' \
      -o -name '*.txt' -o -name '*.json' -o -name '*.webmanifest' \) -exec gzip -9 -k -n {} +

# ---- runtime: dist/ and the nginx configuration only. No src/, no data files, no Node ----
FROM ${NGINX_IMAGE} AS runtime
ARG VERSION=dev
ARG REVISION=unknown
# OCI labels only. Routing labels (traefik.*) live in deploy/compose.yml and never in an image.
LABEL org.opencontainers.image.title="EmpireCommunitySite" \
      org.opencontainers.image.source="https://github.com/EmpireCommunity/EmpireCommunitySite" \
      org.opencontainers.image.licenses="GPL-3.0-only" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"
USER root
# SUP-OPENSSL, SUP-SITE-NGINX: no nginx-unprivileged image has these fixes yet (checked 2026-12-08), so the packages are upgraded from
# Alpine main at exact versions. This replaces the nginx.org build of nginx with Alpine's, and drops its unused http.d and apk-new file.
# Drop the whole step at the first official base digest that carries the fixes (nginx 1.30.8 or 1.31.10 and later).
# Alpine keeps only the latest version, so a later rebuild of this commit can fail at a pin: roll back with the signed release digest,
# never with a rebuild. apk info -e proves every version is installed.
RUN set -eu; pins="nginx=1.30.8-r2 libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 zlib=1.4-r0 musl=1.2.6-r3 musl-utils=1.2.6-r3 \
      busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32"; \
    apk add --no-cache $pins; \
    apk info -e $pins > /dev/null; \
    rm -rf /etc/nginx/http.d /etc/nginx/nginx.conf.apk-new
RUN rm -rf /usr/share/nginx/html/* /etc/nginx/conf.d/*
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/snippets/ /etc/nginx/snippets/
COPY --from=build /app/dist/ /usr/share/nginx/html/
RUN find /usr/share/nginx/html /etc/nginx/conf.d /etc/nginx/snippets -type d -exec chmod 755 {} + \
 && find /usr/share/nginx/html /etc/nginx/conf.d /etc/nginx/snippets -type f -exec chmod 644 {} + \
 && chmod 644 /etc/nginx/nginx.conf
USER 101
EXPOSE 8080
