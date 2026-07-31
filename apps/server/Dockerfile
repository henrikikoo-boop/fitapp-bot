# syntax=docker/dockerfile:1

# --- build -------------------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

# Copia só os manifests primeiro: a camada de dependências só é reconstruída
# quando o package.json muda, não a cada alteração de código.
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm ci --workspace apps/server --include-workspace-root

COPY apps/server ./apps/server
RUN npm run build --workspace apps/server

# Reinstala só produção, descartando tsx/typescript da imagem final.
RUN npm ci --workspace apps/server --include-workspace-root --omit=dev

# --- runtime -----------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

# Não roda como root.
RUN addgroup -g 1001 app && adduser -u 1001 -G app -s /bin/sh -D app

# Em monorepo com workspaces as deps ficam hoisted em /app/node_modules —
# apps/server/node_modules normalmente não existe.
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json ./
COPY --from=build --chown=app:app /app/apps/server/dist ./apps/server/dist
COPY --from=build --chown=app:app /app/apps/server/package.json ./apps/server/
COPY --chown=app:app db ./db
COPY --chown=app:app scripts ./scripts

USER app
EXPOSE 3000

# dumb-init não é necessário: o Node 22 já encaminha SIGTERM corretamente,
# e o index.ts trata o sinal para fechar o Fastify antes de sair.
CMD ["node", "apps/server/dist/index.js"]
