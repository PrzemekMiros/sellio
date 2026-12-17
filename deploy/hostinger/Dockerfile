# Build and test once with npm run build:hostinger, then package the artifacts.
# No source files or build-time secrets are copied into runtime images.

FROM node:24-bookworm-slim AS site
WORKDIR /app
ENV NODE_ENV=production WEB_ROLE=site
COPY dist-hostinger/site/ ./
COPY dist-hostinger/*.mjs ./
USER node
EXPOSE 8080
CMD ["node", "static.mjs"]

FROM node:24-bookworm-slim AS panel
WORKDIR /app
ENV NODE_ENV=production WEB_ROLE=panel
COPY dist-hostinger/panel/ ./
COPY dist-hostinger/*.mjs ./
USER node
EXPOSE 8080
CMD ["node", "static.mjs"]

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY dist-hostinger/runtime/ ./
USER node
EXPOSE 8080
CMD ["node", "api.mjs"]
