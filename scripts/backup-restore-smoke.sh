#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   DATABASE_URL=... BACKUP_FILE=/path/backup.dump TEST_DB_NAME=controle_restore_test ./scripts/backup-restore-smoke.sh

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL não definido"
  exit 1
fi

if [[ -z "${BACKUP_FILE:-}" ]]; then
  echo "BACKUP_FILE não definido"
  exit 1
fi

TEST_DB_NAME="${TEST_DB_NAME:-controle_restore_test}"

echo "[restore-smoke] Criando base temporária: ${TEST_DB_NAME}"
createdb "${TEST_DB_NAME}" || true

echo "[restore-smoke] Restaurando backup: ${BACKUP_FILE}"
pg_restore -d "${TEST_DB_NAME}" "${BACKUP_FILE}"

echo "[restore-smoke] Validando tabelas chave"
psql "postgresql:///${TEST_DB_NAME}" -c "\dt" >/tmp/restore_tables.txt
cat /tmp/restore_tables.txt | head -n 40

echo "[restore-smoke] Limpando base temporária"
dropdb "${TEST_DB_NAME}" || true

echo "[restore-smoke] OK"
