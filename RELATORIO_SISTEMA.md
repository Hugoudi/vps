# Relatório de Funcionalidades — LiciteAgora
> Gerado em: Abril/2026 | Versão analisada: commit df04442

---

## 1. Visão Geral

**LiciteAgora** é uma plataforma SaaS multi-tenant voltada para empresas que participam de licitações públicas no Brasil. Permite monitorar, preparar e gerenciar todo o ciclo de uma licitação — do edital ao empenho — com apoio de Inteligência Artificial e integração direta com o Portal Nacional de Contratações Públicas (PNCP/Gov.br).

**Stack técnica:**
- Next.js 16 App Router + TypeScript
- Prisma ORM + PostgreSQL (Neon)
- Tailwind CSS 4 + shadcn/ui
- OpenAI GPT-4o
- Stripe (billing)
- Redis (rate limiting / locks distribuídos)
- Vercel (deploy + cron jobs)

---

## 2. Módulos e Funcionalidades

### 2.1 Autenticação e Segurança
| Funcionalidade | Status | Observação |
|---|---|---|
| Login por e-mail + senha | ✅ Implementado | Session cookie HttpOnly |
| Verificação de e-mail | ✅ Implementado | Token expirável |
| Recuperação de senha | ✅ Implementado | Link por e-mail |
| 2FA por link (magic link) | ✅ Implementado | `/api/auth/login/verify` |
| Convite de usuário por e-mail | ✅ Implementado | `/api/auth/invite` |
| RBAC granular (permissões por ação) | ✅ Implementado | `requirePermission()` |
| Bloqueio de organização suspensa | ✅ Implementado | Status gate em `requirePermission` |
| Rate limiting por rota | ✅ Implementado | Redis + fallback in-memory |
| Logout global (todas as sessões) | ✅ Implementado | Cron `/api/cron/logout-all` |
| Audit log de ações | ✅ Implementado | `createAuditLog()` persistido no BD |

---

### 2.2 Scanner PNCP (Monitoramento de Editais)
| Funcionalidade | Status | Observação |
|---|---|---|
| Palavras-chave por organização | ✅ Implementado | Limite por plano (`maxKeywords`) |
| Scan diário automático (cron) | ✅ Implementado | `/api/cron/pncp-scan` via Vercel Cron |
| Busca por `contratacoes/publicacao` | ✅ Implementado | `fetchPncpDelta` — janela de datas |
| Busca por propostas abertas | ✅ Implementado | `fetchPncpOpenProposals` |
| Deduplicação de notificações | ✅ Implementado | `pncpNotification` com refId único |
| Alerta por e-mail | ✅ Implementado | Enviado ao encontrar match |
| Alerta por Telegram | ✅ Implementado | `sendTelegramMessage` por chatId |
| Vínculo de conta Telegram | ✅ Implementado | `/api/telegram/link` + webhook `/start <token>` |
| Lock distribuído (Redis) | ✅ Implementado | Evita execução dupla do cron |
| Scan manual | ✅ Implementado | `/api/pncp-scan` (trigger manual) |
| Visualização de notificações | ✅ Implementado | `/api/pncp-notifications` |
| Preview de edital PNCP | ✅ Implementado | `/api/pncp-preview` |
| Itens de contratação PNCP | ✅ Implementado | `/api/pncp-itens` |

---

### 2.3 Licitações e Propostas
| Funcionalidade | Status | Observação |
|---|---|---|
| Listagem de licitações | ✅ Implementado | Com filtros e paginação |
| Detalhes de licitação | ✅ Implementado | Inclui itens, empresa, datas |
| Importação de edital (PDF/texto) | ✅ Implementado | `/api/import-jobs` — extração de texto |
| Análise de edital com IA (GPT-4o) | ✅ Implementado | Resumo, riscos, requisitos de habilitação |
| Criação de proposta | ✅ Implementado | Gate de plano: mínimo LICITANTE |
| Itens da proposta com cotação | ✅ Implementado | Valor orçado × valor de venda |
| Geração de proposta PDF | ✅ Implementado | Template HTML → PDF |
| Sugestão de preço de mercado | ✅ Implementado | `/api/proposal-items/[id]/suggest` |
| Painel de propostas | ✅ Implementado | Listagem com valor total calculado |
| Monitor de lances em tempo real | ✅ Implementado | Ver 2.5 |

