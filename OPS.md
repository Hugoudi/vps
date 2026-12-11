# LiciteAgora — Runbook de Operações (ler PRIMEIRO em qualquer máquina)

Este arquivo é a memória operacional do projeto. Em um computador novo:
abra este arquivo, configure o acesso SSH abaixo, e peça ao agente:
"leia OPS.md e continue de onde parou".

## Acesso à VPS (KingHost)

```
Host:    191.252.159.139
Porta:   22490
Usuário: root
Auth:    SOMENTE chave (sem senha configurada)
Alias:   liciteagora-vps
Chave:   ~/.ssh/liciteagora-vps        (privada — copiar da máquina principal)
Pub:     ~/.ssh/liciteagora-vps.pub    (está no authorized_keys da VPS)
```

### ~/.ssh/config (bloco necessário)

```
Host liciteagora-vps
  HostName 191.252.159.139
  User root
  Port 22490
  IdentityFile ~/.ssh/liciteagora-vps
```

Teste: `ssh liciteagora-vps "hostname"` → deve responder sem pedir senha.

### Montar acesso em máquina nova (Windows)

```powershell
# 1. Copiar da máquina principal (pendrive/OneDrive/etc):
#    C:\Users\User\.ssh\liciteagora-vps  →  ~\.ssh\liciteagora-vps
# 2. Colar o bloco acima em ~\.ssh\config
# 3. Conferir permissão da chave (Explorer > propriedades > segurança
#    > só seu usuário) ou o OpenSSH recusa
# 4. ssh liciteagora-vps "hostname"
```

Alternativa mais segura: gerar chave nova na máquina nova
(`ssh-keygen -t ed25519`) e adicionar a pub no authorized_keys da VPS —
assim cada máquina tem credencial própria revogável.

## Layout na VPS

```
/opt/liciteagora/app        — código Next.js + .env.production (SECRETS)
/opt/liciteagora/run-cron.sh — wrapper dos crons (grava CronRun)
PM2: liciteagora-web        — app web (cluster, porta 3000)
PM2: painel-ops             — painel.liciteagora.com.br
Postgres: local da VPS      — DATABASE_URL no .env.production
Caddy: proxy 80/443         — logs em /var/log/caddy/access.log
Build:  cd /opt/liciteagora/app && npm run build && pm2 restart liciteagora-web
```

## Pipeline de prospecção (o sistema novo)

```
Celular Android (app phone-pipeline.apk) → probe SMTP real (porta 25)
  → reporta válidos/mortos via HTTPS + x-phone-key

Tabelas-chave:
  EmailValidado  — whitelist (mailbox confirmado, válido 30d) = ESTOQUE
  EmailOptOut    — blocklist (bounce/catchall/disposable/etc)
  AppSettings["prospeccao.lastLocalValidation"] — marcador da corrida

Rotas /api/phone/ (auth: header x-phone-key = PHONE_API_KEY no .env):
  stats · pending · report · command · version · apk
phone-command.json no app dir — fila de comando remoto
  {"id":N,"action":"validate","tier":"TODOS"}
Cron: 17 */3 * * * — enfileira validação a cada 3h (~1.600/dia)

APK: C:\Users\User\liciteagora\phone-pipeline.apk (build: android/)
     auto-update: bump versionCode → scp APK+phone-version.json → VPS

Disparo: POST /api/licitantes/prospeccao-pncp/enviar-emails
  {limite:100-1000, provider:"brevo", somenteValidados:true}
  (EMAIL_MARKETING_ENABLED=false na VPS — torneira fechada)
```

## Email: provedores

```
Transacional (clientes):  Resend — RESEND_API_KEY, webhook /api/email/webhook
Prospecção fria:          Brevo — BREVO_API_KEY, RESEND_DAILY_LIMIT=0 força
                          100% Brevo no disparo de prospecção
Webhook unificado:        /api/email/webhook?key=$BREVO_WEBHOOK_KEY
                          (aceita Resend via Svix E Brevo via ?key=)
```

## Pendências operacionais (ao retomar)

- [ ] Brevo: autorizar IP 191.252.159.139 em app.brevo.com/security/authorised_ips
- [ ] Brevo: registrar webhook pela API (eventos: bounce/blocked/invalid/
      spam/unsubscribed/delivered/opened/click)
- [ ] Brevo: verificar domínio remetente (go.liciteagora.com.br DKIM/SPF)
- [ ] DNS: criar subdomínio go.liciteagora.com.br p/ cold outreach
- [ ] SSH: PasswordAuthentication no (hardening)
- [ ] Rotacionar ?secret= do cron (exposto em access.log)
- [ ] 328 catchall/unverifiable PENDING no OutreachSequence (limpeza?)
- [ ] Painel: controles operacionais (botão disparo + volume + toggle)
- [ ] OutreachSequence vs ProspeccaoSequence — confirmar tabela real
- [ ] GazetteNotification: tabela dormente no Postgres (dropar?)

## Devin CLI na VPS (já instalado e logado)

```
Binário:  ~/.local/bin/devin (v3000.16.16, PATH no .bashrc)
Login:    FEITO — credentials stored (manual token flow)
Uso:      ssh liciteagora-vps → tmux new -A -s ops → cd app → devin
Launcher: C:\Users\User\liciteagora\LiciteAgora-Devin.bat
          (.bat com chave embutida — duplo clique entra direto;
          tratar como senha, contém a chave privada)
Nota:     browser-flow não funciona via SSH (localhost
          redirect) — login manual: devin auth login
          --force-manual-token-flow
```

## Histórico das sessões Devin

Summaries locais: C:\Users\User\AppData\Roaming\devin\cli\summaries\
Não migram sozinhos — por isso este arquivo existe. Ao trocar de máquina,
copie: projeto liciteagora\ + ~/.ssh/liciteagora-vps + este OPS.md basta
pra retomar 95% do contexto.
```
