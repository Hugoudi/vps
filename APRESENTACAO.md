# Controle — Plataforma de Gestão de Licitações Públicas
### Apresentação Completa do Sistema · v3.0 · Março 2026

---

## 1. O que é o LiciteAgora?

**LiciteAgora** é um SaaS (Software como Serviço) multi-tenant para empresas fornecedoras que participam de licitações públicas no Brasil. O sistema centraliza **todo o ciclo de vida de um processo licitatório**: desde a descoberta de oportunidades no PNCP até a análise de editais com IA, montagem de propostas, controle de ATAs, empenhos, certidões e entregas.

**Nenhum concorrente entrega o ciclo completo. O LiciteAgora entrega.**

**Público-alvo:**
- Empresas privadas que vendem para prefeituras, estados e autarquias
- Escritórios de assessoria em licitações
- Distribuidoras, fornecedores de TI, construtoras, prestadoras de serviços ao setor público

**Modelo de receita:** Assinatura mensal — FREE / PRO R$ 497/mês / ENTERPRISE sob consulta

---

## 2. Problema resolvido

| # | Problema do mercado | Como o LiciteAgora resolve |
|---|---|---|
| 01 | Oportunidades perdidas por falta de monitoramento do PNCP | Scanner PNCP com alertas diários por keyword |
| 02 | Sessão de pregão encerrada sem o usuário saber | Monitor de Pregão em tempo real com alertas por keyword no chat |
| 03 | Editais com 50–300 páginas em PDF para ler manualmente | IA extrai e analisa automaticamente em segundos |
| 04 | Propostas montadas em Excel com risco de erro | Tabela editável no sistema com cálculo automático |
| 05 | Perda de contratos por ATA vencida | Alertas visuais por urgência (verde / amarelo / vermelho) |
| 06 | Empenhos sem rastreamento centralizado | Módulo de empenhos vinculado à ATA e à entrega |
| 07 | Licitação perdida por certidão vencida | Carteira de certidões com alertas automáticos por e-mail |
| 08 | Risco de participar de licitação de órgão insolvente | Análise de saúde financeira do órgão via CNPJ antes de participar |
| 09 | Informação dispersa em e-mails e planilhas | Dashboard único com todos os indicadores em tempo real |

---

## 3. Módulos do sistema

### 3.1 Dashboard (Início)
- Contadores em tempo real: licitações, ATAs, propostas, empenhos ativos
- Alertas visuais: ATAs vencidas, ATAs vencendo em breve, empenhos atrasados
- Relatórios BI fixados (acesso rápido aos gráficos mais usados)
- Permissões granulares por card (cada usuário vê o que foi autorizado)

---

### 3.2 🆕 Scanner PNCP (`/alerts`)

**O ponto de entrada do ciclo: descoberta de oportunidades antes da concorrência.**

O PNCP (Portal Nacional de Contratações Públicas) concentra todas as licitações federais, estaduais e municipais. O Scanner roda diariamente às 10h e varre as publicações do dia anterior.

**Funcionamento:**
1. Usuário cadastra **palavras-chave** de interesse (ex: "cadeiras ergonômicas", "serviços de TI", "notebooks")
2. Filtro opcional por **UF** e **valor máximo** para refinar os resultados
3. Scanner busca o delta diário da API pública do PNCP (zero custo, zero autenticação)
4. Matching case-insensitive e normalizado (sem acentos) no objeto da licitação
5. Notificações persistidas com **deduplicação automática** — nunca envia a mesma licitação duas vezes
6. Alerta por **e-mail** com objeto, órgão, UF, valor estimado e link direto
7. Interface web com badge de **novas notificações** e polling a cada 30 segundos
8. Botão **"Importar edital"** leva direto para `/imports` com a URL pré-preenchida

**Dados exibidos por alerta:**
- Keyword que gerou o match
- Objeto completo da licitação
- Órgão licitante + UF
- Valor total estimado
- Data de publicação
- Link para o portal PNCP
- Status: nova / lida / importada

**Arquitetura:**
- API PNCP pública (zero custo, zero auth, zero rate limit declarado)
- `@@unique([organizationId, pncpId])` — idempotente, nunca duplica
- Distributed lock Redis — seguro em ambientes serverless
- Processamento em memória — sem escrita em disco

**Limites:** Até 50 keywords por organização. Soft-delete mantém histórico de notificações.

---

### 3.3 🆕 Monitor de Pregão (`/monitor`)

**Inteligência em tempo real na sessão — enquanto o pregão acontece.**

