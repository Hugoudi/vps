# ─── Stage 1: Dependências (inclui build tools para canvas nativo) ─────────────
FROM node:20-slim AS deps

# Libs do sistema necessárias para compilar o módulo nativo `canvas`
RUN apt-get update && apt-get install -y --no-install-recommends \
      libcairo2-dev \
      libpango1.0-dev \
      libjpeg-dev \
      libgif-dev \
      librsvg2-dev \
      libpixman-1-dev \
      python3 \
      make \
      g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json* .npmrc ./
COPY prisma ./prisma
RUN npm ci

# ─── Stage 2: Build da aplicação ───────────────────────────────────────────────
FROM deps AS builder

WORKDIR /app
COPY . .

# Gera o Prisma Client para o target linux (necessário para o container)
RUN npx prisma generate

# Build Next.js com output standalone (imagem de produção compacta)
RUN npm run build

# ─── Stage 3: Imagem de produção ───────────────────────────────────────────────
FROM node:20-slim AS runner

# Libs de runtime para canvas + openssl para Prisma
RUN apt-get update && apt-get install -y --no-install-recommends \
      libcairo2 \
      libpango-1.0-0 \
      libjpeg62-turbo \
      libgif7 \
      librsvg2-2 \
      libpixman-1-0 \
      openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production

# Usuário sem privilégios de root
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

# Copia o output standalone do Next.js (inclui apenas o necessário para produção)
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Schema Prisma (necessário para o CLI dentro do container)
COPY --from=builder /app/prisma ./prisma

# CLI do Prisma (devDep — copiado explicitamente para o container poder rodar db push)
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/.bin/prisma ./node_modules/.bin/prisma

# Diretórios de dados persistentes
RUN mkdir -p uploads backup && chown -R nextjs:nodejs uploads backup

COPY --chown=root:root docker-entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
