# The game with its server, as the GameHub starts it: one container per group.
# The build only makes plain JavaScript, so it runs once on the machine that builds, for all architectures.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json vite.config.ts vite.server.ts index.html ./
COPY src src
RUN npm run build

# The server is one file without dependencies.
FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/dist-server/server.mjs ./
COPY --from=build /app/dist dist
ENV NODE_ENV=production DIST=/app/dist
# The cluster only recognizes a number as non-root.
USER 1000
EXPOSE 8080
CMD ["node", "server.mjs"]
