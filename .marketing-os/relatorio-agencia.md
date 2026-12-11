# Relatório Completo da Aplicação — LiciteAgora
**Data:** 12/10/2026 · **Método:** 6 agentes especialistas (agency-agents) auditando o código real
**Auditors:** CTO (backend-architect) · CPO (product-manager) · Growth (growth-hacker) · CFO (chief-financial-officer) · CS (customer-success-manager) · Sales (gov-digital-presales)

---

## Veredito executivo

| Área | Nota | Diagnóstico |
|---|---|---|
| Aquisição | **8/10** | Máquina sofisticada e provada (1.137 → 23 signups, 0 complaints) |
| Saúde técnica | **5,5/10** | Fundamentos bons; PC local como infra de prod, dedup quebrado, uploads frágeis |
| Experiência | **4/10** | Aha do welcome evapora: feed nasce vazio, paywall em loop, /success 404 |
| Conversão | **1/10** | Cadência morta (gate), win-back dead code, trial no plano errado |
| Retenção | **4/10** | Alertas operacionais funcionam; pós-trial é penhasco de silêncio |
| Pricing/Finanças | **5/10** | Escada boa, mas: checkout cobra errado, trial vende plano errado, Pix anual sem expiração |

**Síntese:** aquisição é de elite, produto entrega valor real (alertas funcionam), e a conversão está quebrada por bugs concretos e corrigíveis — não por falta de demanda. O funil morre em 4 pontos de código, não de mercado.

---

## 🔴 Os 10 bugs críticos (achados reais no código)

| # | Bug | Arquivo | Efeito |
|---|---|---|---|
| 1 | **Dedup de marketing quebrado** — `AuditLog` com `userId:"system"` viola FK → write falha em silêncio → upsell pode disparar email diário pra mesma org | `trial-lifecycle/route.ts:371-380` + `signup/route.ts:334` | Risco de complaint ≥0.08% → **Resend suspende a conta = canal de aquisição morre** |
| 2 | **Paywall em loop** — SUSPENDED → `/config/plan` → layout → `/blocked` → "Ver planos" → volta ao loop | `components/layout.tsx:241` (PUBLIC não inclui /config/plan) | **Usuário expirado NÃO consegue pagar** |
| 3 | **`/dashboard` não existe** — checkout/success e boas-vindas redirecionam pra 404 | `checkout/success/page.tsx:16,52` | Cliente que ACABOU DE PAGAR cai em erro |
| 4 | **`checkout-signup` cobra R$397 rotulado "Profissional"** (que custa R$197) | `checkout-signup/route.ts:27` | Overcharge de R$200 — risco consumerista |
| 5 | **Trial roda em FREE** (3 keywords, IA capada) — não demonstra o Profissional que a landing vende | `signup/route.ts:314` | Produto vendido ≠ produto experimentado |
| 6 | **Lifecycle gate auto-derrotante** — D1-D7 exigem retorno >12h; quem não volta é quem precisa | `trial-lifecycle/route.ts:81-87` | 0 emails de cadência pro cohort inteiro |
| 7 | **Welcome não persiste o radar** — `welcome/scan` mostra editais mas não grava `PncpNotification` → app nasce vazio | `api/welcome/scan` | **Causa raiz do "0 retornos"** — o aha evapora |
| 8 | **Win-back pós-trial é dead code** — busca `status="TRIAL"` vencido, mas cron já virou SUSPENDED | `trial-lifecycle:392-406` | O email mais forte ("perdeu N editais") nunca sai |
| 9 | **`maybeRecoverAbandonedSignup` nunca é chamada** | `lib/signup-recovery.ts` vs `funnel/track` | Leads a 1 clique da conversão abandonados sem recuperação |
| 10 | **Zero email pós-pagamento** — webhook ativa mas não confirma | `webhook-mp/route.ts` | Melhor momento do cliente passa mudo |

### Bugs secundários relevantes
- `subscription.paused/failed` não suspende — assinatura falha continua ACTIVE (sem dunning)
- Cancelamento bloqueia na hora, contradizendo "ativo até o fim do período" (risco CDC)
- Pix anual à vista sem `planExpiresAt` → nunca re-cobra (vazamento ano 2)
- `ata-alerts` não manda email (só in-app) — alerta de maior valor sem canal
- `SUSPENDED` para de receber TODOS os alertas → penhasco pós-trial
- `ESSENCIAL` R$97 é tier zombie — existe no código, nunca é vendido (RESOLVIDO: plano removido)
- Isolamento tenant: `getBidsList` retorna dados de todas orgs se `organizationId` null
- Uploads (certidões/imports) gravam em filesystem efêmero Vercel — quebrado em prod
- 12 rotas de cron fora do `vercel.json` (dependem de PC local / cron-job.org)
- `contract-alerts` exige `cnpj` na org mas CNPJ é opcional no signup
- `expired=true` banner diz "fale com suporte" em vez de "assine agora"

---

## ✅ O que está funcionando (e é acima da média)

