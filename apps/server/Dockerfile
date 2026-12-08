# ---- build frontend ----
# Build stages run on the BUILD machine's arch (their dist/ output is
# arch-independent JS) — without this, multi-arch CI builds crawl through
# vite/tsc under QEMU emulation for hours. Only the runtime stage is per-arch.
FROM --platform=$BUILDPLATFORM node:22-alpine AS webbuild
WORKDIR /build
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
RUN npm ci --workspace apps/web --include-workspace-root=false
COPY apps/web apps/web
# The log parsers the browser's TeX shares with the compiler (src/browsertex/run.ts).
COPY apps/compiler/logparse.mjs apps/compiler/logparse.d.mts apps/compiler/
RUN npm run build -w apps/web

# ---- build server (TS -> JS, so the container boots in seconds, not minutes) ----
FROM --platform=$BUILDPLATFORM node:22-alpine AS serverbuild
WORKDIR /build
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
RUN npm ci --workspace apps/server --include-workspace-root=false
COPY apps/server apps/server
COPY apps/compiler/logparse.mjs apps/compiler/logparse.d.mts apps/compiler/
RUN npm run build -w apps/server

# ---- runtime ----
FROM node:22-alpine
# Releases build with a registry cache (build-image.yml). PACKAGES_REFRESH is
# the release version, so this stage reruns on every release and git carries
# Alpine's current security fixes; the build stages above stay cached.
ARG PACKAGES_REFRESH=
# sqlite: the sqlite3 shell, for an operator looking into /secrets/aldine.db.
# setpriv: entrypoint.sh drops from root to aldine with it.
# findutils: entrypoint.sh fixes owners and modes in one walk, and BusyBox
# find runs only the last of several `-exec … +`.
# tar, xz: unpack the TeX Live packages ALDINE_TYPESET=browser fetches on demand.
RUN echo "packages as of: ${PACKAGES_REFRESH:-local build}" && apk add --no-cache git sqlite setpriv findutils tar xz
# The app runs as aldine (uid 10001, group 0), the compiler image's user too:
# both write DATA_DIR. /srv/.cache is CACHE_DIR's default.
RUN adduser -D -u 10001 -G root -h /home/aldine -s /sbin/nologin aldine \
    && mkdir -p /srv/.cache && chown 10001:0 /srv/.cache && chmod 0775 /srv/.cache
COPY --chmod=0755 apps/compiler/entrypoint.sh /usr/local/bin/aldine-entrypoint
WORKDIR /srv
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
RUN npm ci --workspace apps/server --include-workspace-root=false --omit=dev
COPY apps/server apps/server
# The compiler's log parsers: with ALDINE_TYPESET=browser the app server reads
# the logs browsers publish (src/browsertex/ingest.ts). No dependencies.
COPY apps/compiler/logparse.mjs apps/compiler/
COPY --from=serverbuild /build/apps/server/dist apps/server/dist
COPY --from=serverbuild /build/apps/server/assets apps/server/assets
COPY plugins plugins
COPY templates templates
COPY --from=webbuild /build/apps/web/dist apps/web/dist

ENV PORT=3000 \
    DATA_DIR=/data \
    META_DIR=/secrets \
    COMPILER_URL=http://compiler:4020 \
    PLUGINS_DIR=/srv/plugins \
    TEMPLATES_DIR=/srv/templates \
    WEB_DIST=/srv/apps/web/dist

EXPOSE 3000

LABEL org.opencontainers.image.source="https://github.com/trahloff/Aldine" \
      org.opencontainers.image.url="https://aldine.dev" \
      org.opencontainers.image.description="Aldine app: self-hosted collaborative LaTeX editor (API, real-time collaboration, web UI)" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /srv/apps/server
ENTRYPOINT ["aldine-entrypoint"]
CMD ["node", "dist/index.js"]
