FROM node:22-bookworm-slim AS base

WORKDIR /app

COPY package*.json ./

FROM base AS test

RUN npm ci

COPY . .

FROM base AS production

ENV NODE_ENV=production

RUN npm ci --omit=dev && npm cache clean --force

# Sólo el código de la aplicación: sin pruebas, datos de prueba ni archivos .env.
COPY --chown=node:node src ./src
COPY --chown=node:node frontend ./frontend
# Esquema de MySQL y el script que lo aplica al arrancar.
COPY --chown=node:node db ./db
COPY --chown=node:node scripts/initSchema.js ./scripts/initSchema.js

USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Crea las tablas que falten (idempotente), crea el primer administrador si
# están ADMIN_EMAIL y ADMIN_PASSWORD (y no hay usuarios) e inicia el servidor.
# Un MySQL administrado como el de Railway no ejecuta los scripts de
# docker-entrypoint-initdb.d.
CMD ["sh", "-c", "node scripts/initSchema.js && node src/bootstrapAdmin.js && exec node src/server.js"]
