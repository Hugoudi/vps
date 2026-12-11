# Liciteagora — Guia do Agente

## Build & Dev

```bash
npm install
npm run dev          # Next.js dev server (porta 3000)
npx tsc --noEmit     # Typecheck
npm run build        # Build produção
```

## Banco de Dados

- Prisma + PostgreSQL
- `npx prisma generate` — gera o client
- `npx prisma db push` — sincroniza schema (sem migration)
- `npx prisma studio` — UI do banco

## Validação de Emails (Open-source + Resend)

Arquitetura híbrida em 2 camadas:

### Camada 1: Validação local (SMTP real + catch-all detection)

Script local que roda na sua máquina (porta 25 aberta) ANTES do envio.
Usa `lib/email-verifier/` (baseado em email-verify-api, MIT, open-source).

```bash
node scripts/validar-emails-local.cjs [data] [tier] [limite]

# Exemplos:
node scripts/validar-emails-local.cjs                    # ontem, tier A, 100 emails
node scripts/validar-emails-local.cjs 2026-09-08         # data específica
node scripts/validar-emails-local.cjs 2026-09-08 A 50    # tier A, máximo 50
```

O que o validador detecta:
- ❌ **Inválido** (mailbox not found, no MX, syntax error) → `EmailOptOut source=bounce`
- ⚠️ **Catch-all** (domínio aceita tudo, não confirma mailbox) → `EmailOptOut source=catchall`
- 🗑️ **Descartável** (temp mail) → `EmailOptOut source=disposable`
- ⏳ **Timeout** (servidor bloqueou probe) → não marca, Resend captura depois

Acurácia: ~56% dos bounces detectados antes do envio (testado com 9 emails reais).

### Camada 2: Webhook Resend (reativo, já implementado)

Depois do envio, se um email bouncear, o webhook do Resend captura:
- Hard bounce → `EmailOptOut source=bounce`
- Complaint (spam) → `EmailOptOut source=complaint`
- Soft bounce → loga mas não suprime (caixa cheia, temporário)

Arquivo: `app/api/email/webhook/route.ts`

### Camada 3: Filtro no envio (já implementado)

O endpoint `enviar-emails` carrega todos os `EmailOptOut` e filtra antes de enviar.
Não filtra por `source` — qualquer registro em `EmailOptOut` bloqueia o envio.

Arquivo: `app/api/licitantes/prospeccao-pncp/enviar-emails/route.ts` (linhas 650-658)

### Limitação do Resend

- Bounce rate deve ficar abaixo de **4%** (suspenção temporária se passar)
- Complaint rate deve ficar abaixo de **0.08%**
- Por isso, rodar o script local ANTES do envio reduz o bounce rate

### Arquivos

- `lib/email-verifier/` — validador open-source (SMTP + catch-all + disposable)
- `scripts/validar-emails-local.cjs` — script local de validação
- `app/api/email/webhook/route.ts` — webhook Resend (bounce/complaint)
- `app/api/licitantes/prospeccao-pncp/enviar-emails/route.ts` — envio (filtra EmailOptOut)

## Lead Scoring (Tier A/B/C/D)

- `lib/lead-scoring/score.ts` — função pura `calculateScore()`
- Score 0-100: volume (0-30) + valor (0-25) + recência (0-20) + frequência (0-15) + diversidade UFs (0-10) + bonus volume (0-5)
- Tier A: 75-100 | B: 50-74 | C: 25-49 | D: 0-24
- Endpoint: `GET /api/licitantes/prospeccao-pncp/by-tier` (score sobre histórico completo)

### Temporário: só tier A habilitado

Em `app/licitantes/page.tsx`, `TIERS_DESABILITADOS_TEMP = true` desabilita
B/C/D. Para reativar, mudar para `false`.

## Testes de Score

```bash
node test_score_a.cjs [YYYY-MM-DD]              # Conta tier A no banco
node test_validate_score_a.cjs [YYYY-MM-DD]     # Valida top 100 tier A
```

## Funil: separação humano vs bot

Gateways de email (SafeLinks, Proofpoint, Apple MPP) abrem os emails e clicam
nos links automaticamente — inflam `email:opened`/`clicked` e sessões do
Clarity. Proteções implementadas:

