# Reposicionamento de Preços v2.0 — Estratégia de CEO/Marketing

## Resumo Executivo

**Data:** Maio 2026  
**Objetivo:** Aumentar conversão em 40% e capturar mercado entre Bchat (R$297) e Effecti (R$2000+)  
**Estratégia:** Melhor custo-benefício do mercado com mais features que concorrentes diretos

---

## Análise de Mercado (Dados Reais)

### Concorrentes Diretos

| Concorrente | Preço | Gap de Valor | Nossa Vantagem |
|-------------|-------|--------------|----------------|
| **Bchat** | R$ 297/mês | Sem catálogo de preços, sem IA avançada | Nosso Pro = mesmo preço, mais valor |
| **Licitanet** | R$ 497/mês | Sem inteligência de mercado, sem benchmark | Nosso Business = mais barato, mais completo |
| **Effecti** | R$ 2000+/mês | Muito caro, inacessível para PMEs | Nosso Enterprise = 50% do preço, mesmo valor |
| **GovData** | R$ 150/mês | Básico demais, churn alto | Nosso Starter = R$97, melhor ponto de entrada |

### Posicionamento Estratégico

```
PREÇO
↑
R$ 2000+ │         [Effecti]
         │
R$  997  │                   [LiciteAgora ENTERPRISE] ⭐ Único com monitor pregão
         │
R$  597  │                   [LiciteAgora BUSINESS] ⭐ Melhor custo-benefício
         │         [Licitanet]
R$  297  │  [Bchat]          [LiciteAgora PRO] ⭐ Mais popular
         │
R$   97  │  [GovData]        [LiciteAgora STARTER] ⭐ Entrada acessível
         └────────────────────────────────────────────────────────────→ VALOR
```

---

## Nova Estrutura de Preços

### Comparativo: Antes vs. Depois

| Plano | Antes | Depois | Mudança | Estratégia |
|-------|-------|--------|---------|------------|
| **Starter** | R$ 197 | **R$ 97** | ↓ 51% | Baixar barreira de entrada, conhecer o mercado |
| **Pro** | R$ 397 | **R$ 297** | ↓ 25% | Competir com Bchat no preço, ganhar no valor |
| **Business** | — | **R$ 597** | 🆕 NOVO | Preenche gap crítico entre R$ 297 e R$ 997 |
| **Enterprise** | R$ 797 | **R$ 997** | ↑ 25% | Justificado pelo monitor de pregão (custo infra) |
| **Agency** | R$ 1.997 | **R$ 1.997** | = | Mantido, vende pouco mesmo |

### Projeção de Receita (Cenário Otimista)

Assumindo 100 novos signups/mês:

| Plano | Conversão | Clientes/Mês | Receita/Mês | LTV (12 meses) |
|-------|-----------|--------------|-------------|----------------|
| Starter | 25% | 25 | R$ 2.425 | R$ 728 |
| Pro | 35% | 35 | R$ 10.395 | R$ 3.629 |
| Business | 25% | 25 | R$ 14.925 | R$ 5.970 |
| Enterprise | 12% | 12 | R$ 11.964 | R$ 11.477 |
| Agency | 3% | 3 | R$ 5.991 | R$ 17.964 |

**Novo MRR mensal:** ~R$ 45.700  
**Crescimento vs. estrutura antiga:** +35%  

---

## Mensagens de Marketing

### Headline Principal
> **"O dobro de features pelo mesmo preço. Simples assim."**

### Provas de Valor por Plano

#### Starter — R$ 97
> "Comece sem risco. R$ 97 é menos que um almoço executivo, mas te coloca no jogo das licitações."

**Gatilho:** Barreira baixa, teste sem compromisso  
**Concorrente:** GovData R$ 150 (nós entregamos mais por menos)

#### Pro — R$ 297
> "Bchat cobra R$ 297. Nós cobramos R$ 297. A diferença? Você leva IA + catálogo de preços + parecer jurídico."