---

### 2.4 IA e Documentos Jurídicos
| Funcionalidade | Status | Observação |
|---|---|---|
| Análise de edital com GPT-4o | ✅ Implementado | Identificação de riscos, requisitos, objeto |
| Geração de impugnação ao edital | ✅ Implementado | Com jurisprudência real (TCU, TCE) integrada |
| Parecer jurídico com IA | ✅ Implementado | `/api/pareceres` |
| Declarações automáticas | ✅ Implementado | Modelos configuráveis por organização |
| Prompt personalizado (Agência) | ✅ Implementado | `/api/prompt-configs` — plano AGENCIA |
| Log de uso de tokens (IA) | ✅ Implementado | `AiUsageLog` por organização/usuário |

---

### 2.5 Monitor de Pregão (Chat em Tempo Real)
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de monitor com URL | ✅ Implementado | Suporta LICITANET, BLL, COMPRASNET, BEC-SP, etc. |
| Pooling de eventos do chat | ✅ Implementado | Cron `/api/cron/bid-monitor-poll` |
| Alertas por palavras-chave | ✅ Implementado | `alertKeywords` no monitor |
| Histórico de eventos | ✅ Implementado | `BidMonitorEvent` com mensagens e timestamps |
| Relay de mensagens | ✅ Implementado | `/api/monitors/relay` |

---

### 2.6 ATAs de Registro de Preços
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de ATA | ✅ Implementado | Gate de plano: mínimo EQUIPE |
| Itens da ATA com quantidades | ✅ Implementado | Controle de saldo empenhado/entregue |
| Alertas de vencimento | ✅ Implementado | Cron `/api/cron/ata-alerts` — e-mail automático |
| Gestão de adesões (carona) | ✅ Implementado | `/api/atas/[id]/adesoes` |
| Vínculo com empenhos | ✅ Implementado | Deducts `quantidadeEmpenhada` por ATA item |
| Painel de saldo em aberto | ✅ Implementado | Query BI `ata_items_open` |

---

### 2.7 Empenhos
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de empenho | ✅ Implementado | Gate plano EQUIPE |
| Itens do empenho | ✅ Implementado | Valor unitário, total, marca, modelo |
| Registro de entregas | ✅ Implementado | `CommitmentDelivery` com quantidade e data |
| Alertas de empenhos pendentes | ✅ Implementado | Filtro `saldoQuantidade >= 0.01` no BI |

---

### 2.8 Contratos
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de contratos | ✅ Implementado | Gate plano EQUIPE |
| Aditivos de contrato | ✅ Implementado | `/api/contratos/[id]/aditivos` |
| Vínculo com licitação | ✅ Implementado | Referência ao bid/processo |

---

### 2.9 Certidões de Habilitação
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de certidões | ✅ Implementado | Gate plano LICITANTE |
| Upload de arquivo | ✅ Implementado | `/api/certidoes/[id]/arquivo` |
| Alertas de vencimento | ✅ Implementado | Cron `/api/cron/certidao-alerts` |

---

### 2.10 Empresas (CNPJs)
| Funcionalidade | Status | Observação |
|---|---|---|
| Cadastro de empresas | ✅ Implementado | Limite por plano (`maxCompanies`) |
| Dados de endereço completo | ✅ Implementado | CNPJ, endereço, cidade, CEP |
| Multi-empresa (Agência) | ✅ Implementado | Gate plano AGENCIA — gerenciar CNPJs de clientes |

---

### 2.11 Inteligência de Mercado
> **Todas as rotas foram migradas para a API pública do PNCP (Gov.br) como fonte de dados.**