Plataformas de pregão eletrônico exibem um chat público durante a sessão. O Monitor acompanha esse chat em intervalos configuráveis e dispara alertas quando palavras-chave críticas aparecem.

**Plataformas suportadas:**
Licitanet · BLL Compras · ComprasNet · Compras Públicas · BEC-SP · Licitar Digital · Outro

**Funcionamento:**
1. Usuário cria um monitor com URL da sessão, plataforma e keywords de alerta
2. Cron roda a **cada 1 minuto** (Vercel cron)
3. Fetch da página, extração do chat, hash SHA-256 para detectar mudança
4. Se mudou: diff de mensagens, detecção de keywords
5. Alerta por **e-mail** com tabela de mensagens novas, remetente e horário
6. Histórico completo de eventos por monitor
7. Status em tempo real: Online / Offline / Aguardando

**Arquitetura para escala:**
- **Deduplicação de URLs**: múltiplos monitores na mesma URL → 1 único fetch
- **Lotes com concorrência limitada**: 20 URLs/lote, 5 paralelos → ~1.2s por lote
- **Rate limit por domínio**: max 2 req/s por portal
- **Distributed lock Redis** (Upstash): evita execuções sobrepostas e emails duplicados
- **Filtro SQL com intervalo**: nenhum monitor polado antes da hora é carregado — sem full table scan
- **Painel de capacidade** (`/admin/monitor-capacity`): métricas de performance por rodada

---

### 3.4 Importação com IA (`/imports`)

**Fluxo completo de entrada de um novo edital:**
1. Upload de um ou múltiplos PDFs simultâneos
2. Extração automática de texto com conversão de imagem (OCR)
3. IA (GPT-4 / OpenAI) processa o conteúdo e gera:
   - Dados estruturados do edital (órgão, processo, modalidade, data)
   - Lista de itens com descrição, unidade, quantidade e código
   - Parecer jurídico completo em **8 blocos estruturados**
4. Preview em abas antes de confirmar a importação
5. Criação automática de Licitação + vínculo com a empresa
6. **Deduplicação inteligente**: detecta editais duplicados por órgão + processo

**Blocos do parecer jurídico gerado pela IA:**

| Bloco | Conteúdo |
|---|---|
| Bloco 1 | Identificação e objeto |
| Bloco 2 | Objeto detalhado |
| Bloco 3 | Habilitação jurídica |
| Bloco 4 | Qualificação econômico-financeira |
| Bloco 5 | Qualificação técnica |
| Bloco 6 | Sanções e vedações |
| Bloco 7 | Condições de pagamento |
| Bloco 8 | Alertas e pontos críticos |

---

### 3.5 Licitações (`/bids`)
- Listagem completa de todos os processos
- Tabela com filtros, ordenação e busca
- Dados: órgão, nº do processo, modalidade, data, empresa vinculada
- Acesso direto à proposta e ao parecer da licitação

---

### 3.6 Saúde Financeira do Órgão (`/bids/[id]` — painel integrado)
- Consulta automática via CNPJ do órgão licitante
- Dados SICONFI: receitas, despesas, dívida consolidada
- **Classificação de risco: Baixo / Moderado / Alto / Crítico / Sem dados**
- Avisos automáticos sobre irregularidades detectadas
- Cache persistido no banco (sem consultas duplicadas)

---

### 3.7 Pareceres Jurídicos (`/licitacoes`)
- Visualização dos 8 blocos do parecer gerado pela IA
- Expansão inline por bloco
- Histórico vinculado à importação original

---

### 3.8 Propostas (`/proposals`)
- Tabela editável de itens com preço de custo, venda, margem e total
- Importação de itens via Excel (planilha .xlsx)
- Geração de **proposta comercial em PDF** no formato exigido em licitações
- Sugestão automática de produtos do catálogo pela IA
- Cálculo automático de valores totais

---

### 3.9 ATAs de Registro de Preços (`/atas`)
- Registro de ATAs com data de início e fim de vigência
- **Sistema de cores por urgência:**
  - 🟢 Verde: mais de 245 dias restantes
  - 🟡 Amarelo: 125–244 dias
  - 🔴 Vermelho: menos de 125 dias ou vencida
- Visualização de itens com quantidades contratadas / empenhadas / entregues
- Alertas configuráveis por e-mail (60, 30, 15, 7 dias)

---

### 3.10 Empenhos (`/empenhos`)
- Registro de empenhos vinculados a uma ATA
- Controle de status: pendente / entregue / atrasado
- Registro de entregas parciais com número de NF
- Vinculação com transportadora

---

