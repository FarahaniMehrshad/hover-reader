FROM node:24.22-bookworm-slim

ENV HOST=0.0.0.0

WORKDIR /app
COPY package.json server.js claude.js codex.js cli.js request.js db.js ./
COPY public ./public

RUN mkdir -p /app/data && chown node:node /app/data
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 4321}/api/ipa`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