| Funcionalidade | Fonte de Dados | Status |
|---|---|---|
| **Radar de Órgãos** — órgãos que mais repetem licitações, intervalo médio e data estimada da próxima | PNCP externo | ✅ Implementado |
| **Top Nichos por Região** — ranking de nichos por UF com volume, preço médio e tendência | PNCP externo | ✅ Implementado (novo) |
| **Preços por Região** — heatmap de valores estimados por UF, maisCaroEm/maisBaratoEm | PNCP externo | ✅ Implementado (migrado) |
| **Análise de Concorrentes** — ranking de órgãos por volume, variação de valores, aggressividade | PNCP externo | ✅ Implementado (migrado) |
| **Pesquisa por CNPJ** — histórico de preços por fornecedor | MarketPrice (interno) | ✅ Implementado |
| **Sugestão de preço** — estatísticas (min/max/avg/percentis) por descrição | MarketPrice (interno) | ✅ Implementado |
| **Oportunidades no PCA** — itens do Plano de Contratações Anuais que batem com keywords | PNCP externo (cron) | ✅ Implementado |

**Lógica de inferência de nicho** (usado em Radar de Órgãos e Top Nichos):
- TI, Saúde, Mobiliário, Limpeza, Alimentos, Construção, Veículos, Papelaria, Serviços
- Fallback: primeiro termo relevante do objeto da compra

**Cálculo de tendência** (Top Nichos):
- Compara ocorrências nos últimos 90 dias vs 90 dias anteriores
- `>20%` → alta | `<-20%` → queda | demais → estável

---

### 2.12 BI e Relatórios
| Funcionalidade | Status | Observação |
|---|---|---|
| Motor de queries customizadas (BI) | ✅ Implementado | POST `/api/bi/query` com dimensions + metrics + filters |
| Tabelas disponíveis no BI | ✅ | `commitments`, `atas`, `ata_items_open`, `commitment_items_open`, `proposals`, `licitacoes`, `companies` |
| Agregações (sum, count, avg, min, max) | ✅ Implementado | Linha de TOTAL automática |
| Relatórios salvos | ✅ Implementado | `/api/bi/reports` |
| Templates de relatório | ✅ Implementado | HTML template por `entityType` |
| Exportação de relatório | ✅ Implementado | Geração via template |

---

### 2.13 Módulo Financeiro
| Funcionalidade | Status | Observação |
|---|---|---|
| Transações financeiras | ✅ Implementado | Gate plano EQUIPE |
| Contas bancárias | ✅ Implementado | `/api/bank-accounts` |
| Dashboard financeiro | ✅ Implementado | Integrado ao BI |

---

### 2.14 Saúde de Órgãos (Órgão Saúde)
| Funcionalidade | Status | Observação |
|---|---|---|
| Score de saúde de órgão licitante | ✅ Implementado | Pontuação baseada em métricas PNCP |
| Card visual com indicadores | ✅ Implementado | Componente `orgao-saude-card.tsx` |

---

### 2.15 Portais Externos
| Funcionalidade | Status | Observação |
|---|---|---|
| Scan automático de portais | ✅ Implementado | Cron `/api/cron/portais-scan` |
| SLO de portais (uptime) | ✅ Implementado | Cron `/api/cron/slo-portais` |
| Alertas de portal | ✅ Implementado | `/api/portal-alertas` |
| Gestão de portais (admin) | ✅ Implementado | `/api/admin/portais` |

---

### 2.16 Backup e Restore
| Funcionalidade | Status | Observação |
|---|---|---|
| Geração de backup (JSON) | ✅ Implementado | Gate OTP de uso único (expires em X min) |
| Restore de backup | ✅ Implementado | Transação Prisma com upsert |
| Dados cobertos | ✅ | `companies`, `promptConfigs`, `reportTemplates`, `appSettings` |
| Agendamento automático de backup | ✅ Implementado | `ensureBackupAutoSchedulerStarted()` |

---

