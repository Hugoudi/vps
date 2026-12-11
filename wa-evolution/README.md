# Evolution API — WhatsApp gerenciado (teste)

Ponte entre o wa-sender caseiro e a API oficial. Mesmo motor (Baileys),
mas com reconexão, persistência e webhooks de entrega de verdade.

## Subir (depois do reboot, Docker Desktop rodando)

```bash
docker compose -f wa-evolution/docker-compose.yml up -d
docker logs -f evolution-api        # acompanhar boot
# painel: http://localhost:8080/manager  (API key no topo do compose)
```

## Criar a instância e parear

```bash
APIKEY="<EVO_API_KEY — wa-evolution/.env>"

# 1. cria a instância pedindo código de pareamento pro seu número
curl -X POST http://localhost:8080/instance/create \
  -H "apikey: $APIKEY" -H "Content-Type: application/json" \
  -d '{
    "instanceName": "liciteagora",
    "integration": "WHATSAPP-BAILEYS",
    "number": "556981097833"
  }'

# 2. pega o código de pareamento (ou QR)
curl "http://localhost:8080/instance/connect/liciteagora?number=556981097833" \
  -H "apikey: $APIKEY"
# → retorna pairingCode — digitar no celular igual antes
```

## Teste de envio

```bash
curl -X POST http://localhost:8080/message/sendText/liciteagora \
  -H "apikey: $APIKEY" -H "Content-Type: application/json" \
  -d '{"number":"5534991981085","text":"teste evolution"}'
```

## Webhook (próximo passo da migração)

Apontar pro Next.js: `http://host.docker.internal:3000/api/wa/webhook`
com eventos `MESSAGES_UPSERT` (respostas) e `MESSAGES_UPDATE`
(delivered/read — resolve o sentAt otimista).

## Migração (o que muda no código)

- `wa-sender.ts` → aposentado. O drain da fila vira `POST /message/sendText`.
- `handleResposta` → vira handler do webhook `/api/wa/webhook`.
- Jornada/cron/passos/âncoras: **zero mudança**.

## Parar / resetar

```bash
docker compose -f wa-evolution/docker-compose.yml down     # para
docker compose -f wa-evolution/docker-compose.yml down -v  # apaga TUDO (sessão inclusa)
```