- `lib/visitor.ts` — classifica cada request/evento como `human`, `scanner`
  (UA de bot, ASN de datacenter via `x-vercel-ip-*`, clique <2min após envio)
  ou `self` (sessão autenticada — testes do dono)
- `data.visitorKind` no `FunnelEvent` rotula cada evento; `/api/admin/funnel`
  conta só humanos e expõe `botCounts` separado
- `signup:start` em `/convite` e `/signup` só dispara após gesto real
  (pointerdown/keydown/focusin); `convite:viewed` registra o load puro
- `signup:abandoned` só dispara para quem interagiu
- `middleware.ts` — geo-block: `x-vercel-ip-country != "BR"` → 403 em
  `/convite`, `/api/funnel/track`, `/api/auth/signup-token`
- `app/api/email/hp` — honeypot: link invisível (`display:none`) injetado nos
  templates de outreach; hit prova máquina e rotula retroativamente todos os
  eventos `email:*` do destinatário como scanner (`markEmailAsScanner`)
- Webhook detecta clique no honeypot pela URL e chama o mesmo retro-label;
  rajada de >=3 cliques/10min também classifica como scanner (`click_burst`)
- Ações críticas só via POST: `verify-email` GET só valida, POST confirma;
  `unsubscribe` GET renderiza página, POST descadastra
- `app/unsubscribe` — página pública de descadastro (antiga rota quebrada dos
  follow-ups); `?e=` redireciona para a página de confirmação da API
- `scripts/retrolabel-scanners.cjs` — rotula eventos históricos sem `visitorKind`
  (dry-run por padrão; `--apply` grava)

## Decisões de produto — 18/10/2026 (banca de 12 avaliações)

Consolidado após diagnóstico de produção e 12 avaliações independentes
(2 revisões de código, UX, persuasão, 2 personas de fornecedor, persona de
assessoria, competitiva, unit economics, GTM, ativação, risco/LGPD) somadas
ao veredito de marketing de 12/10 em `.marketing-os/`.

### O funil real
```
1.137 emails → 108 views (9,5%) → 23 signups (21%) → 4 viram o radar (18%)
→ 1 checkout → 0 pagos
```
Aquisição é forte; **ativação é o gargalo**. Não escalar envio antes de
resolver trial→valor.

### Posicionamento
**"A IA que lê o edital por você."** O radar é porta de entrada, não o
produto — alerta por palavra-chave é commodity (Alerta Licitação faz por
R$44,90 com 5.000+ fontes; ConLicitação cobra R$207-515 com robô de lances).
O que diferencia é a análise de edital: OCR em 3 camadas, extração de até 600
itens, parecer com riscos de desclassificação.

### Moats avaliados contra o banco (18/10)
| Candidato | Dado real | Veredito |
|---|---|---|
| Benchmark de preço por item | 318 linhas em `PncpItemPreco` | Não construído — não prometer |
| PCA (compra antes do edital) | 77.835 `PcaMatch` | Real, mas concorrentes já vendem |
| Acervo PNCP + aquisição | 168.155 contratos · 49.334 fornecedores · 6.443 órgãos | **Real e único** |

### Regras que não devem ser revertidas
- **Keywords nascem nacionais (uf=null).** Mudou em 11/11/2026 por decisão do
  dono: antes herdavam a UF do cadastro — o usuário não percebia a restrição.
  UF/cidade é escolha explícita em /config/radar. O controle de ruído agora é
  via `isJunkKeyword` (lib/keyword-filter.ts), obrigatório em TODO caminho de
  criação automática de keyword (signup, welcome/stream, welcome/auto-setup).
  Se o digest nacional ficar ruidoso demais, a saída é separar escopo
  email-vs-tela, não reverter o default.
- **Matching por palavra, não substring** (`matchesKeywordWord` em `lib/pncp.ts`).
- **Todo email de usuário existente usa magic link.** O digest diário é o
  email mais frequente e era o único ainda caindo no `/login`.
