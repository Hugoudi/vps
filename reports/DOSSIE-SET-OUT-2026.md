# DOSSIÊ LiciteAgora — Setembro e Outubro 2026

**Documento:** análise completa de produto, engenharia e negócio
**Período:** 15/09/2026 → 30/10/2026 (46 dias)
**Fontes:** 144 commits em `main`, 2.731 eventos de email + ~4.700 eventos de funil em produção (Neon), banco de organizações, pesquisa competitiva executada no período, incidentes documentados no chat.
**Data do relatório:** 30/10/2026

---

# PARTE I — SUMÁRIO EXECUTIVO

Em 46 dias o LiciteAgora passou por uma transformação completa: de uma plataforma com um funil quebrado em três pontos críticos (onboarding travado, usuários expulsos da própria conta, checkout inacessível) para um sistema fechado e verificado — aquisição fria → convite → trial → digest diário → paywall → Pix aprovado em produção.

O resultado financeiro do período foi **zero assinantes pagantes**. O resultado em aprendizado foi alto: três descobertas que reformulam a estratégia:

1. **O email digest é o produto percebido pelo usuário** — a base reabre emails 8-12 dias depois, às vezes dezenas de vezes, enquanto o app registrou apenas 143 page views no mês inteiro.
2. **A métrica "zero conversão" era um artefato de bug** — suspenso que tentava pagar era jogado para `/blocked` em ~2 segundos. A amostra válida de tentativa de compra é n=2, não n=0.
3. **O canal de venda desse mercado é WhatsApp** — todos os concorrentes relevantes usam; nós coletamos 28 números e nunca enviamos uma mensagem.

O período fecha com o funil tecnicamente correto e a hipótese de valor **ainda não validada** — a próxima pergunta não é de engenharia, é de mercado.

---

# PARTE II — LINHA DO TEMPO COMPLETA

## FASE 1 — Fundação do funil (15 a 20 de setembro)

**Contexto:** o produto existia, mas o caminho do usuário novo era uma sucessão de becos. O objetivo da semana foi fazer email → convite → signup → welcome → checkout existir de ponta a ponta.

### Mudanças

| Data | Commit | O que mudou |
|---|---|---|
| 15/09 | `abe34f6` | 6 melhorias de conversão no funnel completo |
| 15/09 | `837fdb9` | Cron outreach-followup desabilitado (cadência PVP pausada) |
| 16/09 | `4550675` | Blindagem do funil email → convite → signup → welcome |
| 16/09 | `1940042` | **Preços exibidos alinhados aos cobrados** (Empresarial 397, Personalizado 797) |
| 16/09 | `5cd604d` | Identidade navy+laranja aplicada ao funil |
| 16/09 | `81825c3` | **FIX CRÍTICO: passo 4 do /welcome era código morto — usuários passwordless travavam no onboarding** |
| 16/09 | `6a7048f` | Área Sicx/Contrata+Brasil — tabela, API, página |
| 16/09 | `989e288` | Model SicxMatch (dedup de alertas Sicx) |
| 16/09 | `b53bd98` | Prospecção focada em tier B (ICP PME) |
| 16/09 | `8b20a2d` | Remove landing antiga morta de app/page |
| 16/09 | `a099702` | Esconde cards admin de não-superadmin |
| 17/09 | `80e528e` + `97c83fe` | **Microsoft Clarity ativado** + tracking por passo do /welcome |
| 17/09 | `9bbc418`/`40157b2` | Licite Agora Monitor — chat + push mobile |
| 18/09 | `84a8a36` | **Foco em Atas & Empenhos** — filtro `ae` + enriquecimento restrito |
| 18/09 | `07597a8` | Sync atas: tamanhoPagina=50 + erro visível quando PNCP falha |
| 18/09 | `d282602`/`697d9fd`/`e66bcd8` | Listagem de homologações: 500 CNPJs/tier, envio até 200, email primeiro |
| 18/09 | `31e9d59` | CSP libera domínios do Clarity |
| 20/09 | `413be0a` | Landing CNPJ → signup → recuperação automatizada |
| 20/09 | `40f2f2a` | Licitantes: envio de homologações limitado a 100 emails |
| 20/09 | `34eb7d6` | **Anti-scanner: honeypot, GET→POST em ações sensíveis, webhook robusto** |

### Bugs críticos encontrados nessa fase

**BUG-01 — Onboarding travado para passwordless.** O passo 4 do wizard de boas-vindas era código morto: usuários criados via convite (sem senha) não conseguiam completar o onboarding. Corrigido em `81825c3`. *Impacto histórico incalculável — todos os cadastros de convite anteriores podem ter travado aqui.*

**BUG-02 — Scanners inflavam as métricas.** Gateways de email (SafeLinks, Proofpoint, Apple MPP) abrem emails e clicam links automaticamente. Sem filtro, `email:opened` e `clicked` eram ficção parcial. Mitigado com honeypot invisível + classificação `human/scanner/self` + webhook retroativo.

### Estado ao fim da fase
Funil navegável, métricas com filtro de bot, mas com os furos de autenticação que só explodiriam em outubro.

---

## FASE 2 — O produto de inteligência (18 a 30 de setembro)

