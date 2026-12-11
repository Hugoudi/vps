/**
 * Configura webhook no Mercado Pago via API
 * e retorna o secret gerado
 */

import "dotenv/config";

const MP_TOKEN = process.env.MP_ACCESS_TOKEN;
const MP_API = "https://api.mercadopago.com";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://liciteagora.com.br";

async function main() {
  console.log("\n=== CONFIGURAR WEBHOOK NO MERCADO PAGO ===\n");

  // 1. Listar webhooks existentes
  console.log("[1] Verificando webhooks existentes...");
  const listRes = await fetch(`${MP_API}/v1/webhooks`, {
    headers: { "Authorization": `Bearer ${MP_TOKEN}` },
  });
  const listData = await listRes.json().catch(() => ({}));
  console.log(`  Status: ${listRes.status}`);
  console.log(`  Webhooks atuais: ${JSON.stringify(listData).substring(0, 300)}`);

  // 2. Criar webhook
  const webhookUrl = `${APP_URL}/api/billing/webhook-mp`;
  console.log(`\n[2] Criando webhook para URL: ${webhookUrl}`);

  const createRes = await fetch(`${MP_API}/v1/webhooks`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url: webhookUrl,
      events: [
        "payment.created",
        "payment.updated",
        "payment.refunded",
        "payment.chargeback",
        "subscription.authorized",
        "subscription.updated",
        "subscription.cancelled",
      ],
    }),
  });
  const createData = await createRes.json().catch(() => ({}));
  console.log(`  Status: ${createRes.status}`);
  console.log(`  Resposta: ${JSON.stringify(createData, null, 2)}`);

  if (createData.id) {
    console.log(`\n  ✅ Webhook criado! ID: ${createData.id}`);
    if (createData.secret) {
      console.log(`\n  🔑 SECRET: ${createData.secret}`);
      console.log(`  Cole este valor no .env: MP_WEBHOOK_SECRET=${createData.secret}`);
    } else {
      console.log(`\n  ⚠️ Secret não retornado na resposta.`);
      console.log(`  Verifique no painel: https://www.mercadopago.com.br/developers/panel`);
    }
  }

  // 3. Listar novamente para confirmar
  console.log(`\n[3] Confirmando webhook criado...`);
  const confirmRes = await fetch(`${MP_API}/v1/webhooks`, {
    headers: { "Authorization": `Bearer ${MP_TOKEN}` },
  });
  const confirmData = await confirmRes.json().catch(() => ({}));
  console.log(`  Status: ${confirmRes.status}`);
  if (confirmData.webhooks) {
    for (const w of confirmData.webhooks) {
      console.log(`    • ID: ${w.id} | URL: ${w.url} | Eventos: ${w.events?.join(", ")}`);
    }
  } else {
    console.log(`  Resposta: ${JSON.stringify(confirmData).substring(0, 300)}`);
  }
}

main().catch(console.error);
