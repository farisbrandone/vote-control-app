# Une seule recette, deux images : « api » (serveur et tâches de base de données) et « web ».
FROM node:24-alpine AS sources
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/commun/package.json packages/commun/
RUN npm ci --no-audit --no-fund
COPY . .

FROM sources AS construction-api
RUN npm run build -w @vote/api && npm prune --omit=dev -w @vote/api --include-workspace-root

FROM sources AS construction-web
# /api est servi directement par Caddy ; cette adresse ne sert que de secours.
ENV STANDALONE=1 API_URL=http://api:4100 NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @vote/web

FROM node:24-alpine AS api
ENV NODE_ENV=production HOST=0.0.0.0 PHOTOS_DIR=/photos
WORKDIR /app
RUN mkdir /photos && chown node:node /photos
COPY --from=construction-api /app/package.json ./
COPY --from=construction-api /app/node_modules ./node_modules
COPY --from=construction-api /app/packages ./packages
COPY --from=construction-api /app/apps/api/package.json ./apps/api/
COPY --from=construction-api /app/apps/api/dist ./apps/api/dist
COPY --from=construction-api /app/db ./db
COPY --from=construction-api /app/data ./data
USER node
EXPOSE 4100
CMD ["node", "apps/api/dist/main.js"]

FROM node:24-alpine AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3100 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=construction-web /app/apps/web/.next/standalone ./
COPY --from=construction-web /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=construction-web /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3100
CMD ["node", "apps/web/server.js"]
