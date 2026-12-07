# The garden web app: the Vite SPA plus the Hono server that serves it, data/ and the scan.
# Build from the repo root, so data/ and scan/ are in the context:
#   docker build -f web/Dockerfile -t garden-web .

# ---------- build: SPA into dist/, server into dist-server/ ----------
FROM node:22-alpine AS build
WORKDIR /repo/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# Type-checking the tests reads the data contract, so it sits beside web/ as in the repo.
COPY data/ /repo/data/
RUN npm run build

# ---------- runtime deps only ----------
FROM node:22-alpine AS deps
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---------- runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=8787 \
    GARDEN_DATA_DIR=/app/data \
    GARDEN_SCENE_PATH=/app/scan/scene.json \
    GARDEN_PHOTOS_DIR=/app/media/photos
WORKDIR /app/web
COPY --from=deps /app/web/node_modules ./node_modules
COPY --from=build /repo/web/package.json ./
COPY --from=build /repo/web/dist ./dist
COPY --from=build /repo/web/dist-server ./dist-server
# Read in place, as in the repo: the data contract and the scan with its textures.
COPY data/ /app/data/
COPY scan/scene.json scan/baseColor_*.webp /app/scan/
# The node image's unprivileged user; nothing here needs to be writable.
USER node
EXPOSE 8787
# GARDEN_API_TOKEN, GARDEN_WEB_PASSWORD and GARDEN_SESSION_SECRET come from the environment at run time.
CMD ["node", "dist-server/index.js"]