- **Prospecção fria NÃO pode usar o remetente transacional.** Use sempre
  `prospectFrom()`; `EMAIL_REMETENTE_EMAIL` deve apontar para um SUBDOMÍNIO
  separado (ex.: `convite@go.liciteagora.com.br`), verificado como domínio
  próprio no Resend. Queimar `liciteagora.com.br` derruba os alertas dos
  clientes pagantes — o produto inteiro é entregue por email.
- **Não prometer o que não existe.** `canUsePublicApi`, `canUseWhiteLabel`,
  `canUseMultiEmpresa` e `canUseAtas` estão definidas em `lib/plan-gates.ts`
  mas nunca são chamadas. API pública e white-label foram removidas da página
  de planos. Antes de anunciar qualquer feature, confira se o gate é chamado.
- **Cota de IA declarada.** Planos pagos eram ilimitados; um PDF escaneado
  custa US$0,30-1,50 em OCR com gpt-4o. Cotas: 40/150/500 por mês, e elas
  aparecem na página de planos.
- **A tela `/alerts` é global de propósito** — é o buscador de editais do
  Brasil. As keywords definem o que vai por EMAIL, não o que aparece na tela.

### Dívidas conhecidas (ordem de impacto)
1. IA não é demonstrada automaticamente no trial — 0 usos em toda a história.
   Plano: rodar a análise do melhor edital em background no signup e exibir no
   passo 3 do wizard.
2. WhatsApp é coletado no signup e nunca usado como canal de alerta;
   `lib/whatsapp.ts` só gera link de entrada. É o canal onde a PME está.
3. `GET /api/pncp-notifications` faz `groupBy` sem índice em `pncpId`; com
   ~8M linhas (1.000 clientes) a tela principal fica inviável.
4. `POST/DELETE /api/pncp-notifications` não filtram por organização.
5. Sem backup em produção: `lib/backup-service.ts` grava em `process.cwd()`
   (filesystem efêmero na Vercel) e `/api/cron/backup` não existe.
6. Sem alerta operacional ao dono quando cron/webhook falha.
7. Multi-CNPJ incompleto: alertas são por organização, não por empresa —
   bloqueia o segmento de assessorias (maior ticket, menor churn).

## Matriz de remetentes de email (não misturar)

Reputação de envio é por DOMÍNIO (DKIM `d=`), não por caixa. Mandar cold
outreach e cobrança do mesmo domínio significa que uma campanha ruim derruba
a entrega dos clientes pagantes — e o produto inteiro é entregue por email.

| Classe | Helper | Env | Domínio |
|---|---|---|---|
| Transacional (verify, reset, OTP, digest, alertas) | `FROM` | `EMAIL_FROM` | principal |
| **Ciclo de vida** (winback de trial, checkout pendente/abandonado) | `lifecycleFrom()` | `EMAIL_LIFECYCLE_EMAIL` | **principal** |
| **Prospecção fria** (D1 + cadência D4-D21) | `prospectFrom()` | `EMAIL_REMETENTE_EMAIL` | **subdomínio separado** |

`prospectFrom()` cai em `onboarding@liciteagora.com.br` por padrão — mesmo
domínio raiz do transacional. **Configure `EMAIL_REMETENTE_EMAIL` para um
subdomínio verificado no Resend** (ex.: `convite@go.liciteagora.com.br`) com
warm-up próprio, ou a separação é só nominal.

Os emails de ciclo de vida usavam `prospectFrom()` — ao configurar o
subdomínio frio eles herdariam reputação de cold email, justamente nos
emails de MAIOR intenção de compra do funil. Corrigido.

### Kill-switches
- `EMAIL_MARKETING_ENABLED` (default **false**) — só prospecção fria e winback
- `EMAIL_LIFECYCLE_ENABLED` (default **true**) — recuperação de checkout.
  Antes a recuperação estava atrás da flag de marketing, então o default
  desligado matava a cobrança de quem já tinha clicado em pagar.

### Antes de qualquer disparo em volume
1. `node scripts/validar-emails-local.cjs` — bounce > 4% suspende a conta no
   Resend; o validador pega ~56% dos bounces antes do envio
2. Confirmar que `EMAIL_REMETENTE_EMAIL` é o subdomínio, não o principal
3. Lotes pequenos primeiro (50-100) e conferir bounce/complaint antes de subir
