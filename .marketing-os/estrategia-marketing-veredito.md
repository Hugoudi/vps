# Veredito da Estratégia de Marketing — LiciteAgora
**Data:** 12/10/2026 · **Banca:** Growth Hacker + Email Strategist + Outbound Strategist + Business Strategist
**Pergunta:** a estratégia está correta, ou precisa pivotar?

---

## Veredito consolidado

**A estratégia está CORRETA na essência — não precisa de pivot.** Os 4 especialistas convergiram:

- Aquisição cold-email signal-based (contrato PNCP do próprio lead = melhor sinal de compra que existe pro ICP) — **certo**
- Posicionamento "seu CNPJ como prova" vs concorrentes que vendem lista genérica — **certo e único**
- Pricing/trial 7d sem cartão/self-serve ≤R$397 + sales-led R$797 — **certo**
- Personalização com dados reais em todas as camadas — **acima da média de mercado**
- Deliverability/opt-out/anti-bot — **excelente**

**O problema nunca foi estratégia — é execução no pós-signup.** Funil real: 1.137 enviados → 108 views (9,5% — bom) → 23 signups (21% view→signup — excelente) → 4 viram o radar (18% ativação — quebra aqui) → 1 checkout → 0 pagos.

---

## Convergências dos 4 (sinais fortes — todos chegaram sozinhos)

1. **O canal de ouro está dormindo no código**: `/homologacao/[cnpj]/[ano]/[seq]` são milhares de páginas públicas indexáveis com dados reais — mas `sitemap.ts` só lista 4 URLs. Google não descobre. Fix ~1 dia = único canal que compõe CAC → ~zero.
2. **Ativação é o gargalo, não aquisição**: escalar envio antes de fixar trial→valor só amplifica o vazamento.
3. **WhatsApp quente sim, frio não**: manual e signal-triggered (abriu convite, não assinou em 24-48h) — mass cold queima chip e viola ToS.
4. **PC do dono é SPOF do canal**: prospecção + follow-ups morrem com o PC desligado, sem alarme.
5. **Reply não para cadência**: lead que responde "quero saber mais" continua recebendo breakup — o sinal mais valioso do funil é ignorado e o email sabota a confiança.

## Divergência factual corrigida

O brief dizia "só tier A habilitado" — **o código tem só tier B habilitado na UI** (tier A desabilitado propositalmente: grandes distribuidoras não fecham self-serve). **E o gate é só na UI** — o pipeline diário envia pra todos os tiers. Política de tier precisa ser enforced no pipeline (`--tiers=B`), não só na tela.

---

## Achados novos de risco

| Risco | Detalhe |
|---|---|
| 🔴 **D8 fabrica endorsement** | Copy afirma que empresa real nomeada "analisou com IA em 40s" — risco jurídico, reescrever genérico |
| 🔴 **Cold e transacional no mesmo domínio** | complaint no cold contamina reset de senha — separar subdomínio ou mover cold pro Brevo |
| 🔴 **Opt-out é por email, não CNPJ** | empresa descadastrou `contato@` pode receber em `financeiro@` — viola espírito do art. 18 LGPD |
| 🟠 **Email pós-pagamento inexistente** | webhook ativa e cala — momento de maior dopamina passa mudo |
| 🟠 **Kill-switch contraditório** | `EMAIL_MARKETING_ENABLED` off mata lifecycle de produto junto |
| 🟠 **`signup:abandoned` sem fio** | evento trackeado, `maybeRecoverAbandonedSignup` existe, ninguém chama (~5 linhas) |
| 🟠 **`checkout-recovery` 1x/dia** | doc diz hourly — T1 sai com até 28h de atraso |
| 🟠 **`ata-alerts` não manda email** | alerta de maior valor percebido morre in-app |
| 🟡 **Sem métrica de ativação** | `/bids` não tem tracking — "4 orgs viram o radar" é proxy, não evento. Criar `radar:first_view` |
| 🟡 **`signup:start` superestima abandono** | qualquer toque conta como start — os 38% medem errado |
| 🟡 **Multi-CNPJ overclaimed** | landing diz "todos seus CNPJs", gate real é 1-3 |
| 🟡 **Personalizado sob-consulta vs R$797 self-serve** | contradição direta de oferta |

---

## Prioridades consolidadas (ordem)

### P0 — esta semana
1. Fixar conversão: trial→PROFESSIONAL, radar persistido no welcome, paywall loop ✅(feito), checkout-signup ✅(feito)
2. Email pós-pagamento no webhook approved
3. Wire `maybeRecoverAbandonedSignup` no `signup:abandoned`
4. `checkout-recovery` → hourly
5. Reply detection (parar cadência em resposta — mesmo que manual via endpoint existente)
6. Reescrever claim fabricado do D8

### P1 — semanas 1-2
7. **Sitemap dinâmico** das `/homologacao/*` (o movimento de maior alavancagem de longo prazo)
8. Migrar `outreach-followup` pra Vercel + dead-man switch do pipeline local
9. Separar flags marketing vs produto; separar domínio cold vs transacional
10. Opt-out por CNPJ
11. `ata-alerts` passa a enviar email
12. Enforce tier B no pipeline + gate de dia-da-semana (ter-qui)
13. WhatsApp quente: trigger manual pós-`convite:viewed` sem signup
14. Evento `radar:first_view` em /bids + custo por campaign no scoreboard

### P2 — mês 1+
15. Trial expira → FREE limitado (não penhasco) — mantém no loop de win-back
16. ~~ESSENCIAL R$97 exposto como "só radar"~~ — plano REMOVIDO do produto
17. Dunning (paused/failed) + `planExpiresAt` no Pix anual
18. Heartbeat "radar sem matches 10d → amplie keywords"
19. Prova social v1: 1-2 casos reais do cohort
20. Canal parcerias: assessorias de licitação (white-label já existe) + contadores/sindicatos

### Não fazer agora (tradeoffs explícitos)
- Não subir preço (gargalo é conversão, não valor)
- Não exigir cartão no trial
- Não paid ads/LinkedIn (ICP não compra por feed, CAC inviável)
- Não escalar volume de cold email antes de fixar ativação
- Não trial 14d ainda (medir baseline depois dos fixes)

---

## Unit economics (Business Strategist)

```
Fixo:      R$350-600/mês   margem ~92-95%   break-even 2-4 assinantes
CAC:       R$600-1.800 manual   LTV ~R$4.9k (25m otimista; tratar como R$2.5-3k)
LTV/CAC:   2,7-8x — viável se conversão ≥8% trial→pago
```

O denominador zero de conversão é o binding constraint. Com 8-10% (piso PLG B2B), fecha com folga.
