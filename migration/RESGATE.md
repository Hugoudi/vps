# Resgate Neon → VPS — Runbook de domingo 30/11

Reset da quota Neon: **domingo ~21h (Brasília)** = meia-noite UTC de 01/12.

## ANTES DE DOMINGO (sábado)

### 1. Gerar chave SSH no Windows (PowerShell):
```powershell
ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\liciteagora-vps
type $env:USERPROFILE\.ssh\liciteagora-vps.pub   # copia o conteúdo
```

### 2. Quando a KingHost liberar o acesso (IP + senha root):
```powershell
# testa o acesso
ssh root@IP_DA_VPS

# envia o kit (num segundo terminal, do diretório liciteagora)
scp migration/vps-setup.sh migration/dump-neon.sh root@IP_DA_VPS:/root/

# roda o setup colando a chave pública entre aspas
ssh root@IP_DA_VPS "bash /root/vps-setup.sh 'ssh-ed25519 AAAA...sua-chave'"
```
Depois disso: anotar o DATABASE_URL que o script imprime e
guardar `/etc/liciteagora/db.env` — é a senha do banco novo.

### 3. Preparar o deploy da app (sábado, paralelo):
- env vars da Vercel já estão em `.env.vercel-prod` — no domingo elas
  viram `/etc/liciteagora/app.env` na VPS com o DATABASE_URL novo
- DNS: descobrir onde liciteagora.com.br está registrado e garantir
  acesso ao painel ANTES de domingo (registro.br ou outro)

## DOMINGO ~21h — A OPERAÇÃO

### Etapa 1 — Resgate do banco (~30-60min)
```bash
ssh root@IP_DA_VPS
export NEON_DATABASE_URL="<string da Neon — está em .env.vercel-prod>"
bash /root/dump-neon.sh
```
Verificar contagens no final — User/Organization/PncpNotification
têm que bater com o esperado. Se der erro de quota ainda, esperar
30-60min e tentar de novo (o reset pode atrasar).

### Etapa 2 — App na VPS (decisão tomada: cutover completo)
Por quê cutover direto e não transição: a Vercel sai de IPs
aleatórios — não dá pra restringir o Postgres por IP, e abrir o
banco pra internet só com senha é o risco que estamos saindo.
Cutover numa noite só = banco NUNCA exposto.

```
1. git clone do repo na VPS (ou rsync do PC)
2. copiar env vars → /etc/liciteagora/app.env
   trocando DATABASE_URL/DIRECT_URL pelo localhost novo
3. npm ci + npx prisma generate + npm run build
   (VPS 4GB aguenta; se engasgar, build no GitHub Actions depois)
4. pm2 start npm --name liciteagora -- start
5. editar /etc/caddy/Caddyfile: descomentar o bloco do domínio
6. systemctl reload caddy
```

### Etapa 3 — DNS
```
No painel do registro: apontar A/AAAA de liciteagora.com.br
e www → IP da VPS. TTL baixo. Caddy emite o SSL sozinho
assim que o DNS propagar.
```

### Etapa 4 — Verificação ponta a ponta
```
□ site abre com HTTPS válido
□ login magic link funciona
□ radar carrega editais
□ checkout abre (e verificar credencial MP — suspeita pendente!)
□ pgrep pipeline: nada quebrado
```

### Etapa 5 — Guardar o dump
O arquivo /root/neon-resgate-*.dump fica na VPS até tudo validado.
Neon: NÃO cancelar nada ainda — esperar 1 semana de estabilidade.

## SE ALGO FALHAR
- dump não conecta: quota ainda não resetou — tentar a cada 30min
- restore quebra: rodar de novo (o script é idempotente — dropa e refaz)
- DNS não propaga: acesso temporário por http://IP_DA_VPS funciona
  pra testar app (Caddy responde :80)
- rollback: enquanto a Neon existir, nada é destrutivo — basta
  apontar o DATABASE_URL de volta
