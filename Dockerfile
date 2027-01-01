# syntax=docker/dockerfile:1
# The result is plain JavaScript and TypeScript, so it is built once on the build platform
# and copied into the image of every target architecture.
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY public public
COPY src src
RUN npm run build

# Node.js runs the TypeScript sources itself. The server needs no packages from npm.
FROM node:26-alpine
WORKDIR /app
COPY package.json ./
COPY src/shared src/shared
COPY src/server src/server
COPY --from=build /app/dist dist
RUN mkdir /data /backups && chown node:node /data /backups
ARG APP_VERSION=dev
ENV NODE_ENV=production APP_VERSION=$APP_VERSION
USER node
VOLUME /data /backups
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/server/main.ts"]