**Contexto:** com o funil andando, a pergunta virou "o que o lead vê quando chega". A resposta foi transformar dados do PNCP em vitrine.

### Mudanças

| Data | Commit | O que mudou |
|---|---|---|
| 21/09 | `8f2cb9a` | **await em writes de webhook/honeypot** — lambda matava floating promises (eventos se perdiam) |
| 22/09 | `6d7f7d1` | Funil navy ponta a ponta + envio de outreach manual |
| 23/09 | `6a55820` | Funil convite: narrativa contínua, pré-cache PNCP, zero fricção |
| 23/09 | `41aca71`/`a631a39` | API de cadastro/busca de empresas pro monitor desktop |
| 27/09 | `8fd5613` | **Radar de Preços** + correções de UF/cidade e filtros geográficos |
| 27/09 | `cc64c36` | **Raio-X do Nicho** — prospecção por CNAE/CNPJ/segmento via PNCP |
| 27/09 | `5604e35` | Nicho: busca licitações publicadas via /api/search por UF |
| 27/09 | `46df992` | /homologacao no tema navy + CTAs de conversão no email |
| 27/09 | `86e3ee8` | Remove cron pncp-precache (limite Hobby da Vercel) |
| 29/09 | `6726b7c` | **/convite vira vitrine** — dados do lead antes de pedir cadastro |
| 29/09 | `60f2df9` | Welcome pca-scan cache-first — sem chamar PNCP no onboarding |
| 29/09 | `5f12cdb` | Preview /convite: CNPJ formatado + keywords genéricas fora do match |
| 29/09 | `bffbe16` | **Auto-login no 409** quando o token do convite prova posse do email |
| 29/09 | `823a18c` | Seleção manual envia todos + template com CTA único |
| 29/09 | `12e0a3d`/`33e057e` | Repair de baixas do merge (totalMapeado, sender, Suspense) |
| 30/09 | `c2d37c8` | Extração de PDF on-demand no envio de prospecção |
| 30/09 | `3be3c5a` | Atas no pipeline diário + email do documento prioritário |
| 30/09 | `d4532b9` | Checkboxes de tipo (Atas/Empenhos/Contratos/Outros) nas homologações |
| 30/09 | `728b4df` | Perf: /homologacao carregava queries em série e varria a tabela |
| 30/09 | `e5c38a0` | **Homologação tinha 9 CTAs competindo — consolidado em 2** |
| 30/09 | `2c0c783` | Relevância real no preview de PCA do /convite |

### Decisão de produto dessa fase
**Atas e empenhos de registro de preço viraram a isca principal** — o ICP PME procura oportunidade de compra direta (dispensa, adesão de ata), não edital futuro para disputar.

### Débito criado
O blur-gate e a vitrine de dados tornaram o /convite dependente de dados reais do PNCP — quando o cache está frio, a página promete menos do que mostra.

---

## FASE 3 — A máquina de aquisição (01 a 09 de outubro)

**Contexto:** vitrine pronta, hora de ligar o motor. O objetivo: enviar em volume diário sem destruir a reputação do domínio.

### Mudanças

| Data | Commit | O que mudou |
|---|---|---|
| 01/10 | `7cff4ae` | **Pipeline de prospecção 100% local** + envio seletivo 100/dia |
| 01/10 | `4bc25e4` | Fix funil: oferta no form, PCA com gate de relevância, utm correto, self por IP |
| 01/10 | `9cc4b7e` | clarity.identify nomeia sessões por usuário |
| 02/10 | `b47be85` | Prospecção prioriza iscas que convertem + pipeline local completo |
| 02/10 | `ae0dc99` | /convite: CTA sticky mobile + ativação em 1 clique |
| 02/10 | `52e0335` | **Keywords fiéis ao CNAE** + pipeline prioriza tipo + digest local |
| 05/10 | `c9ca71f` | **Blur-gate no /convite** + webhook Brevo + envio de backlog |
| 05/10 | `5b7d5eb` | Concorrentes reais mascarados no servidor (blur-gate autêntico) |
| 05/10 | `5a8c1b2` | Lead do /convite identificado no Tawk |
| 06/10 | `5902d63` | **Orquestrador lote-d — ~300 emails em fatias com circuit-breaker** |
| 06/10 | `bb27d7d` | **Filtro anti-ruído em keywords — 97% de falso positivo eliminado** |
| 06/10 | `fbcd1e4` | Telemetria de produto por usuário autenticado |
| 06/10 | `7c70b11` | Fix: /convite mobile — CTA não recebia toque |
| 06/10 | `d5ddde0` | Mede se o widget Tawk conectou na sessão do lead |
| 06/10 | `f8418d9` | Pipeline: flags valor-min/max |
| 07/10 | `be0f842` | Linhas mortas marcadas como processadas — fila destrava |
| 07/10 | `2bb5c12` | Lote-d resiliente a blips de rede — retry 3x por fatia |
| 07/10 | `3985b56` | Whitelist tawk:identified no funnel track |
| 08/10 | `66e599c` | **Webhook MP: assinatura com manifest oficial id;request-id;ts;** |
| 08/10 | `7cbeda8` | Alerts: deep-link ?pncp= com scroll + highlight |
| 09/10 | `799dd90` | **Probe SMTP zero-bounce** no pacote de envio local |
| 09/10 | `3081e99` | **Reconciliação MP + watchdog "pagou e não ativou"** |
| 09/10 | `3c7a432` | Transporte Neon WebSocket para scripts locais |

