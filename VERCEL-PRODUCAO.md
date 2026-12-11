# Produção na Vercel (App) + Worker Externo (Scraping)

Este projeto fica estável em produção com arquitetura híbrida:

1. **Vercel**: Next.js app + APIs de produto + rotas de cron
2. **Worker externo** (Railway/Render/Fly/VM): Playwright scraping

## 1. Variáveis de ambiente na Vercel
Defina no painel da Vercel (Production):

- `DATABASE_URL`
- `CRON_SECRET`
- `SCRAPER_WORKER_URL` (URL pública do worker, ex: `https://worker.seudominio.com`)
- `SCRAPER_WORKER_SECRET` (mesmo segredo no worker)
- `NEXT_PUBLIC_APP_URL` (URL pública da Vercel)
- `SLO_LOOKBACK_HOURS` (ex: `24`)
- `SLO_MIN_SUCCESS_RATE` (ex: `0.85`)
- `ALERT_WEBHOOK_URL` (opcional)

Gere segredos com:
```bash
npm run secrets:generate
```

## 2. Deploy do Worker
No serviço externo, faça:
```bash
npm --prefix scraper-worker ci
npm --prefix scraper-worker run build
SCRAPER_WORKER_SECRET=... npm --prefix scraper-worker run start
```

Healthcheck esperado:
`GET /health` retorna 200.

## 3. Cron jobs na Vercel
`vercel.json` já inclui:

- `/api/cron/portais-scan` a cada 30 minutos
- `/api/cron/slo-portais` a cada 30 minutos

Essas rotas usam `CRON_SECRET` via Authorization Bearer.

## 4. Pós deploy
Rode local contra produção:
```bash
npm run prod:readiness
npm run monitor:portais:report
npm run slo:check
```

## 5. Go/No-Go mínimo
- Worker `/health` respondendo 200
- `prod:readiness` sem falhas
- Pelo menos 1 scan completo com `portais > 0` e sem erros sistêmicos
- Alertas SLO testados (com webhook, se configurado)
