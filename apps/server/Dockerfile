# syntax=docker/dockerfile:1

# --- build -------------------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

# Copia só os manifests primeiro: a camada de dependências só é reconstruída
# quando o package.json muda, não a cada alteração de código.
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain-core/package.json packages/domain-core/
COPY packages/sdk/package.json packages/sdk/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/server ./apps/server
COPY packages/contracts ./packages/contracts
COPY packages/domain-core ./packages/domain-core
COPY packages/sdk ./packages/sdk

RUN npm ci --workspace apps/server --include-workspace-root

# npm ci scoped to the server does not always materialize private workspace
# links in the legacy builder. Create the links explicitly before TypeScript
# resolves the shared packages.
RUN mkdir -p node_modules/@fitapp \
  && ln -sfn /app/packages/contracts node_modules/@fitapp/contracts \
  && ln -sfn /app/packages/domain-core node_modules/@fitapp/domain-core \
  && ln -sfn /app/packages/sdk node_modules/@fitapp/sdk

RUN npm run build --workspace packages/contracts --workspace packages/domain-core --workspace packages/sdk
RUN npm run build --workspace apps/server

# Reinstala só produção, descartando tsx/typescript da imagem final.
RUN npm ci --workspace apps/server --include-workspace-root --omit=dev

# --- runtime -----------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

# Não roda como root.
RUN addgroup -g 1001 app && adduser -u 1001 -G app -s /bin/sh -D app

# Em monorepo com workspaces as deps ficam hoisted em /app/node_modules,
# mas nem sempre: peer deps opcionais (ex.: drizzle-orm, que lista
# @opentelemetry/api e uma dezena de outros drivers como peer opcional) fazem
# o npm aninhar o pacote em apps/server/node_modules em vez de subir pra raiz.
# Copiar só a raiz deixa esses pacotes de fora silenciosamente — só quebra em
# runtime (ERR_MODULE_NOT_FOUND), não no build.
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json ./
COPY --from=build --chown=app:app /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build --chown=app:app /app/packages/contracts ./packages/contracts
COPY --from=build --chown=app:app /app/packages/domain-core ./packages/domain-core
COPY --from=build --chown=app:app /app/packages/sdk ./packages/sdk
COPY --from=build --chown=app:app /app/apps/server/dist ./apps/server/dist
COPY --from=build --chown=app:app /app/apps/server/assets ./apps/server/assets
COPY --from=build --chown=app:app /app/apps/server/package.json ./apps/server/
COPY --chown=app:app db ./db
COPY --chown=app:app scripts ./scripts
RUN mkdir -p node_modules/@fitapp \
  && ln -sfn /app/packages/contracts node_modules/@fitapp/contracts \
  && ln -sfn /app/packages/domain-core node_modules/@fitapp/domain-core \
  && ln -sfn /app/packages/sdk node_modules/@fitapp/sdk

USER app
EXPOSE 3000

# dumb-init não é necessário: o Node 22 já encaminha SIGTERM corretamente,
# e o index.ts trata o sinal para fechar o Fastify antes de sair.
CMD ["node", "apps/server/dist/index.js"]
