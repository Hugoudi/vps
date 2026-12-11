#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# LiciteAgora — Setup completo da VPS (KingHost Ubuntu 22.04/24.04)
#
# Uso (como root, na VPS recém-criada):
#   bash vps-setup.sh "<conteúdo da sua chave pública ssh>"
#
# Se não passar a chave pública, o login por senha continua ativo
# (fail2ban protege, mas o ideal é gerar a chave — ver RESGATE.md).
#
# O que este script faz:
#   1. Atualiza o sistema + unattended-upgrades
#   2. Cria usuário "deploy" (sudo) e instala a chave SSH
#   3. ufw: abre só 22, 80, 443
#   4. fail2ban para SSH
#   5. Swap de 2GB (segurança para picos)
#   6. PostgreSQL 17 — localhost-only, senha forte aleatória
#   7. Node.js 22 LTS + PM2
#   8. Caddy (HTTPS automático)
#   9. Backup diário do Postgres (cron 3h, retenção 14 dias)
#  10. Estrutura /opt/liciteagora + /etc/liciteagora (envs chmod 600)
#
# Ao final imprime as credenciais geradas — ANOTE NA HORA.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

PUBKEY="${1:-}"

if [ "$(id -u)" != "0" ]; then
  echo "ERRO: rode como root." >&2; exit 1
fi

echo "==> [1/10] Atualizando sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq
apt-get install -y -qq curl wget gnupg ufw fail2ban unattended-upgrades \
  ca-certificates rsync jq unzip logrotate

# upgrades de segurança automáticos
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

echo "==> [2/10] Usuário deploy + chave SSH"
if ! id deploy >/dev/null 2>&1; then
  useradd -m -s /bin/bash deploy
  usermod -aG sudo deploy
fi
mkdir -p /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
if [ -n "$PUBKEY" ]; then
  echo "$PUBKEY" > /home/deploy/.ssh/authorized_keys
  chmod 600 /home/deploy/.ssh/authorized_keys
  chown -R deploy:deploy /home/deploy/.ssh
  echo "    chave instalada para deploy"
else
  echo "    ATENÇÃO: sem chave pública — login por senha seguirá ativo"
fi

# sudo sem senha para deploy (operação; acesso segue via chave)
echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy
chmod 440 /etc/sudoers.d/deploy

echo "==> [3/10] Firewall (ufw)"
ufw --force reset >/dev/null 2>&1 || true
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "==> [4/10] fail2ban + hardening SSH"
cat > /etc/fail2ban/jail.local <<'EOF'
[sshd]
enabled = true
port = ssh
maxretry = 3
bantime = 1h
findtime = 10m
EOF
systemctl enable --now fail2ban >/dev/null 2>&1 || true

SSHD=/etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin yes/' $SSHD  # senha ativa por ora — travar pos-migracao
sed -i 's/^#\?MaxAuthTries.*/MaxAuthTries 3/' $SSHD
# PasswordAuthentication mantido (pedido do dono) — desligar pos-migracao
systemctl restart sshd || systemctl restart ssh || true

echo "==> [5/10] Swap 2GB"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

echo "==> [6/10] PostgreSQL 17 (localhost-only)"
if ! command -v psql >/dev/null 2>&1; then
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  . /etc/os-release
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] http://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list
  apt-get update -qq
  apt-get install -y -qq postgresql-17
fi

# localhost-only: garante que não escuta na internet
PGCONF=$(ls /etc/postgresql/17/main/postgresql.conf)
sed -i "s/^#\?listen_addresses.*/listen_addresses = 'localhost'/" "$PGCONF"
# tuning leve para VPS pequena (4GB)
cat >> "$PGCONF" <<'EOF'

# LiciteAgora tuning (VPS 4GB)
shared_buffers = 512MB
effective_cache_size = 1536MB
work_mem = 16MB
maintenance_work_mem = 128MB
max_connections = 60
EOF
systemctl restart postgresql

# usuário e banco da app — senha aleatória forte
DBPASS=$(openssl rand -hex 24 2>/dev/null || head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n' | head -c 48)
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN PASSWORD '${DBPASS}';
  ELSE
    ALTER ROLE app_user LOGIN PASSWORD '${DBPASS}';
  END IF;
END
\$\$;
SQL
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='liciteagora'" | grep -q 1 \
  || sudo -u postgres createdb -O app_user liciteagora

mkdir -p /etc/liciteagora
chmod 700 /etc/liciteagora
cat > /etc/liciteagora/db.env <<EOF
DATABASE_URL="postgresql://app_user:${DBPASS}@localhost:5432/liciteagora?schema=public&connection_limit=10"
DIRECT_URL="postgresql://app_user:${DBPASS}@localhost:5432/liciteagora?schema=public"
EOF
chmod 600 /etc/liciteagora/db.env

echo "==> [7/10] Node.js 22 + PM2"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1
  apt-get install -y -qq nodejs
fi
npm install -g pm2 >/dev/null 2>&1
sudo -u deploy pm2 startup systemd -u deploy --hp /home/deploy >/dev/null 2>&1 || true

echo "==> [8/10] Caddy"
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y -qq caddy 2>/dev/null || {
    curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=amd64" -o /usr/bin/caddy
    chmod +x /usr/bin/caddy
  }
fi
mkdir -p /etc/caddy
cat > /etc/caddy/Caddyfile <<'EOF'
# LiciteAgora — proxy reverso com HTTPS automático
# Edite o domínio quando o DNS apontar para esta VPS.
# liciteagora.com.br, www.liciteagora.com.br {
#     reverse_proxy 127.0.0.1:3000
# }
:80 {
    respond "LiciteAgora VPS ok" 200
}
EOF
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy 2>/dev/null || true

echo "==> [9/10] Backup diário do Postgres"
mkdir -p /var/backups/liciteagora
chmod 700 /var/backups/liciteagora
cat > /usr/local/bin/backup-liciteagora.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
source /etc/liciteagora/db.env
TS=$(date +%Y%m%d-%H%M)
OUT="/var/backups/liciteagora/liciteagora-${TS}.dump"
pg_dump "$DIRECT_URL" -Fc -f "$OUT"
gzip -9 -f "$OUT" 2>/dev/null || true
# retenção: 14 dias
find /var/backups/liciteagora -name "*.dump*" -mtime +14 -delete
echo "backup ok: ${OUT}.gz"
EOF
chmod +x /usr/local/bin/backup-liciteagora.sh
cat > /etc/cron.d/liciteagora-backup <<'EOF'
0 3 * * * root /usr/local/bin/backup-liciteagora.sh >> /var/log/liciteagora-backup.log 2>&1
EOF

echo "==> [10/10] Estrutura da aplicação"
mkdir -p /opt/liciteagora
chown -R deploy:deploy /opt/liciteagora
mkdir -p /var/liciteagora/files   # storage de certidões/PDFs (fora do banco!)
chown -R deploy:deploy /var/liciteagora

echo ""
echo "════════════════════════════════════════════════════════════"
echo " SETUP CONCLUÍDO"
echo "════════════════════════════════════════════════════════════"
echo " Banco criado. Credenciais em: /etc/liciteagora/db.env"
echo ""
cat /etc/liciteagora/db.env
echo ""
echo " Próximos passos: ver migration/RESGATE.md"
echo "════════════════════════════════════════════════════════════"