### A descoberta do anti-ruído
O fix `bb27d7d` merece destaque próprio: **97% dos matches de keyword eram falso positivo**. O digest antes do filtro mandava lixo relevante só por coincidência de substring. Depois do filtro (`matchesKeywordWord` — palavra, não substring), o digest ficou menor e mais certeiro — menos volume, mais valor.

### Arquitetura de reputação consolidada
```
Transacional (verify, reset, digest, alertas)  → EMAIL_FROM — domínio principal
Ciclo de vida (winback, checkout recovery)     → EMAIL_LIFECYCLE_EMAIL — principal
Prospecção fria (D1 + cadência)                → EMAIL_REMETENTE_EMAIL — subdomínio go.
Kill-switches: EMAIL_MARKETING_ENABLED=false · EMAIL_LIFECYCLE_ENABLED=true
```

---

## FASE 4 — A semana dos cadastros (05 a 19 de outubro)

**O burst.** A prospecção converteu de verdade: **38 dos 45 cadastros da história da base aconteceram em 15 dias.**

```
Semana 05/10: 108 convites vistos → 63 signups iniciados → 23 completos
Semana 12/10:  88 convites vistos → 44 signups iniciados →  8 completos
Semana 19/10:  42 convites vistos → 28 signups iniciados →  6 completos
Semana 26/10:   4 convites vistos →  2 signups iniciados →  0 completos
                                                             ↓
Taxa convite→cadastro na semana de pico: 21% · fonte: 93% email/email_token
```

### O que o produto ganhou na semana

| Data | Commit | O que mudou |
|---|---|---|
| 12/10 | `6560d10` | **Radar nasce populado** + email pós-pagamento |
| 12/10 | `6c26c8b` | Destrava cadência de trial, paywall e dedup de marketing |
| 12/10 | `ceaa27e` | Vitórias do PNCP materializadas no app antes do email |
| 12/10 | `f345332` | **Remove plano ESSENCIAL R$97** — só sobra o tier único |
| 12/10 | `b1a9f1d`/`feba00c` | Webhook Brevo: auth dedicada + trata bounce invalid/blocked/error |
| 13/10 | `72606c6` | **Trial expira às 00:00 do 7º dia** + avisos de fim ativados |
| 13/10 | `a940443` | pncp-scan: insert em lote — flood de uma org estrangulava o cron |
| 13/10 | `ea3c7c4` | Limite do pipeline sobe para 10.000/dia |
| 13/10 | `63b4aa6`/`310e1e7` | WhatsApp comercial nos pontos de decisão + superadmin |
| 13/10 | `18b87d0` | Conecta eventos de telemetria que estavam mortos |
| 13/10 | `9aa2739` | Eventos de funil espelhados no Clarity |
| 13/10 | `04e9459` | Pipeline com --provider=resend\|brevo |
| 14/10 | `b22beab` | **Emails de trial mostravam editais ENCERRADOS e links vazavam pro PNCP** |
| 14/10 | `c6c785d` | /alerts exibia o mesmo edital N vezes — uma por org que casou keyword |
| 14/10 | `bdb7e54` | CTA morto no caminho pro checkout + desvio pro chat — agora empurra pro pagamento |
| 14/10 | `4df37ab` | Rastreia funil completo de checkout: clique, erro, submit, recusa |
| 14/10 | `70bb04f` | Progresso do onboarding no /welcome rastreado |
| 14/10 | `71cf981` | Dossiê e áreas trancadas do convite agora clicáveis |
| 15/10 | `f0f16be` | **Welcome: usuário configura o próprio radar** (keywords + UFs + cidade) |
| 15/10 | `a28a057` | **Pix via Brick inline** + corrige crons de trial/recovery |
| 15/10 | `5727b35` | Digest filtra por score + foco de UF em 1 clique |
| 15/10 | `3367057` | Signup via convite: email nasce verificado + email de definir senha |
| 15/10 | `b5fcb5d` | Home: hero do radar com métricas reais + subject com valor |
| 15/10 | `9862833` | Cacheia preview do dossiê no SignupToken (LCP do /convite) |

### Bugs críticos encontrados nessa fase

**BUG-03 — Emails de trial mandavam editais encerrados com links para fora.** O email que deveria trazer o usuário de volta mandava para o site do PNCP com um edital já encerrado. `b22beab`. *Cada email assim era uma promessa quebrada no pior momento — os 7 dias de decisão.*

**BUG-04 — CTA morto no caminho do checkout.** O usuário que clicava para assinar era desviado para o chat em vez do pagamento. `bdb7e54`. *O funil literalmente mandava quem queria pagar conversar.*

**BUG-05 — Flood no pncp-scan.** Uma org com muitos matches estrangulava o cron inteiro em inserts sequenciais. `a940443` (insert em lote). *Sem esse fix, o digest diário parava pela própria escala.*