### 3.11 Certidões (`/certidoes`)
- Carteira digital de certidões de habilitação
- Status: Válida ✅ / Vencendo ⚠️ / Vencida ❌
- Alertas por e-mail (30, 15, 7, 3 dias antes)
- Upload do PDF da certidão

---

### 3.12 Catálogo de Produtos (`/catalog`)
- Cadastro de produtos/serviços com marca, modelo, especificações
- Vinculado às sugestões da IA nas propostas

---

### 3.13 Busca Global (`/search`)
- Busca unificada em licitações, propostas, pareceres e empresas

---

### 3.14 Relatórios BI (`/config/relatorios`)
- Motor de relatórios customizáveis
- Gráficos de barras, linhas, pizza (Recharts)
- Relatórios fixados no dashboard

---

### 3.15 Laboratório de IA (`/labs/ia`)
- Ambiente de testes de prompts sem impacto na produção

---

## 4. Módulo de Configuração

### 4.1 Gestão de Usuários (`/config/users`)
- Convite por e-mail com token seguro de prazo limitado
- 4 níveis de cargo: `ADMIN` / `GERENTE` / `USUARIO` / `VISUALIZADOR`
- **28+ permissões individuais configuráveis** por usuário:

| Grupo | Permissões |
|---|---|
| Licitações | canViewBids, canCreateBids, canEditBids, canDeleteBids |
| Propostas | canViewProposals, canCreateProposals, canEditProposals, canDeleteProposals |
| ATAs | canViewAtas, canCreateAtas, canEditAtas, canDeleteAtas |
| Empenhos | canViewCommitments, canCreateCommitments, canEditCommitments, canDeleteCommitments |
| Sistema | canAccessConfig, canManageUsers |
| Dashboard | canViewHomeBids, canViewHomeProposals, canViewHomeAtas, canViewHomeCommitments, canViewHomeExpiredAtas, canViewHomeExpiringSoonAtas, canViewHomePinnedReports |

### 4.2 Empresas / Clientes (`/config/companies`)
- Cadastro completo com CNPJ, I.E, endereço, contato
- Representante legal (nome, CPF, RG, cargo, endereço)
- Dados bancários (banco, agência, conta, Pix)
- Validade padrão de proposta

### 4.3 Financeiro + Contas Bancárias
- Movimentações financeiras (entradas e saídas)
- Saldos e extratos por conta

### 4.4 Transportadoras (`/config/transportadoras`)
- Cadastro de transportadoras parceiras
- Vinculadas a empenhos no momento da coleta/entrega

### 4.5 Templates de Relatório (`/config/reports`)
- Editor de templates HTML com Handlebars
- Entidades: Bid, Proposal, Ata, Commitment
- Preview com impressão direta

### 4.6 Prompts de IA (`/prompt-configs`)
- Customização do system prompt e template de usuário
- Apenas um prompt ativo por vez

### 4.7 Backup (`/config/backup`)
- Export completo em JSON
- Import/restore de backup
- Backup automático agendado

### 4.8 Plano e Assinatura (`/config/plan`)
- Visualização do plano atual e status do trial
- Cards comparativos FREE / PRO / ENTERPRISE
- Integração com Mercado Pago (scaffolded)

### 4.9 Logs de Auditoria (`/config/audit-logs`)
- Histórico completo de todas as operações
- Filtros por usuário, entidade, ação
- Dados: IP, User-Agent, diff de valores (oldValues → newValues)

---

## 5. Alertas automáticos por e-mail

| Tipo | Trigger | Destinatário |
|---|---|---|
| Alerta PNCP | Nova licitação com keyword | Todos os usuários da org |
| Alerta de keyword no chat | Keyword detectada no pregão | Usuários da org do monitor |
| ATA vencendo | 60, 30, 15, 7 dias antes | Configurável |
| Certidão vencendo | 30, 15, 7, 3 dias antes | Configurável |
| Capacidade do sistema | Thresholds warn/critical de monitores | SuperAdmin |
| Verificação de e-mail | Cadastro | Novo usuário |
| Redefinição de senha | Solicitação | Usuário |
| Convite | Novo convite | Usuário convidado |
| Boas-vindas | Confirmação de conta | Novo usuário |

---

## 6. Segurança e Infraestrutura

### Autenticação
- Sessão própria com token aleatório de 32 bytes (sem JWT externo)
- Cookie `httpOnly`, `sameSite: lax`, `secure` em produção
- Sessão expira às 03:00 do dia seguinte (renovação automática)
- Verificação de e-mail obrigatória no cadastro
- Recuperação de senha com token com validade limitada

