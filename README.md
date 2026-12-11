MVP de sistema de licitações com importação de documentos, IA de interpretação e sugestão de proposta, catálogo de produtos e ATA com controle de empenhos/entregas.

## Stack
- Next.js 16 (App Router) + TypeScript
- Prisma + PostgreSQL
- TailwindCSS + componentes shadcn-like
- React Hook Form + Zod (validadores nos endpoints)
- Upload local em `/uploads` + hash SHA-256
- Extração: `pdf-parse` para PDF e `mammoth` para DOCX (DOC simples placeholder)
- IA: provider OpenAI opcional com fallback determinístico

## Subir ambiente
```bash
cd app
cp .env.example .env               # adicione OPENAI_API_KEY se quiser IA online
docker compose up -d               # PostgreSQL
npm install
npx prisma generate
npm run db:push
npm run dev
```

App em http://localhost:3000

## Fluxos
- Importação: /imports
	- POST /api/import-jobs → upload file → /extract → /parse (IA) → /confirm
	- Dedup por (orgao+numeroProcesso) ou (orgao+numeroEdital+ano) no parse/confirm
- Licitações: /bids, detalhe /bids/[id]
- Proposta: /bids/[id]/proposal (gera itens de proposta e botão "IA Sugestão")
- Catálogo: /catalog CRUD simples
- ATA: POST /api/atas (a partir de proposta VENCIDA) e detalhe /atas/[id]
- Empenhos: POST /api/empenhos; entregas: POST /api/empenhos/[id]/deliveries
- Alertas: POST /api/cron/ata-alerts (chamado por cron externo)

## Deploy em produção

### Vercel (recomendado)
```bash
cd app
npx vercel --prod
```

Importante:
- Configure todas as envs obrigatórias no dashboard da Vercel (veja `.env.example`).
- Use plano Pro para `maxDuration: 300` nos crons e endpoints longos.
- Conecte o banco via connection pooler (Neon Pooler / PgBouncer) — `connection_limit=2` já está no `lib/db.ts`.
- As migrations rodam automaticamente no build via `npm run build`.

### Docker (self-hosted)
```bash
cd app
cp .env.example .env
# edite .env com senhas fortes
docker compose up -d
```

## Testes
```bash
npm run test
```
Cobrem: health check, autenticação, saldos de ATA, restrição de IA a produtos do catálogo, alertas de vencimento.

## Segurança
- Autenticação via cookie `sessionToken` (httpOnly, secure em produção).
- RBAC com permissões granulares por usuário.
- Rate limiting com Redis (Upstash) ou fallback in-memory.
- Middleware bloqueia rotas não públicas e aplica rate limit por IP.
- Cron jobs protegidos por `CRON_SECRET` via header `Authorization: Bearer`.

## Estrutura de dados (Prisma)
- ImportJob, FileAsset, Bid, BidItem
- ProductCatalog
- Proposal, ProposalItem (iaSuggestion json + suggestedProductId + suggestionStatus)
- Ata, AtaItem, Commitment (Empenho), CommitmentItem, CommitmentDelivery
- AtaAlert

## Exemplos de payload
- Criar import job:
```json
{ "orgao": "Prefeitura X", "numeroProcesso": "123/2024" }
```
- Upload: `POST /api/import-jobs/{id}/files` (multipart field `file`)
- Gerar ATA:
```json
{ "proposalId": "...", "dataInicio": "2024-01-01", "dataFim": "2024-12-31", "diasAviso": [60,30,15,7] }
```
- Empenho:
```json
{ "ataId": "...", "items": [{ "ataItemId": "...", "quantity": 10 }] }
```
- Entrega:
```json
{ "deliveries": [{ "commitmentItemId": "...", "quantity": 5, "invoiceNumber": "NF123" }] }
```
