FROM node:22-alpine AS build

ARG BUILD_VERSION
ENV BUILD_VERSION=${BUILD_VERSION}
ENV NEXT_PUBLIC_APP_VERSION=${BUILD_VERSION}

COPY package.json /src/package.json
COPY package-lock.json /src/package-lock.json

WORKDIR /src
RUN npm ci

COPY . /src

RUN npm run build

FROM node:22-alpine AS migrate

WORKDIR /app
RUN chown node:node /app

USER node

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY --chown=node:node drizzle/ ./drizzle/
COPY --chown=node:node drizzle.config.ts ./
COPY --chown=node:node tsconfig.json ./
COPY --chown=node:node src/server/db/schema.ts ./src/server/db/schema.ts

ENTRYPOINT [ "./node_modules/.bin/drizzle-kit", "migrate" ]

FROM node:22-alpine AS app

WORKDIR /app
RUN mkdir -p /app/.next/cache && chown -R node:node /app

COPY --from=build --chown=node:node /src/.next/standalone /app
COPY --from=build --chown=node:node /src/.next/static /app/.next/static
COPY --from=build --chown=node:node /src/public /app/public
COPY --from=build --chown=node:node /src/fonts /app/fonts

USER node
EXPOSE 3000
ENV HOSTNAME=0.0.0.0
ENTRYPOINT [ "node", "server.js" ]
