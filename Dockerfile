FROM node:22-slim

# pnpm comes from the version pinned in package.json ("packageManager").
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/client/package.json apps/client/
COPY e2e/package.json e2e/
COPY apps/server/package.json apps/server/
COPY packages ./packages

# Only the server and the workspace packages it depends on. Dev dependencies stay: `start` runs through tsx.
RUN pnpm install --frozen-lockfile --filter "@spf/server..."

COPY apps/server ./apps/server
WORKDIR /app/apps/server
USER node
ENV PORT=2567
EXPOSE 2567
CMD ["node", "--import", "tsx", "src/index.ts"]