### A decisão polêmica: matar o plano de R$97
`f345332` removeu o ESSENCIAL da página — a lógica era simplificar a decisão (um plano só, R$197). Em retrospecto documentado no dossiê: a decisão foi tomada **antes** de qualquer dado de checkout existir. O R$97 só voltaria como hipótese de preço founder — nunca como página pública.

---

## FASE 5 — A crise de autenticação (17 a 21 de outubro)

**O incidente mais caro do período.** Aqui está a análise de causa-raiz completa.

### A anatomia do desastre

Três mecanismos combinados trancavam usuários legítimos:

```
MECANISMO 1 — logout-all: uma ação expulsava sessões inteiras,
             incluindo a sessão que o próprio usuário acabara de criar.

MECANISMO 2 — magic link com rotação: cada email novo INVALIDAVA
             o link do anterior. Scanners de email abriam o primeiro
             link → o link real do usuário morria → login impossível.

MECANISMO 3 — links de email caíam no /login: o digest diário
             (o email mais frequente do produto) mandava usuário
             passwordless para uma tela de senha que ele não tinha.
```

**O custo:** trials de 7 dias corriam enquanto o usuário não conseguia entrar. O funil media "usuário não voltou" — na verdade era "usuário não conseguiu voltar". Parte do churn de outubro é fabricada por esse bug.

### A trilha de correção

| Data | Commit | Correção |
|---|---|---|
| 17/10 | `57237b0` | Para de trancar o usuário: logout-all + magic link |
| 17/10 | `9fcd6fd` | Blinda o magic link e fecha furos de churn silencioso |
| 17/10 | `4984c27` | Destrava caminho trial→pagamento ponta a ponta |
| 18/10 | `49073d6` | Radar relevante + **todo email de produto entra logado** |
| 18/10 | `4378e9e` | Posicionamento: a IA vira o produto |
| 19/10 | `b46e998` | **Segunda chance: reativa +7 dias de trial** pras orgs lockadas |
| 20/10 | `5b991fa` | Estende o corte pras orgs do lote 13/10 que venceram 20/10 |
| 20/10 | `624a623` | **Clique no email já entra** — sem página morta nem token assassinado |
| 20/10 | `ddacb33` | Emails de trial D1/D3/D5 ganham link de assinatura |
| 20/10 | `1692ded` | Digest lembra o fim do trial e leva pro checkout |
| 21/10 | `aad5efa` | Recuperação self-service quando o link morre |
| 21/10 | `0eeec8e` | Alerta ao suporte quando magic link morre (GET e POST) |
| 21/10 | `d745860` | **Magic link sem rotação** — um registro por link |
| 22/10 | `ed27e1b` | Magic link: cold email se apresenta antes do dossiê |

### O reparo
- **30 emails `second_chance:sent`** — orgs reativadas com +7 dias
- **24 `trial_winback:sent`** — segunda janela de decisão
- O magic link virou a arquitetura definitiva: **token concorrente** (nenhum email mata outro), clique único já autentica, recuperação self-service quando expira

### A lição registrada
Este é o padrão que o dossiê não pode deixar esquecer: **o bug de autenticação não aparece como erro nos dashboards — aparece como churn.** O usuário não grita; ele só não volta. Foram ~2 semanas de dados de retenção contaminados.

---

## FASE 6 — Digest como vitrine + torneiras (20 a 27 de outubro)

Com o acesso consertado, o digest foi transformado de "lista de links" em peça de venda — e o produto parou de dar de graça o que deveria cobrar.

| Data | Commit | O que mudou |
|---|---|---|
| 22/10 | `e1b9278` | Bloco "o que seu radar fez hoje" + CTA R$197 no digest |
| 22/10 | `d964a6b` | Arsenal no digest: 8 features reais + framing de valor |
| 22/10 | `932f102` | +2 linhas no arsenal: propostas e atas/empenhos até a entrega |
| 22/10 | `f944c18` | Checklist visual "Do edital à entrega" + CTA laranja |
| 22/10 | `7ec950a` | Cron checkout-recovery volta pra diário (limite Hobby) |
| 27/10 | `b880818` | **Janela de 24h no convite** + supressão global de opt-out |
| 27/10 | `2d13233` | **TORNEIRA: trial expirado não recebe mais nada** |
| 19/10 | `85d6cf7` | Separa cobrança de prospecção: remetente + kill-switch próprios |

### A regra de ouro que saiu daqui
`2d13233` implementou a decisão de produto mais dura: **expirou, parou de receber.** O digest grátis para suspensos era um plano gratuito informal — o produto inteiro entregue de graça para quem não pagava. Fechar essa torneira foi o que transformou o paywall de sugestão em fato.

---

## FASE 7 — Fechamento do paywall e o primeiro Pix (28 a 29 de outubro)

A semana em que a infraestrutura de cobrança foi provada em produção — e o último bug de conversão foi eliminado.