- **Cold outreach:** dados 100% reais do PNCP (não inventa), email-dossiê do próprio lead, blur-gate de concorrentes mascarados no servidor, lead scoring A-D, filtro R$5k-500k (sweet spot PME), proteção reputacional 3 camadas (preflight + SMTP probe + webhook)
- **Anti-bot de elite:** honeypot + visitorKind + geo-block + retro-label — métricas confiáveis
- **Onboarding técnico:** auto-setup configura keywords por CNAE+objetos, detecta concorrentes, sincroniza ATAs — sozinho
- **Alertas de valor contínuo:** contract-alerts (68 emails enviados), certidao-alerts, digest PNCP — retenção pós-pago funciona
- **Sync de vitórias NOVO:** contract-alerts agora materializa ATA/Contrato/Empenho no app antes do email (implementado hoje)
- **Billing:** webhook assinado + reconcile diário + idempotência — arquitetura correta
- **LGPD:** List-Unsubscribe one-click, opt-out por POST (anti-scanner), disclaimer Lei 14.133 no email

---

## 📐 Decisões de produto a tomar

1. **Trial = PROFESSIONAL por 7d** (CFO+CPO): mostrar o produto vendido. 1 momento "premium" EMPRESARIAL (1 ATA gerada) em vez de liberar tudo — resolve a assimetria de gate
2. **Um checkout só**: consolidar no Brick embutido (CPO+CFO) — 3 caminhos fragmentam e o Pro redirect abandona
3. **ESSENCIAL**: matar ou lançar de verdade como âncora R$97 (CFO recomenda lançar — captura a objeção de preço)
4. **Persistir radar no D0** (CPO): welcome/scan grava PncpNotification → feed nasce populado → provável causa-raiz do "0 retornos"
5. **Win-back SUSPENDED** (Growth+CS): `status IN ("TRIAL","SUSPENDED")` — 2 linhas que recuperam 5-15% dos expirados
6. **Email pós-pagamento** (CS): confirmação + "o que acontece agora" no webhook approved
7. **Health score diário** (CS): job ~100 linhas com dados existentes → email pro dono só com 🟡/🔴

---

## 💰 Unit economics (CFO)

```
Custo fixo:    ~R$350-600/mês   (Vercel + Neon + emails)
Margem bruta:  ~92-95%          (MP 1-5% + IA + share infra)
Break-even:    2-4 assinantes
CAC implícito: R$600-1.800      (cold email manual ~20h/sem)
LTV estimado:  ~R$4.900         (25m × R$210 × 93%)
LTV/CAC:       2,7x-8x          viável se conversão ≥8%

Projeção MRR (23 signups/sem, churn 4%/mês):
  5% conv:  mês 3 ~R$2.9k  mês 6 ~R$5.6k  mês 12 ~R$10k
  10% conv: mês 3 ~R$5.7k  mês 6 ~R$11k   mês 12 ~R$20k
  15% conv: mês 3 ~R$8.6k  mês 6 ~R$17k   mês 12 ~R$30k
```

---

## 🎯 Plano de ação consolidado (ordem de execução)

### HOJE (antes de terça 9h)
- [ ] **Fix gate lifecycle** — D6/D7 passam sem `usedAfterSignup`
- [ ] **Fix win-back** — aceitar SUSPENDED na janela 30d
- [ ] **Fix paywall loop** — `/config/plan` na lista PUBLIC do layout
- [ ] **Fix `/dashboard` → `/`** em checkout/success + boas-vindas
- [ ] **Fix `checkout-signup`** R$397 → R$197 (ou Empresarial)
- [ ] **Agendar crons faltantes** no vercel.json (trial-lifecycle, checkout-recovery, competitor-won-alert)
- [ ] **Verificar `EMAIL_MARKETING_ENABLED=true`** em produção
- [ ] **Blitz WhatsApp** — medsaude + 12 trials vencendo + leads quentes (script pronto do Sales)

### ESTA SEMANA
- [ ] Persistir `welcome/scan` → `PncpNotification` (radar nasce cheio)
- [ ] Fix dedup marketing (tabela própria, não AuditLog — urgentíssimo antes de upsell rodar)
- [ ] Email pós-pagamento no webhook approved
- [ ] Wire `maybeRecoverAbandonedSignup` no `signup:abandoned`
- [ ] Migrar `outreach-followup` pra Vercel (remover early-return)
- [ ] Banner `expired=true` → "assine e reative agora"
- [ ] Email de ATA vencendo (hoje só in-app)
- [ ] Trial vira PROFESSIONAL explicitamente
- [ ] `db push` das colunas `pncpControle` + testar sync de wins

### MÊS 1
- [ ] Health score diário + alerta interno pro dono
- [ ] Dead-man switch do pipeline local (heartbeat → alerta)
- [ ] Object storage real (Vercel Blob) pra uploads
- [ ] Trial → PROFESSIONAL; ESSENCIAL R$97 como entrada
- [ ] `planExpiresAt` + dunning de falha de pagamento
- [ ] Consumir `/api/meu-desempenho/valor-entregue` num card do dashboard
- [ ] LIA de legítimo interesse + ajuste `/privacidade` (prospecção B2B)
- [ ] Hot-lead trigger: `email:opened` ≥3/48h → alerta pro operador

---

## Números que o founder acompanha semanalmente

1. **`checkout:completed` ÷ `signup:complete`** da semana (north star — hoje 0/22)
2. **Pagantes líquidos + churn** (ACTIVE ganhos − perdidos, incl. involuntário)
3. **Custo por signup** (emails enviados ÷ signups × custo)
4. **`skippedInactive` por dia** (prova de que o gate parou de suprimir)
5. **`valueDelivered7d` por org** (PncpNotification — radar sem matches = churn anunciado)

*Consolidado de 6 relatórios de especialista — detalhes em cada seção original.*
