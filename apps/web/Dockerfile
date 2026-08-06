# syntax=docker/dockerfile:1

FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain-core/package.json packages/domain-core/
COPY packages/sdk/package.json packages/sdk/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm ci --workspace apps/web --include-workspace-root

# NEXT_PUBLIC_* são inlined no bundle durante o build; precisam existir aqui,
# e não adianta passá-las só em runtime.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_TELEMETRY_DISABLED=1

COPY apps/web ./apps/web
RUN npm run build --workspace apps/web

# --- runtime -----------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup -g 1001 app && adduser -u 1001 -G app -s /bin/sh -D app

# Deps hoisted no root do monorepo; pasta local do workspace pode não existir.
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json ./
COPY --from=build --chown=app:app /app/apps/web/.next ./apps/web/.next
COPY --from=build --chown=app:app /app/apps/web/public ./apps/web/public
COPY --from=build --chown=app:app /app/apps/web/package.json ./apps/web/
COPY --from=build --chown=app:app /app/apps/web/next.config.mjs ./apps/web/

USER app
WORKDIR /app/apps/web
EXPOSE 3001

CMD ["npx", "next", "start", "-p", "3001"]