| Data | Commit | O que mudou |
|---|---|---|
| 28/10 | `ada8112` | Convite resiliente + **preço validado no servidor** (não confia no client) |
| 28/10 | `7ec833b` | Org ACTIVE com período vencido perde acesso |
| 28/10 | `d0dbc28` | Preço de teste R$1 restrito a `MP_TEST_AMOUNT_EMAIL` |
| 28/10 | `9a29c1b` | **QR code Pix exibido na tela após "Pagar"** |
| 28/10 | `00c9d16` | Polling consulta o pagamento, não o status da org |
| 29/10 | `9d70c92` | **Checkout: suspenso pode pagar sem cair em /blocked** |
| 29/10 | `7e095f9` | **/convite de suspenso logado vai direto pro paywall** |

### BUG-06 — O bug que matou a Dioma (e a métrica de conversão)

Causa-raiz: o middleware liberava `/checkout` para suspensos, mas o layout client-side (`components/layout.tsx`) tinha uma lista própria de exceções — e `/checkout/*` não estava nela. Resultado:

```
Dioma, 28/10 20:55 UTC:
checkout:viewed → paywall:viewed → /blocked em ~2 segundos
```

Ela tentou pagar e foi expulsa. **Toda a leitura histórica de "zero conversão" estava contaminada** — os suspensos que tentavam pagar caíam numa tela de bloqueio. A amostra válida de tentativa real de compra antes do fix era n=2 (Alfa 26/10, Dioma 28/10).

### O primeiro pagamento real

28/10, noite: com o QR Pix na tela e o valor de teste de R$1 (restrito ao email do owner), **3 pagamentos Pix foram submetidos e aprovados no Mercado Pago em produção** — `payment:submitted` → `payment:approved` em ~9-40 segundos cada. O webhook assinado, a reconciliação e o watchdog estavam todos no lugar. A torneira abre e fecha corretamente — provado com dinheiro real.

### Mapa final do acesso (verificado em produção 29/10, 22h)

```
Link antigo de email (digest/alerta)  → magic link → paywall → checkout
Link antigo de convite (suspenso)     → /config/plan?expired=true → checkout
Magic link novo                       → paywall → checkout
URL direta digitada                   → middleware → /blocked
Qualquer rota de app (suspenso)       → /blocked
Quer voltar                           → só pagando
Opt-out (Francisco)                   → 0 emails, login funciona, dados intactos
```

Todo caminho de retorno converge para o mesmo lugar. Verificado com o usuário testando a conta suspensa `contato@` às 22h de 29/10: checkout visível, home bloqueada, plano com `expired=true`.

---

## FASE 8 — O experimento de validação (29 a 30 de outubro)

**A pergunta:** depois de todas as correções, a base responde quando o fundador escreve pessoalmente?

### O desenho
- 36 emails em **texto puro** de `Hugo <contato@liciteagora.com.br>` — sem template, sem link, sem pixel de rastreamento (a ausência de HTML era proposital: email pessoal de verdade)
- Segmentado: 34 suspensos ("o que faltou pra você continuar?") + 2 em trial ("travou em alguma coisa?")
- Excluídos: 5 opt-outs, 2 contas de teste, o owner
- Incentivo: 7 dias de acesso + "preço especial" para quem respondesse
- Horário do disparo: ~16h40 de 29/10 (quinta-feira)

### O resultado em 20 horas

```
Enviados:          36 · Entregues: 36 · Bounces: 0
Respostas:          1 — Francisco Alves (FASE Serviços/CE): "para"
Ação resultante:    EmailOptOut registrado em <1 min (source: unsubscribe)
Eventos de app:     0 retornos dos 36
Classificação:      M=1 · 35 em silêncio
```

### O dado lateral — mais valioso que o experimento

Na mesma noite, **3 prospects frios não cadastrados** clicaram em emails antigos de prospecção:

```
01:02 jesscarlocacoes    CLICK (email enviado há 12 dias — 16/10)
01:08 jesscarlocacoes    click de novo
00:34 lmmarcenaria2007   open + click
01:12 semedlicita25      click
```

Leitura: **o canal email funciona — quem ainda não foi queimado responde.** Os que já suspenderam, não respondem pesquisa; respondem (se respondem) no WhatsApp.

### Encerramento do estoque de trial
30/10 07:50: gestaoapan expirou → `trial_email:day7_expired` disparado → SUSPENDED. Estado final:

```
45 orgs: 1 ACTIVE (owner) · 1 TRIAL (Bronelle, até 09/11) · 42 SUSPENDED · 1 CANCELLED (teste)
```

**Sem aquisição nova, o funil secou por definição** — a prospecção foi pausada durante as semanas de correção.

---

# PARTE III — OS NÚMEROS COMPLETOS

## 3.1 Funil de aquisição total (set-out)

| Etapa | Eventos | Notas |
|---|---|---|
| Emails enviados | 2.731 | todas as origens |
| Entregues | 2.478 | 90,7% |
| Bounces | 48 | 1,9% — abaixo do teto Resend de 4% |
| signup:start | 283 | |
| convite:viewed | 268 | tracking iniciado ~23/09 |
| signup:complete | 42 | ~15% dos starts |
| signup:abandoned | 142 | quem interagiu e não completou |
| trial:started | 46 | |
| onboarding:started | 58 | |
| onboarding:completed | 51 | **88% de conclusão** |
| onboarding:radar_configured | 7 | só 14% dos completos configuram |
| first_opportunity_found | 3 | |