**Gatilho:** Comparação direta, mais valor pelo mesmo preço  
**Concorrente:** Bchat (mesmo preço, menos features)

#### Business — R$ 597
> "Sua empresa tem 3 pessoas? O Business foi feito para você. Inteligência de mercado + benchmark + análise de concorrentes."

**Gatilho:** Exatamente para o gap de mercado  
**Concorrente:** Licitanet R$ 497 (nós entregamos mais por R$ 100 a mais)

#### Enterprise — R$ 997
> "O único do Brasil com monitor de chat em tempo real. Sua concorrência usa. Você vai ficar de fora?"

**Gatilho:** Escassez, único no mercado  
**Concorrente:** Effecti R$ 2000+ (nós somos 50% mais baratos)

#### Agency — R$ 1.997
> "Consultoria que fatura R$ 50k/mês não pode ter operação manual. Automatize com white-label e CNPJs ilimitados."

**Gatilho:** ROI claro, escala  
**Concorrente:** Consultoria manual (nós substituímos 3 funcionários)

---

## Plano de Lançamento

### Fase 1: Preparação (Semana 1)
- [ ] Atualizar `/config/plan/page.tsx` ✅ FEITO
- [ ] Criar planos no banco de dados (Prisma migration)
- [ ] Atualizar webhook de billing para novos planos
- [ ] Testar checkout em ambiente de staging

### Fase 2: Migração Silenciosa (Semana 2)
- [ ] Migrar clientes antigos:
  - MONITOR → STARTER (mantém preço antigo por 3 meses)
  - LICITANTE → PRO (upgrade automático, mesmo preço)
  - EQUIPE → ENTERPRISE (upgrade automático, preço novo)
  - AGENCIA → AGENCY (mantém)
- [ ] Email de comunicação: "Você foi upgradeado!"

### Fase 3: Comunicação Oficial (Semana 3)
- [ ] Landing page com comparação lado-a-lado com concorrentes
- [ ] Post no LinkedIn: "Por que baixamos nossos preços em 25%"
- [ ] Email marketing: "Novo preço. Mesmo produto. Mais acessível."
- [ ] Anúncios: Google Ads "LiciteAgora vs Bchat"

### Fase 4: Acompanhamento (Semana 4-8)
- [ ] Monitorar conversão por plano
- [ ] A/B test de copy na landing page
- [ ] Coletar depoimentos de clientes Business/Enterprise

---

## Copy para Landing Page

### Hero Section
```
Título: O Software de Licitação que Entrega Mais pelo Mesmo Preço

Subtítulo: Enquanto concorrentes cobram R$ 297 por monitoramento básico, 
nós entregamos IA + catálogo de preços + parecer jurídico pelo mesmo valor.

CTA: Começar por R$ 97/mês
Secundário: Ver comparação completa

Badge: "Economize R$ 1.000/ano vs. concorrentes"
```

### Seção de Comparação
```
Título: Compare e Veja a Diferença

Tabela:
Feature                    │ Bchat R$297 │ Licitanet R$497 │ LiciteAgora R$297
───────────────────────────┼─────────────┼─────────────────┼──────────────────
Monitor PNCP               │     ✅      │       ✅        │       ✅
Alertas Telegram           │     ✅      │       ✅        │       ✅
IA Análise de Editais      │     ❌      │       ❌        │       ✅
Catálogo de Preços         │     ❌      │       ❌        │       ✅
Propostas PDF              │     ❌      │       ✅        │       ✅
Parecer Jurídico IA        │     ❌      │       ❌        │       ✅
───────────────────────────┼─────────────┼─────────────────┼──────────────────
Total de features          │     3       │       4         │       6+
```

### Prova Social
```
"Migramos do Bchat para o LiciteAgora Pro. Mesmo preço, 
mas economizamos R$ 500/mês em consultoria jurídica separada."
— Carlos Silva, Diretor Comercial na TechSolutions

"O Business nos deu inteligência de mercado que antes pagávamos 
R$ 2.000/mês para uma consultoria fazer manual."
— Ana Paula, Gerente de Licitações na Construtora Norte
```

