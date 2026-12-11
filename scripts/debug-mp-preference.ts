/**
 * Debug: Criar preferência no Mercado Pago e mostrar erro detalhado
 */

import "dotenv/config";

const MP_TOKEN = process.env.MP_ACCESS_TOKEN;
const MP_API = "https://api.mercadopago.com";

async function main() {
  console.log("\n=== DEBUG: Criar preferência Checkout Pro ===\n");

  // Tentativa 1: payload exato do código atual
  console.log("[TENTATIVA 1] Payload igual ao código de produção\n");
  const payload1 = {
    items: [{
      id: "PROFESSIONAL_annual_onetime",
      title: "Plano Profissional — LiciteAgora — Pagamento único",
      quantity: 1,
      unit_price: 999.90,
      currency_id: "BRL",
    }],
    payer: {
      name: "Empresa Teste LTDA",
      email: "teste@empresa.com.br",
    },
    payment_methods: {
      excluded_payment_types: [],
      installments: 1,
    },
    back_urls: {
      success: "https://example.com/config/plan?status=approved",
      pending: "https://example.com/config/plan?status=pending",
      failure: "https://example.com/config/plan?status=failure",
    },
    auto_return: "approved",
    external_reference: JSON.stringify({
      organizationId: "test-org-001",
      plan: "PROFESSIONAL",
      period: "annual",
      type: "onetime_annual",
    }),
    notification_url: "https://example.com/webhook",
    statement_descriptor: "LICITEAGORA",
  };

  console.log("Payload:", JSON.stringify(payload1, null, 2), "\n");

  const res1 = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload1),
  });
  const data1 = await res1.json().catch(() => ({}));
  console.log(`Status: ${res1.status}`);
  console.log(`Resposta:`, JSON.stringify(data1, null, 2));

  // Tentativa 2: payload mínimo
  console.log("\n\n[TENTATIVA 2] Payload mínimo\n");
  const payload2 = {
    items: [{
      title: "Teste",
      quantity: 1,
      unit_price: 10,
      currency_id: "BRL",
    }],
  };

  const res2 = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload2),
  });
  const data2 = await res2.json().catch(() => ({}));
  console.log(`Status: ${res2.status}`);
  console.log(`Resposta:`, JSON.stringify(data2, null, 2));

  // Tentativa 3: sem statement_descriptor (pode não ser suportado em sandbox)
  console.log("\n\n[TENTATIVA 3] Sem statement_descriptor\n");
  const payload3 = { ...payload1 };
  delete (payload3 as any).statement_descriptor;
  
  const res3 = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload3),
  });
  const data3 = await res3.json().catch(() => ({}));
  console.log(`Status: ${res3.status}`);
  console.log(`Resposta:`, JSON.stringify(data3, null, 2));

  // Tentativa 4: sem payment_methods.excluded_payment_types (array vazio pode causar erro)
  console.log("\n\n[TENTATIVA 4] Sem excluded_payment_types vazio\n");
  const payload4 = { ...payload1 };
  (payload4 as any).payment_methods = { installments: 1 };
  
  const res4 = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload4),
  });
  const data4 = await res4.json().catch(() => ({}));
  console.log(`Status: ${res4.status}`);
  console.log(`Resposta:`, JSON.stringify(data4, null, 2));

  // Tentativa 5: sem notification_url (sandbox pode rejeitar URLs não-HTTPS válidas)
  console.log("\n\n[TENTATIVA 5] Sem notification_url e sem back_urls\n");
  const payload5 = { ...payload1 };
  delete (payload5 as any).notification_url;
  delete (payload5 as any).back_urls;
  delete (payload5 as any).auto_return;
  
  const res5 = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${MP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload5),
  });
  const data5 = await res5.json().catch(() => ({}));
  console.log(`Status: ${res5.status}`);
  console.log(`Resposta:`, JSON.stringify(data5, null, 2));
}

main().catch(console.error);
