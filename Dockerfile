# syntax=docker/dockerfile:1
# Workforce web app. Multi-stage, Next.js standalone output, non-root, state only in /data.
ARG NODE_IMAGE=node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV PNPM_HOME=/pnpm COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/company/package.json packages/company/
COPY site/package.json site/
RUN pnpm install --frozen-lockfile --filter workforce...

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 WORKFORCE_DATA_DIR=/data
WORKDIR /app
RUN groupadd --gid 10001 workforce \
 && useradd --uid 10001 --gid workforce --no-create-home --shell /usr/sbin/nologin workforce \
 && mkdir -p /data && chown workforce:workforce /data && chmod 700 /data
COPY --from=build --chown=root:root /app/.next/standalone ./
COPY --from=build --chown=root:root /app/.next/static ./.next/static
COPY --from=build --chown=root:root /app/src/server/db/migrations ./migrations
# Local builds may leave a .env in standalone output; the image must never carry one.
RUN rm -f /app/.env /app/.env.* && test ! -e /app/data \
 && extra="$(ls -A /app | grep -vxE '\.next|node_modules|package\.json|server\.js|src|migrations' || true)" \
 && { [ -z "$extra" ] || { echo "unexpected files in the image: $extra" >&2; exit 1; }; }
USER workforce
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login',{headers:{host:'127.0.0.1:3000'},redirect:'manual'}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
