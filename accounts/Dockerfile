# syntax=docker/dockerfile:1

# `gcloud run deploy --source accounts` builds this file. Node 22 from the official slim image,
# production dependencies only, a non-root user. A new file the service imports from outside src/
# goes in here and in .gcloudignore; accounts/test/config.test.mjs checks both.

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY copies.mjs titles.mjs countries.mjs place.js limits.mjs ./
USER node
# Cloud Run injects PORT; 8080 is the default `config.mjs` falls back to.
ENV PORT=8080
EXPOSE 8080
CMD ["node", "src/server.mjs"]