## 3.2 Engajamento de email

```
2.478 entregues → 2.167 aberturas → 501 cliques → 53 honeypots (scanners identificados)
```

A taxa de abertura nominal (87%) é inflada por scanners + reaberturas múltiplas. O número humano deduplicado por org ficava em ~40%. Padrão temporal real: **leitura concentrada 20h-04h** — a base lê de noite e de madrugada.

### As reaberturas tardias (o email como arquivo de referência)

| Lead | Comportamento documentado |
|---|---|
| jesscarlocacoes | clicou email de 16/10 em 30/10 — 12 dias depois, 2x |
| disalpedistribuidora | reabriu email de 8 dias antes |
| gfmeirelles | reabriu email antigo |
| Miriam | 71 aberturas acumuladas — a maior leitora da base |

## 3.3 Top 15 engajados (não-owner)

| Email | Opens | Clicks | App views | WhatsApp |
|---|---|---|---|---|
| miriamsuzanamoretti | 71 | 4 | 0 | (14) 97128-7888 |
| dantasdiniz | 51 | 3 | 7 | (83) 9654-2142 |
| julialessamusica | 40 | 1 | 1 | — OPT-OUT 26/10 |
| gmc.medicamentos | 37 | 0 | 1 | (44) 9938-4488 |
| financeiro@agrobill | 37 | 2 | 1 | fixo |
| deugamar (Ponto do Vidro) | 35 | 5 | 8 | (85) 3253-7073 fixo |
| nmlicitacoes | 33 | 2 | 1 | sim |
| fcoalves.s1 (Francisco) | 27 | 5 | 5 | — OPT-OUT "para" 29/10 |
| maxescolar.licitacao | 24 | 1 | 0 | — |
| inovecomercial.prude | 24 | 5 | 4 | (42) 9949-9010 |
| maqnete | 24 | 2 | 3 | sim |
| gellybraga106 | 22 | 3 | 3 | — |
| frutasaliancas | 21 | 2 | 3 | sim |
| gfmeirelles | 19 | 0 | 1 | — |
| admangueirasassis | 18 | 1 | 5 | (18) 97683-334 |

**Padrão dominante:** opens >> views. Miriam leu 71 vezes e nunca abriu o app. O produto que ela consome é o email, não o software.

## 3.4 Uso do app (tracking desde 07/10)

| Semana | Usuários únicos | Page views |
|---|---|---|
| 05/10 | 19 | 74 |
| 12/10 | 7 | 10 |
| 19/10 | 9 | 41 |
| 26/10 | 5 | 18 |
| **Total** | | **143** |

## 3.5 Conversão e dinheiro

```
checkout:viewed real (não-owner):  2 — alfaservicomercial (26/10) · diomahospitalar (28/10)
checkout:started:                  10 (maioria teste owner)
payment:submitted:                 4 — TODOS testes do owner
payment:approved:                  3 — TODOS testes do owner (Pix R$1, 28/10)
Assinantes pagantes:               0
checkout_recovery:sent:            3
```

## 3.6 Ciclo de vida de trial

```
trial_email:day1:        40 enviados
trial_email:day3:         7
trial_email:day5:        15
trial_email:day6_urgent: 88
trial_email:day7_expired:109
trial:expired:          112
second_chance:sent:      30 (reparo pós-bug auth)
trial_winback:sent:      24
```

O desbalanceamento D1→D7 mostra o cron de lifecycle ganhando robustez ao longo do período — no início os emails intermediários falhavam/duplicavam.

## 3.7 Opt-outs — a hemorragia cronológica

| Data | Quem |
|---|---|
| 18/09 | coopafren |
| 03/10 | deduse |
| 05/10 | bandeirasonline · walkerbrasil |
| 07/10 | smalteclicita · accmeta |
| 08/10 | licitandrey · mronelicitacoes |
| 13/10 | thaiscff25 · itafamaloc |
| 16/10 | originalimplantes · rayanebisporbs |
| 19/10 | rafaelqtelles |
| 20/10 | licita.autoluk · mwepiseguranca |
| 21/10 | almoxarifado.dlog@ufg.br · propagamultivendas |
| 26/10 | julialessamusica · hidroquimica |
| 28/10 | tatianaararipe11 |
| 29/10 | fcoalves.s1 (o "para" do experimento) |

**21 opt-outs** — ritmo de ~1 a cada 2 dias durante o volume alto. Nenhum complaint de spam registrado via webhook — os opt-outs são legítimos, não fúria.

## 3.8 Fontes de signup

```
email:        146  ┐
email_token:  117  ┘ 93% vieram por email
direct:         7
homologacao:    3
outreach:       1
sem fonte:      9
```

A aquisição é monocanal por design — e funciona.

---

# PARTE IV — O QUE DEU CERTO (evidência por item)

## ✅ 1. Prospecção PNCP → cadastro converte
93% dos signups vieram por email. Na semana de pico, 21% dos que viram o convite completaram cadastro. Para email frio, é número bom. **A isca atas/empenhos + vitrine de dados no /convite funciona.**

