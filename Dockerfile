# Money: a modern frontend for Firefly III, served by its own Node gateway (gateway/). The nginx version is Dockerfile.nginx.
# Reads FIREFLY_URL, FIREFLY_TOKEN and DASH_PASSWORD from the environment.

# Build stage: bundles the TypeScript in app/src into app/assets/js. Only its output goes into the image.
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json build.mjs ./
COPY app/src app/src
RUN npx tsc -p . && npm run build

FROM node:26-alpine
WORKDIR /srv/money

# Which build this is, e.g. "c78fd51 · 2026-09-30" (set by the GitHub workflow). Shown in Settings → About.
ARG MONEY_VERSION=""
ENV MONEY_VERSION="${MONEY_VERSION}"
# Port the gateway listens on inside the container (a non-root user needs one above 1023 on some hosts)
ENV LISTEN_PORT=80
# Where the most-used pages are kept (a few bytes). Mount a volume here to keep them across updates.
ENV MONEY_DATA=/data
ENV STATIC_ROOT=/srv/money/app NODE_ENV=production

COPY package.json ./
COPY gateway/*.ts gateway/
COPY gateway/static gateway/static
# The filing rule, shared with the app (gateway/filer.ts runs it as it is)
COPY app/src/core/filing.ts app/src/core/
COPY app/index.html app/404.html app/privacy.html app/ingest.js app/default.conf.template app/
# Stylesheet as it is, and the bundled scripts from the build stage, served from /assets/
COPY app/assets app/assets
COPY --from=build /src/app/assets/js app/assets/js

# Runs as any user (e.g. `user: "568:568"`): the only folder written to is /data, which is writable by everyone
RUN mkdir -p /data && chmod 1777 /data && rm -f gateway/*.test.ts
VOLUME /data

LABEL org.opencontainers.image.title="Money" \
      org.opencontainers.image.description="A modern, mobile-friendly frontend for Firefly III" \
      org.opencontainers.image.licenses="MIT"

EXPOSE 80
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:${LISTEN_PORT}/ || exit 1
CMD ["node", "gateway/gateway.ts"]