### 2.17 Billing (Stripe)
| Funcionalidade | Status | Observação |
|---|---|---|
| Planos pagos via Stripe | ✅ Implementado | MONITOR, LICITANTE, EQUIPE, AGENCIA |
| Trial de 7 dias | ✅ Implementado | Checkout público com trial |
| Portal do cliente Stripe | ✅ Implementado | Gerencia assinatura/cartão |
| Webhooks Stripe | ✅ Implementado | `customer.subscription.*` → atualiza BD |
| Upgrade/downgrade de plano | ✅ Implementado | Checkout com `lineItems` por plano |
| Log de webhooks Stripe | ✅ Implementado | `/api/admin/webhook-logs` |

---

### 2.18 Painel Administrativo (Super Admin)
| Funcionalidade | Status | Observação |
|---|---|---|
| Dashboard de stats globais | ✅ Implementado | Total orgs, usuários, licitações |
| Gestão de organizações | ✅ Implementado | Alterar plano, suspender, listar |
| Feature flags | ✅ Implementado | Liga/desliga features por flag |
| Audit logs globais | ✅ Implementado | Todas as ações do sistema |
| Monitor de capacidade | ✅ Implementado | CPU, memória, BD |
| Gestão de portais | ✅ Implementado | CRUD de portais externos |
| Logs de webhook | ✅ Implementado | Histórico de eventos Stripe |
| White-label | ✅ Implementado | Logo própria por organização |

---

### 2.19 Extensão de Navegador
| Funcionalidade | Status | Observação |
|---|---|---|
| Login via extensão | ✅ Implementado | `/api/extension-login` — retorna token temporário |
| Monitor via extensão | ✅ Implementado | `/api/extension-monitors` |
| Token de extensão | ✅ Implementado | `/api/extension-token` e `/api/users/me/extension-token` |

---

### 2.20 API Pública (v1)
| Funcionalidade | Status | Observação |
|---|---|---|
| Gateway stub | ✅ Scaffolded | Bearer token `lic_live_*` |
| Feature flag de ativação | ✅ Implementado | `publicApiEnabled` |
| Endpoints planejados | ⏳ Pendente | `/api/v1/bids`, `/api/v1/atas`, `/api/v1/proposals`, `/api/v1/monitors` |
| Rate limit por plano | ✅ Documentado | FREE 100/dia, PRO 1000/dia, ENTERPRISE ilimitado |

---

## 3. Hierarquia de Planos

```
FREE → MONITOR → LICITANTE → EQUIPE → AGENCIA
```

| Funcionalidade | FREE | MONITOR | LICITANTE | EQUIPE | AGENCIA |
|---|---|---|---|---|---|
| Visualizar licitações | ✅ | ✅ | ✅ | ✅ | ✅ |
| Scanner PNCP (keywords) | ❌ | ✅ (3 kw) | ✅ ilimitado | ✅ | ✅ |
| IA (análise, proposta, impugnação) | ❌ | ❌ | ✅ | ✅ | ✅ |
| Telegram | ❌ | ❌ | ✅ | ✅ | ✅ |
| Certidões | ❌ | ❌ | ✅ | ✅ | ✅ |
| ATAs / Empenhos / Contratos | ❌ | ❌ | ❌ | ✅ | ✅ |
| BI / Relatórios | ❌ | ❌ | ❌ | ✅ | ✅ |
| Monitor de pregão | ❌ | ❌ | ❌ | ✅ | ✅ |
| Multi-empresa | ❌ | ❌ | ❌ | ❌ | ✅ |
| White-label | ❌ | ❌ | ❌ | ❌ | ✅ |
| Prompt personalizado | ❌ | ❌ | ❌ | ❌ | ✅ |
| API pública | ❌ | ❌ | ❌ | ❌ | ✅ |
| Usuários | 1 | 1 | 3 | 10 | ilimitado |
| Empresas (CNPJs) | 1 | 1 | 1 | 3 | ilimitado |

---