### Controle de acesso
- **Multi-tenant**: isolamento total por `organizationId` em todas as tabelas
- **RBAC**: 4 níveis de cargo + 28+ flags individuais por usuário
- **Enforcement por API**: `requirePermission()` em todas as rotas sensíveis
- **`isSuperAdmin`**: nível plataforma para suporte

### Proteção contra ataques
- **Rate Limiting**: 10 req/min (auth), 60 (write), 200 (read) por IP
- **Redis distribuído** via Upstash para múltiplas instâncias
- **SQL Injection**: Prisma ORM com prepared statements; raw queries com `$queryRaw` parametrizado
- **Log de auditoria**: todas as operações registradas com IP e User-Agent
- **Deduplicação de arquivos**: hash SHA-256 por upload

### Crons e jobs

| Cron | Schedule | Função |
|---|---|---|
| `bid-monitor-poll` | `* * * * *` | Polling das sessões de pregão |
| `pncp-scan` | `0 10 * * *` | Scanner diário do PNCP |
| `certidao-alerts` | `0 8 * * *` | Alertas de certidões vencendo |

---

## 7. Stack técnica

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 16.1 (App Router) |
| Linguagem | TypeScript 5 |
| UI | Tailwind CSS 4 + Radix UI / shadcn-like |
| Estado global | TanStack Query v5 |
| ORM | Prisma 6 |
| Banco de dados | PostgreSQL |
| Autenticação | Sessões próprias (cookie `httpOnly`) |
| IA | OpenAI GPT-4 (streaming) |
| Rate limiting / Lock | Upstash Redis |
| E-mail | Resend API |
| PDF / DOCX | pdf-parse + mammoth + pdfjs-dist |
| Relatórios | Recharts + Handlebars |
| Testes | Vitest |
| Validação | Zod em todos os endpoints |
| Deploy | Vercel / Docker Compose |
| Logger | Pino (estruturado JSON em produção) |

---

## 8. Planos e preços

| | FREE | PRO | ENTERPRISE |
|---|---|---|---|
| **Preço** | R$ 0 | **R$ 497/mês** | Sob consulta |
| **Trial** | 14 dias | 14 dias | Customizado |
| **Usuários** | 3 | 20 | Ilimitados |
| **Licitações** | 50 | 500 | Ilimitadas |
| **Análise de IA** | 1 doc/dia | Incluída | Chave própria |
| **Scanner PNCP** | ✅ | ✅ | ✅ |
| **Monitor de Pregão** | ✅ | ✅ | ✅ |
| **Todos os módulos** | ✅ com limites | ✅ | ✅ |
| **Alertas automáticos** | ✅ | ✅ | ✅ |
| **Relatórios BI** | Básico | Customizado | Customizado |
| **Backup automático** | ❌ | ✅ | ✅ |
| **Suporte** | Email | Prioritário | 24/7 + SLA |
| **Onboarding** | Self-service | Self-service | Dedicado |

---

## 9. Ciclo completo de uma licitação no LiciteAgora

