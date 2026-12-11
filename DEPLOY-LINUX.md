# Deploy Linux (App + Worker + Scanner)

## 1. Preparação do servidor
- Ubuntu 22.04+
- Node.js 22 LTS
- PostgreSQL acessível
- Usuário de serviço, por exemplo `app`

## 2. Diretório e variáveis
1. Publicar código em `/opt/controle/app`.
2. Criar `.env` usando [.env.production.example](.env.production.example).
3. Gerar segredos:
`npm run secrets:generate`

## 3. Instalar e build
```bash
cd /opt/controle/app
npm ci
npm --prefix scraper-worker ci
npm --prefix scraper-worker run build
npm run prisma:generate
npm run build
```

## 4. Serviços systemd
Criar `/etc/systemd/system/liciteagora-worker.service`:
```ini
[Unit]
Description=LiciteAgora Scraper Worker
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/controle/app
EnvironmentFile=/opt/controle/app/.env
ExecStart=/usr/bin/npm --prefix scraper-worker run start
Restart=always
RestartSec=5
User=app

[Install]
WantedBy=multi-user.target
```

Criar `/etc/systemd/system/liciteagora-app.service`:
```ini
[Unit]
Description=LiciteAgora Next App
After=network.target liciteagora-worker.service

[Service]
Type=simple
WorkingDirectory=/opt/controle/app
EnvironmentFile=/opt/controle/app/.env
ExecStart=/usr/bin/npm run start
Restart=always
RestartSec=5
User=app

[Install]
WantedBy=multi-user.target
```

Criar `/etc/systemd/system/liciteagora-scan-loop.service`:
```ini
[Unit]
Description=LiciteAgora Portal Scan Loop
After=network.target liciteagora-app.service

[Service]
Type=simple
WorkingDirectory=/opt/controle/app
EnvironmentFile=/opt/controle/app/.env
ExecStart=/usr/bin/npm run monitor:portais:loop
Restart=always
RestartSec=10
User=app

[Install]
WantedBy=multi-user.target
```

Habilitar:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now liciteagora-worker liciteagora-app liciteagora-scan-loop
```

## 5. Verificações pós deploy
```bash
cd /opt/controle/app
npm run prod:readiness
npm run monitor:portais:report
npm run slo:check
```

## 6. Restore de backup (smoke test)
- Ver procedimento em [scripts/backup-restore-smoke.sh](scripts/backup-restore-smoke.sh).
