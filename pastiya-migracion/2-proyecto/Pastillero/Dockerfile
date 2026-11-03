# syntax=docker/dockerfile:1

# Imagen del backend del pastillero. Multi-stage: las devDependencies y el codigo
# TypeScript no llegan a la imagen final.

FROM node:22-alpine AS base
# Prisma necesita openssl para detectar el engine correcto en Alpine.
# ffmpeg normaliza los audios de WhatsApp/Telegram a WAV 16 kHz mono antes de transcribir (spec §9).
RUN apk add --no-cache openssl ffmpeg
WORKDIR /app
ENV NODE_ENV=production

# --- Dependencias completas (incluye devDependencies para poder compilar) ------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --include=dev

# --- Compilacion ---------------------------------------------------------------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# --- Runtime -------------------------------------------------------------------
FROM base AS runtime

# `prisma` es dependencia de produccion a proposito: el contenedor corre
# `prisma migrate deploy` al arrancar (ver docker/entrypoint.sh).
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npx prisma generate && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && chown -R node:node /app

USER node
EXPOSE 3000

# El healthcheck pega a /ready, que chequea las dependencias (ADR 0008).
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD wget --quiet --spider http://127.0.0.1:${PORT:-3000}/ready || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "dist/server.js"]