## 4. Jobs Automáticos (Cron — Vercel)

| Cron | Frequência | Descrição |
|---|---|---|
| `/api/cron/pncp-scan` | 1x/dia | Scan de editais PNCP por keywords |
| `/api/cron/pca-scan` | Configurável | Scan do Plano de Contratações Anuais |
| `/api/cron/ata-alerts` | Diário | Alertas de vencimento de ATAs |
| `/api/cron/certidao-alerts` | Diário | Alertas de vencimento de certidões |
| `/api/cron/bid-monitor-poll` | Frequente | Polling de chat de pregões |
| `/api/cron/portais-scan` | Diário | Scan de portais externos |
| `/api/cron/slo-portais` | Diário | Monitoramento de uptime de portais |
| `/api/cron/cleanup-audit-logs` | Semanal | Limpeza de logs antigos |
| `/api/cron/cleanup-files` | Semanal | Limpeza de arquivos orphaned |
| `/api/cron/logout-all` | Configurável | Logout forçado de todas as sessões |

---

## 5. Integrações Externas

| Integração | Finalidade | Status |
|---|---|---|
| **PNCP (Gov.br)** | Fonte de dados de licitações e contratações | ✅ Ativa |
| **OpenAI GPT-4o** | IA para análise, propostas, impugnações, pareceres | ✅ Ativa |
| **Stripe** | Pagamentos e assinaturas | ✅ Ativa |
| **Telegram Bot API** | Notificações em tempo real | ✅ Ativa |
| **Redis (Upstash)** | Rate limiting e locks distribuídos | ✅ Ativa |
| **Neon PostgreSQL** | Banco de dados principal | ✅ Ativa |
| **Vercel** | Hospedagem, edge functions, cron | ✅ Ativa |

---

## 6. Pontos de Atenção e Oportunidades de Melhoria

### 6.1 Pendências Técnicas
| Item | Prioridade | Descrição |
|---|---|---|
| API Pública v1 | Média | Endpoints planejados mas não implementados (`/api/v1/bids`, `/api/v1/atas`, etc.) |
| `by-cnpj` ainda usa MarketPrice interno | Baixa | Pode ser enriquecido com dados PNCP |
| `suggest` usa MarketPrice interno | Baixa | Depende de volume de dados importados |
| `any` remanescente no BI | Baixa | `/api/bi/query` tem `let data: any[]` e uso de `any` em loops |

### 6.2 Oportunidades de Evolução
| Item | Impacto | Descrição |
|---|---|---|
| Histórico de preços por item PNCP | Alto | Cruzar `objetoCompra` com `valorTotalEstimado` por período para série temporal |
| Notificação push (PWA) | Médio | Complementar Telegram com push nativo |
| Exportação CSV/Excel do BI | Alto | Muito solicitado por usuários de planilha |
| Mapa visual de calor (by-region) | Médio | SVG mapa do Brasil com intensidade por UF |
| Cache de respostas PNCP | Alto | Evitar chamadas repetidas dentro da mesma hora — Redis TTL 30min |
| Score de proposta vs concorrentes | Alto | Cruzar preço da proposta com dados de Análise de Concorrentes |

---

## 7. Resumo Executivo

O **LiciteAgora** é um produto maduro e bem estruturado, cobrindo todo o ciclo de vida de uma empresa licitante:

1. **Descoberta** — Scanner PNCP com alertas automáticos
2. **Análise** — IA para edital, impugnação e parecer jurídico
3. **Execução** — Proposta digital com precificação inteligente
4. **Gestão** — ATAs, empenhos, contratos, certidões
5. **Inteligência** — Mercado, preços, concorrentes, nichos — todos via PNCP
6. **Financeiro** — BI, relatórios, transações

A principal vantagem competitiva é a **integração nativa com o PNCP** como fonte única de verdade para dados de mercado, eliminando dependência de bases internas desatualizadas.

---
*Relatório gerado por análise de código-fonte do repositório `Hugoudi/liciteagora`.*