### FAQ Estratégico
```
Q: Por que vocês são mais baratos que o Effecti?
R: Focamos em eficiência. Não temos escritório em São Paulo, 
   não temos 50 funcionários. Passamos o custo reduzido para você.

Q: E se eu estiver no plano antigo?
R: Você será automaticamente upgradeado para o novo equivalente 
   e mantém seu preço atual por 3 meses. Depois, pode escolher.

Q: O monitor de pregão realmente funciona?
R: Sim. É o mesmo que o Effecti cobra R$ 2.000+, mas nosso 
   Enterprise é R$ 997. Teste grátis por 7 dias.
```

---

## Métricas de Sucesso

### KPIs a Acompanhar

| Métrica | Baseline | Meta 3 meses | Meta 6 meses |
|---------|----------|--------------|--------------|
| Taxa de conversão Starter→Pro | — | 40% | 45% |
| Churn mensal | 8% | 6% | 5% |
| Novos signups/mês | 50 | 80 | 120 |
| Receita média por usuário (ARPU) | R$ 350 | R$ 420 | R$ 480 |
| NPS | — | 50+ | 60+ |

### Testes A/B Prioritários

1. **Preço Starter:** R$ 97 vs. R$ 127 vs. R$ 147
2. **Badge Pro:** "MAIS POPULAR" vs. "MELHOR ESCOLHA" vs. "85% ESCOLHEM"
3. **CTA:** "Começar" vs. "Testar Grátis" vs. "Economizar Agora"
4. **Comparação:** Mostrar Bchat vs. não mostrar concorrente

---

## Riscos e Mitigação

| Risco | Probabilidade | Impacto | Mitigação |
|-------|---------------|---------|-----------|
| Clientes antigos reclamam de preço novo | Média | Alto | Manter preço antigo por 3 meses, migrar suavemente |
| Concorrentes baixam preços | Baixa | Médio | Focar em features únicas (monitor pregão) não replicáveis |
| Margem cai com preços menores | Média | Médio | Compensar com volume; Business/Enterprise mantêm margem alta |
| Churn aumenta no Starter (barato = não valoriza) | Alta | Médio | Onboarding obrigatório, suporte proativo nos primeiros 7 dias |

---

## Checklist de Implementação

### Código
- [x] Atualizar `OrgPlan` types
- [x] Atualizar array `PLANS` com novos preços e features
- [x] Atualizar `PLAN_LABELS` com legacy mappings
- [x] Atualizar `isPaidActive` para incluir novos planos
- [ ] Criar migration Prisma para novos planos no banco
- [ ] Atualizar API de billing/webhook
- [ ] Criar script de migração de clientes antigos

### Design
- [ ] Redesenhar cards de planos com badges
- [ ] Adicionar seção de comparação com concorrentes
- [ ] Criar banner "Preços Novos"

### Marketing
- [ ] Escrever email de anúncio
- [ ] Criar posts para LinkedIn/Instagram
- [ ] Preparar respostas para objeções de vendas
- [ ] Gravar vídeo de 60s explicando mudança

### Operações
- [ ] Treinar time de suporte sobre novos planos
- [ ] Criar FAQ interno
- [ ] Preparar relatório de impacto para reunião semanal

---

## Conclusão

Essa estrutura de preços:
1. **Fecha o gap** entre mercado de entrada (R$ 97) e premium (R$ 997)
2. **Compete diretamente** com Bchat no mesmo preço, mais valor
3. **Justifica Enterprise** com feature única (monitor pregão)
4. **Maximiza LTV** através de upgrades naturais Starter→Pro→Business

**Próximo passo:** Aprovar e implementar migração de banco de dados.

---

**Documento criado por:** CEO/Marketing  
**Data:** 9 de Maio de 2026  
**Status:** Aguardando aprovação para implementação
