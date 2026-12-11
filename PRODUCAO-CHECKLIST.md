# Checklist de Go-Live

## Segurança
- [ ] Rotacionar segredos (OpenAI, Stripe, Resend, banco, cron, worker)
- [ ] Confirmar que nenhum segredo real está em histórico público
- [ ] Definir política de rotação trimestral de credenciais

## Aplicação
- [ ] Build da aplicação em ambiente Linux
- [ ] Healthcheck da app em produção respondendo 200
- [ ] Proxy/Rate limit funcionando em rotas públicas e privadas

### Se rodar na Vercel
- [ ] Variáveis de ambiente configuradas no painel (Production)
- [ ] Cron jobs da Vercel ativos (`/api/cron/portais-scan` e `/api/cron/slo-portais`)
- [ ] Worker externo configurado e acessível por `SCRAPER_WORKER_URL`

## Scanner de Portais
- [ ] Worker Playwright com restart automático
- [ ] Healthcheck do worker respondendo 200
- [ ] Loop recorrente de scan ativo
- [ ] Relatório diário de portais gerado

## Banco de Dados
- [ ] Migrações revisadas e aplicadas (não depender só de db push)
- [ ] Backup diário testado
- [ ] Restore testado em ambiente separado

## Observabilidade
- [ ] Logs centralizados com retenção
- [ ] Alerta para queda de scan em 24h
- [ ] Alerta para aumento de erro por portal

## Comandos úteis
- Scan recorrente: npm run monitor:portais:loop
- Relatório diário: npm run monitor:portais:report
- Prontidão de produção: npm run prod:readiness
- Ver guia Vercel: VERCEL-PRODUCAO.md
