# syntax=docker/dockerfile:1
FROM node:24.18.0-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts

FROM dependencies AS migration
COPY drizzle.config.ts ./
COPY drizzle ./drizzle
COPY src/lib/db/schema.ts src/lib/db/url.ts ./src/lib/db/
COPY src/lib/imdb ./src/lib/imdb
COPY src/lib/media ./src/lib/media
COPY src/lib/services/async.ts src/lib/services/tmdb-images.ts src/lib/services/provider-network.ts src/lib/services/provider-normalize.ts src/lib/services/safe-fetch.ts src/lib/services/tvmaze.ts ./src/lib/services/
COPY src/lib/providers/trakt-api.ts src/lib/providers/policy.ts src/lib/providers/contracts.ts src/lib/providers/watchmode.ts src/lib/providers/adapters.ts ./src/lib/providers/
COPY deploy ./deploy
USER node
CMD ["npm", "run", "db:migrate"]

FROM dependencies AS build
ARG TMDB_IMAGE_BASE_URL=https://image.tmdb.org/t/p
ENV TMDB_IMAGE_BASE_URL=$TMDB_IMAGE_BASE_URL
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build

FROM node:24.18.0-bookworm-slim AS runtime
LABEL org.opencontainers.image.source="https://github.com/mshojaei77/reprise"
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
