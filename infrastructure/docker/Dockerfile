# Build from the repository root: docker build -f infrastructure/docker/Dockerfile --target api .
# The full node image includes the OpenSSL libraries that Prisma needs.
FROM node:22 AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run build

# Applies database migrations, then exits.
FROM build AS migrate
CMD ["npm", "run", "db:deploy"]

FROM node:22 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api apps/api
COPY apps/voice-gateway apps/voice-gateway
RUN npm ci --omit=dev --ignore-scripts --workspace @poeage/api --workspace @poeage/voice-gateway
USER node

FROM runtime AS api
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
COPY --from=build /app/apps/web/build apps/web/build
ENV WEB_BUILD_DIR=/app/apps/web/build
EXPOSE 3001
CMD ["node", "apps/api/server.js"]

FROM runtime AS voice-gateway
EXPOSE 3002
CMD ["node", "apps/voice-gateway/server.js"]