## ✅ 2. O digest é consumido como produto
2.167 aberturas, reaberturas de 8-12 dias, leitores de madrugada, Miriam com 71 opens. A base inteira usa o produto **dentro do email**. Isso inverte a tese: o digest não é o gancho do produto — para a maioria, o digest É o produto.

## ✅ 3. Onboarding converte quem chega
88% de conclusão. O gargalo nunca foi o wizard — foi conseguir chegar nele.

## ✅ 4. Infraestrutura de pagamento provada com dinheiro real
Pix Brick inline → QR na tela → webhook assinado (manifest oficial MP) → reconciliação → watchdog "pagou e não ativou". 3 aprovações reais em 28/10. Se amanhã entrar um cliente, ele consegue pagar — isso não era verdade em setembro.

## ✅ 5. Anti-scanner honestiza as métricas
53 honeypots + classificação retroativa + filtros de clique-em-rajada. Sem isso, estaríamos otimizando para bots.

## ✅ 6. Reputação de envio protegida
1,9% de bounce, zero complaints, domínios separados por classe, kill-switches, supressão global instantânea (Francisco bloqueado em <1min). O produto inteiro é entregue por email — a reputação é infraestrutura crítica e está intacta.

## ✅ 7. Torneiras fechadas sem destruir dados
Suspensos não veem dados, não recebem emails, mas a conta e todo o histórico continuam intactos esperando o pagamento. Opt-out silencia o megafone sem apagar o cliente.

## ✅ 8. O filtro de ruído multiplicou a relevância
97% de falso positivo eliminado do matching. O digest pós-filtro é menor e mais certeiro — e é justamente o artefato que a base mais consome.

---

# PARTE V — O QUE NÃO DEU CERTO (causa-raiz por item)

## ❌ 1. A trindade da autenticação — o bug mais caro

**Sintoma medido:** churn alto, "usuários não voltam".
**Causa real:** logout-all + rotação de magic link + links caindo no /login = usuário legítimo fisicamente impedido de voltar.
**Duração:** semanas, invisível nos dashboards (parecia desinteresse).
**Custo:** trials de outubro queimados em lockout; ~2 semanas de dados de retenção inválidos.
**Reparo:** 30 second-chance + 24 winback + reescrita do magic link (concorrente, clique-único).
**Lição:** bug de auth não gera erro — gera ausência. A métrica que o pega é "não voltou", que é ambígua com "não quis".

## ❌ 2. O bug do /blocked — invalidou a pergunta principal

**Sintoma medido:** zero conversão.
**Causa real:** layout client-side jogava suspenso para /blocked ~2s depois de entrar no checkout.
**Duração:** semanas.
**Custo:** impossível saber quantos tentaram pagar e foram expulsos. Alfa (26/10) e Dioma (28/10) são as únicas tentativas visíveis — as duas pós-trial, as duas frustradas.
**Consequência analítica:** toda conclusão de "preço errado" ou "produto sem valor" derivada de zero conversão é inválida. Amostra real: n=2.

## ❌ 3. Email-pesquisa para suspensos — fraco

36 emails pessoais do fundador → 1 resposta ("para"). Suspenso velho não responde pesquisa por email — quem ainda responde email é quem ainda não desistiu (os 3 cliques frios da mesma noite provam). Para a base queimada, o canal de resposta é WhatsApp.

## ❌ 4. WhatsApp: o ativo de R$0 nunca usado

28 números coletados, incluindo 8 dos 15 mais engajados. Zero mensagens enviadas no período inteiro — enquanto a pesquisa competitiva mostrava que **todo** concorrente relevante vende por WhatsApp. O gap de canal mais barato e mais óbvio do trimestre.

## ❌ 5. Trial = clorofórmio

46 trials → 112 expirações → 2 tentativas de checkout visíveis → 0 pagos. O trial de 7 dias sozinho não cria decisão de compra: o usuário recebe o digest grátis, não configura o radar (só 14% dos que completam onboarding configuram), e o trial morre sem urgência real. O digest grátis durante o trial é a anistia que mata a conversão — e ao mesmo tempo é o que gera o engajamento que medimos. Paradoxo não resolvido.

## ❌ 6. R$197 sem validação

O preço foi decidido por análise, não por mercado. A pesquisa competitiva do período:

```
Radar commodity:    R$29–80/mês  (Avistou, Alerta Licitação, LicitaCerta...)
App/IA intermediário: R$101–197  (Licitei, Acumi Pro, Siga Pregão)
Enterprise/robôs:   R$397+        (ConLicitação, Effecti)
```

Dispensa/inexigibilidade + CNPJ-matching viraram commodity — múltiplos concorrentes oferecem. A R$197, o LiciteAgora compete no tier de cima **sem ainda demonstrar o que justifica** (IA nunca foi mostrada no trial, WhatsApp não existe como canal, ativação fraca). Não provado que está errado — provado que está não validado.

## ❌ 7. Aquisição parou — e o funil secou

Durante as semanas de correção, a prospecção foi pausada. Resultado: semana de 26/10 teve 4 convites vistos e 0 cadastros; o estoque de trials zerou em 30/10. Motor desligado = esteira vazia.

## ❌ 8. Onboarding incompleto → radar vazio

