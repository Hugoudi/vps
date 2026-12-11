#!/bin/sh
set -e

# ─── Sincronização de schema (opcional) ──────────────────────────────────────
# Por padrão NÃO roda automaticamente para evitar alterações acidentais em produção.
# Para habilitar na primeira subida ou após mudanças de schema:
#   adicione  RUN_DB_PUSH=true  no seu .env ou no environment do docker-compose.
#
# Uso manual:
#   docker compose exec app node_modules/.bin/prisma db push --skip-generate
# ─────────────────────────────────────────────────────────────────────────────

if [ "$RUN_DB_PUSH" = "true" ]; then
  echo "→ Sincronizando schema Prisma com o banco de dados..."
  node_modules/.bin/prisma db push --skip-generate
  echo "✓ Schema sincronizado."
fi

echo "→ Iniciando servidor Next.js..."
exec node server.js
