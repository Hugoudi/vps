#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# LiciteAgora — Resgate Neon → VPS (rode NA VPS, como root)
#
# Uso:
#   export NEON_DATABASE_URL="postgresql://user:pass@ep-....neon.tech/neondb?sslmode=require"
#   bash dump-neon.sh
#
# O que faz:
#   1. pg_dump completo da Neon (formato custom, comprimido)
#   2. Restore no Postgres local
#   3. Corrige ownership para app_user
#   4. Verificação: conta linhas das tabelas principais e compara
#
# Segurança: a string da Neon NÃO fica gravada — vem da variável de ambiente
# e o dump fica em /root com permissão restrita.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

if [ -z "${NEON_DATABASE_URL:-}" ]; then
  echo "ERRO: defina NEON_DATABASE_URL antes de rodar." >&2
  echo '  export NEON_DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require"' >&2
  exit 1
fi

TS=$(date +%Y%m%d-%H%M)
DUMP="/root/neon-resgate-${TS}.dump"

echo "==> [1/4] Extraindo da Neon (pode levar 10-40min — rede datacenter)"
echo "    destino: $DUMP"
# sanitiza params do Prisma (schema/pgbouncer nao sao libpq) — forca sslmode
NEON_CLEAN=$(echo "$NEON_DATABASE_URL" | sed 's/?.*//')
pg_dump "${NEON_CLEAN}?sslmode=require" -Fc -f "$DUMP" --no-owner --no-privileges

SIZE=$(du -h "$DUMP" | cut -f1)
echo "    dump concluído: $SIZE"

echo "==> [2/4] Restaurando no Postgres local"
# limpa schema público caso já exista algo (idempotente)
sudo -u postgres psql -d liciteagora -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
sudo -u postgres pg_restore -d liciteagora --no-owner --no-privileges "$DUMP" 2>&1 \
  | grep -v "^pg_restore: warning" | tail -5 || true

echo "==> [3/4] Corrigindo ownership para app_user"
sudo -u postgres psql -d liciteagora -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO app_user', r.tablename);
  END LOOP;
  FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO app_user', r.sequence_name);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;
SQL

echo "==> [4/4] Verificação — contagens das tabelas principais"
sudo -u postgres psql -d liciteagora <<'SQL'
SELECT 'User' tabela, count(*) FROM "User"
UNION ALL SELECT 'Organization', count(*) FROM "Organization"
UNION ALL SELECT 'PncpNotification', count(*) FROM "PncpNotification"
UNION ALL SELECT 'FunnelEvent', count(*) FROM "FunnelEvent"
UNION ALL SELECT 'WaSalesLead', count(*) FROM "WaSalesLead"
UNION ALL SELECT 'Certidao', count(*) FROM "Certidao"
UNION ALL SELECT 'Bid', count(*) FROM "Bid"
UNION ALL SELECT 'PncpItemPreco', count(*) FROM "PncpItemPreco"
ORDER BY 1;
SQL

echo ""
echo "════════════════════════════════════════════════════════════"
echo " RESGATE CONCLUÍDO — compare as contagens com o esperado"
echo " Dump preservado em: $DUMP (não apague até validar tudo)"
echo " Próximo passo: apontar DATABASE_URL da Vercel para esta VPS"
echo " (ver migration/RESGATE.md etapa 3)"
echo "════════════════════════════════════════════════════════════"