Só 7 orgs (14%) configuraram o radar depois do onboarding. Quem não configura recebe digest genérico — e digest genérico não cria dependência. O passo de configuração existe (f0f16be) mas não converte.

---

# PARTE VI — DESCOBERTAS ESTRATÉGICAS

## Descoberta 1 — O produto já existe e está sendo entregue: o briefing

A base não usa o app. Usa o email. Se o LiciteAgora vendesse "briefing diário de licitações do seu CNPJ por WhatsApp/email" a R$49-79, estaria cobrando pelo comportamento que os usuários **já demonstram ter**. O app vira o tier premium para quem quer aprofundar (Raio-X, Radar de Preços, histórico).

## Descoberta 2 — O canal de venda não é o canal de entrega

Email entrega o produto. **WhatsApp fecha a venda.** Todos os concorrentes relevantes confirmam. A sequência correta já foi desenhada no período: email abre a porta → WhatsApp converte com a objeção na mão.

## Descoberta 3 — O ativo defensável não é o radar, é o arquivo

168.155 contratos · 49.334 fornecedores · 6.443 órgãos no banco (dado de 18/10). Radar de palavra-chave qualquer um faz por R$29. O que ninguém commodity faz: **recompra preditiva** — "o órgão X compra medicamento a cada ~45 dias; faz 43" — usando cadência histórica de contratos/empenhos. Esse é o único ativo que justifica preço acima de radar-commodity.

## Descoberta 4 — Opt-out não é ex-cliente

Francisco pediu "para" e a resposta correta implementada foi: megafone desligado, conta intacta, login funcionando, checkout acessível. Se ele voltar sozinho, consegue pagar. Política correta de ciclo de vida: bloquear o canal, não a porta.

## Descoberta 5 — O mercado existe e clica — de fora do funil

Os cliques da madrugada de 30/10 vieram de prospects frios em emails de 12 dias atrás. A demanda por "alerta de oportunidade de compra direta" existe; a conversão dela ainda não.

---

# PARTE VII — ESTADO ATUAL DO SISTEMA (30/10/2026)

## Organizações

```
Total:      45
ACTIVE:      1 (owner)
TRIAL:       1 (Bronelle Comércio — vence 09/11)
SUSPENDED:  42
CANCELLED:   1 (conta de teste)
```

## Em produção e verificado

- ✅ Magic link concorrente (clique único entra, nada mata outro)
- ✅ Paywall completo: /blocked, /config/plan, /checkout acessível a suspenso
- ✅ Suspenso em /convite → paywall (`7e095f9`)
- ✅ Pix Brick inline → QR na tela → webhook MP assinado → polling → reconciliação
- ✅ 3 pagamentos aprovados (teste R$1, 28/10)
- ✅ Torneira de email: trial expirado → zero envio
- ✅ Supressão global de opt-out em todos os senders
- ✅ Separação de domínios: transacional / lifecycle / prospecção (go.)
- ✅ Anti-scanner: honeypot + classificação retroativa
- ✅ Telemetria: FunnelEvent + Clarity identify + tawk

## Passivos abertos (ordem de impacto)

1. **IA nunca demonstrada no trial** — 0 usos na história. O diferencial é invisível.
2. **WhatsApp sem canal** — 28 números parados; `lib/whatsapp.ts` só gera link.
3. **`GET /api/pncp-notifications`** — groupBy sem índice em pncpId; com ~8M linhas a tela principal para.
4. **Endpoints de notificação PNCP sem filtro de org.**
5. **Backup em produção incompleto** — `lib/backup-service.ts` grava em filesystem efêmero da Vercel.
6. **Sem alerta operacional** quando cron/webhook falha.
7. **Multi-CNPJ incompleto** — bloqueia assessorias (maior ticket, menor churn).
8. **Aquisição pausada** — funil sem entrada nova desde ~26/10.
9. **Gates declarados mas não aplicados** — `canUsePublicApi`, `canUseWhiteLabel`, `canUseMultiEmpresa`, `canUseAtas` existem em `lib/plan-gates.ts` sem nunca serem chamados; não prometer essas features.

---

# PARTE VIII — VEREDITO

**Construímos um funil tecnicamente correto sobre uma hipótese de valor não validada.**

O período respondeu com dados:
- Aquisição fria por CNPJ **funciona** (93% dos signups por email, 21% convite→cadastro no pico)
- O email digest **é consumido como produto** (reaberturas de 8-12 dias, opens >> page views)
- O onboarding **converte quem chega** (88%)
- O pagamento **funciona** (Pix aprovado em produção)
- O paywall **está fechado** (verificado rota por rota)

O período **não** respondeu:
- Se alguém paga R$197 (amostra real n=2, contaminada por bug)
- Se pagariam R$67-97 como founder
- Se o briefing sozinho vale mensalidade
- Se o problema é preço, valor, ou canal

A próxima alavanca por eliminação de evidência: **os 8 contatos tier-1 no WhatsApp** — números confirmados, engajamento comprovado, canal onde o mercado decide. A pergunta que o dossiê deixa em aberto só se responde numa conversa, não num dashboard.

---

*Fim do dossiê. Dados extraídos de produção em 30/10/2026 ~11h45 UTC. Compromissos registrados no AGENTS.md não revertidos durante o período.*
