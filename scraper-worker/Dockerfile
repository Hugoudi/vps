# syntax=docker/dockerfile:1

# Imagem oficial do Playwright com Chromium pré-instalado
FROM mcr.microsoft.com/playwright:v1.50.0-noble

WORKDIR /app

# Instalar dependências primeiro (camada cacheável)
COPY package.json ./
RUN npm install --omit=dev

# Instalar Playwright browsers
RUN npx playwright install chromium --with-deps

# Copiar código-fonte e compilar
COPY tsconfig.json ./
COPY src/ ./src/
RUN npm install typescript --save-dev && npx tsc

# Remover devDependencies após build
RUN npm prune --omit=dev

# Variáveis de ambiente com padrões seguros
ENV NODE_ENV=production
ENV PORT=4000
ENV SCRAPER_WORKER_SECRET=""

# Expor porta
EXPOSE 4000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://localhost:4000/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["node", "dist/index.js"]