```
┌─────────────────────────────────────────────────────────────────────┐
│                     DESCOBERTA                                      │
│  Scanner PNCP roda às 10h → keyword bate → alerta por e-mail       │
│  Usuário acessa /alerts → clica em "Importar edital"               │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────────┐
│                     ANÁLISE                                         │
│  Upload do PDF em /imports → IA gera parecer em 8 blocos           │
│  Consulta saúde financeira do órgão → risco LOW/MED/HIGH           │
│  Confirma importação → Licitação criada automaticamente            │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────────┐
│                     PROPOSTA                                        │
│  /proposals → edita preços, margem, quantidade                     │
│  IA sugere produtos do catálogo → aceita/rejeita sugestão         │
│  Gera PDF da proposta comercial formatado                          │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────────┐
│                     SESSÃO DO PREGÃO                                │
│  Monitor de Pregão acompanha o chat em tempo real (1 min/poll)     │
│  Detecta keywords: "habilitado", "vencedor", "recurso"             │
│  Alerta por e-mail com tabela de mensagens novas                   │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────────┐
│                     PÓS-GANHO                                       │
│  /atas → registra ATA com vigência e alertas de vencimento         │
│  /empenhos → registra empenhos conforme ordens chegam              │
│  Registra entregas parciais com número de NF                       │
│  /certidoes → monitora validade das certidões de habilitação       │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────────┐
│                     GESTÃO CONTÍNUA                                 │
│  Dashboard: contadores, alertas, BI fixado                         │
│  Alertas: ATA vencendo, certidão a vencer, empenho atrasado       │
│  Auditoria: histórico completo de todas as operações               │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 10. Diferenciais competitivos

| # | Diferencial | Concorrentes têm? |
|---|---|---|
| 1 | **Scanner PNCP diário** com alertas por keyword — descobre antes | ❌ Não |
| 2 | **Monitor de Pregão** acompanha o chat em tempo real | ❌ Não |
| 3 | **Parecer jurídico** estruturado em 8 blocos pela IA, não texto genérico | ❌ Não |
| 4 | **Ciclo completo** — da descoberta à entrega do empenho | ❌ Não |
| 5 | **Saúde financeira do órgão** — avalia risco antes de participar | ❌ Não |
| 6 | **28+ permissões granulares** por usuário com RBAC completo | ⚠️ Parcial |
| 7 | **Alertas automáticos** de ATA, certidão e empenho sem config manual | ⚠️ Parcial |
| 8 | **Multi-tenant** — escritórios gerenciam múltiplos clientes isolados | ⚠️ Parcial |
| 9 | **BI customizável** fixado no dashboard, sem planilhas externas | ❌ Não |
| 10 | **Chave OpenAI própria** para clientes Enterprise | ❌ Não |

---

## 11. Modelos de dados

| Entidade | Descrição |
|---|---|
| `Organization` | Tenant (plano, status, limites) |
| `User` | Usuário com 28+ flags de permissão |
| `Session` | Token de sessão HTTP |
| `Company` | Empresa fornecedora completa |
| `ImportJob` | Job de importação com status por etapa |
| `FileAsset` | Arquivo físico com hash SHA-256 |
| `Licitacoes` | Dados + 8 blocos de parecer gerados pela IA |
| `Bid` | Licitação com itens (`BidItem`) |
| `ProductCatalog` | Catálogo de produtos/serviços |
| `Proposal` | Proposta vinculada à licitação |
| `ProposalItem` | Item com preços, sugestão de IA, produto do catálogo |
| `Ata` | ATA com vigência e alertas |
| `AtaItem` | Item com quantidades contratada/empenhada/entregue |
| `Commitment` | Empenho com status, transporte e datas |
| `CommitmentItem` | Item do empenho |
| `CommitmentDelivery` | Entrega parcial com número de NF |
| `AtaAlert` | Alerta de vencimento de ATA |
| `Certidao` | Certidão de habilitação com vencimento |
| `CertidaoAlert` | Alerta de vencimento de certidão |
| `OrgaoSaude` | Cache de saúde financeira do órgão licitante |
| `BidMonitor` | Monitor de sessão de pregão |
| `BidMonitorEvent` | Evento: nova mensagem, keyword, sessão encerrada |
| `MonitorCapacityLog` | Métricas de performance do cron de monitoring |
| `MonitorCapacityConfig` | Thresholds de capacidade do sistema |
| `PncpKeyword` | Keyword de alerta PNCP por organização |
| `PncpNotification` | Alerta gerado pelo scanner PNCP |
| `AuditLog` | Log completo com IP, User-Agent e diff de valores |
| `ReportTemplate` | Template HTML/texto customizável |
| `PromptConfig` | Configuração de prompts da IA |
| `AppSettings` | Configurações chave-valor por organização |
| `AiUsageLog` | Consumo de tokens OpenAI por ação e usuário |

---

## 12. Roadmap

| Status | Prioridade | Funcionalidade |
|---|---|---|
| ✅ Feito | — | Scanner PNCP com alertas diários |
| ✅ Feito | — | Monitor de Pregão em tempo real |
| ✅ Feito | — | Distributed lock Redis nos crons |
| ✅ Feito | — | Saúde financeira do órgão licitante |
| 🔴 Alta | Crítico | Integração Mercado Pago (checkout + webhook) |
| 🔴 Alta | Crítico | Bloqueio de UI para trial expirado / suspenso |
| 🟡 Média | Importante | App mobile (PWA) |
| 🟡 Média | Importante | Notificações WhatsApp (canal adicional) |
| 🟡 Média | Importante | +10 portais de pregão no Monitor |
| 🟡 Média | Importante | OCR avançado para editais escaneados |
| 🟢 Baixa | Futura | White-label para escritórios de assessoria |
| 🟢 Baixa | Futura | API pública para integrações externas |
| 🟢 Baixa | Futura | Integração e-CNPJ / certificado digital |

---

*LiciteAgora — Gestão Completa de Licitações Públicas*
*Next.js 16 · TypeScript 5 · PostgreSQL · OpenAI GPT-4 · Prisma 6 · Tailwind CSS 4 · Upstash Redis · Resend*
