import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

const db = new PrismaClient({ datasourceUrl: "postgresql://postgres@127.0.0.1:55439/postgres" });
test.afterAll(async () => db.$disconnect());

test("convite → cadastro → retorno → radar pessoal → checkout → webhook", async ({ page, request }, info) => {
  const suffix = `${info.project.name}-${randomUUID()}`;
  const email = `buyer-${suffix}@example.test`;
  const token = randomUUID();
  await db.signupToken.create({ data: {
    token, expiresAt: new Date(Date.now() + 86400000),
    data: { emailForn: email, nomeForn: "Fornecedor E2E", uf: "RO", objeto: "material hospitalar", emailAuth: true },
  } });
  // Simulates only the external Payment Brick; callbacks call our real billing API.
  await page.route("https://sdk.mercadopago.com/js/v2", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.MercadoPago = class {
      bricks() { return { create: async (type, id, settings) => {
        const root = document.getElementById(id);
        root.innerHTML = '<button id="fixture-pay">Pagar Pix de teste</button>';
        root.querySelector('button').onclick = () => settings.callbacks.onSubmit({
          selectedPaymentMethod: 'bank_transfer',
          formData: { transaction_amount: 197, payment_method_id: 'pix', payer: { email: '${email}' } }
        });
        settings.callbacks.onReady();
        return { unmount: async () => { root.innerHTML = ''; } };
      } }; }
    };`,
  }));
  await page.goto(`/convite?t=${token}`);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/welcome/);
  const user = await db.user.findFirstOrThrow({ where: { email } });
  const orgId = user.organizationId!;
  expect(user.mustSetPassword).toBe(true);
  const sessionCookie = (await page.context().cookies()).find(c => c.name === "sessionToken")!;
  expect(sessionCookie).toBeTruthy();

  // Run the real authenticated cleanup with one expired and one valid session.
  await db.session.create({ data: { token: randomUUID(), userId: user.id, organizationId: orgId, expiresAt: new Date(0) } });
  expect((await request.post("/api/cron/logout-all", { headers: { authorization: "Bearer local-e2e-cron" } })).status()).toBe(200);
  expect(await db.session.count({ where: { token: sessionCookie.value } })).toBe(1);
  expect((await page.request.get("/api/auth/me")).status()).toBe(200);

  // Account takeover attempts must not issue a session.
  const minted = await request.post("/api/auth/signup-token", { data: { emailForn: email, emailAuth: true } });
  const forgedToken = (await minted.json()).token;
  const takeover = await request.post("/api/auth/signup", { data: { t: forgedToken, email, emailForn: email, acceptedTerms: true } });
  expect(takeover.status(), "public token must not log into an existing account").toBe(409);
  expect(takeover.headers()["set-cookie"]).toBeUndefined();

  const config = await page.request.post("/api/welcome/config-radar", { data: { keywords: ["material hospitalar"], ufs: ["RO"], cidade: "Porto Velho" } });
  expect(config.status()).toBe(200);
  const scan = await page.request.get("/api/welcome/scan?termo=material%20hospitalar&uf=RO&cidade=Porto%20Velho");
  const results = await scan.json();
  expect(results.totalEncontrado).toBe(1);
  expect(results.results[0].objeto).toContain("hospitalar");
  const mine = await db.pncpNotification.findFirstOrThrow({ where: { organizationId: orgId } });
  const other = await db.organization.create({ data: { name: "Other E2E", slug: suffix, updatedAt: new Date(), status: "ACTIVE" } });
  const foreign = await db.pncpNotification.create({ data: {
    organizationId: other.id, pncpId: `foreign-${suffix}`, keyword: "escolar", objeto: "SEGREDO OUTRA EMPRESA",
    orgaoNome: "Other", orgaoCnpj: "00000000000191", dataPublicacao: new Date(), pncpUrl: "https://pncp.gov.br", score: 999,
  } });
  await page.goto("/");
  await page.locator('a[href="/alerts?scope=my"]').click();
  await expect(page).toHaveURL(/scope=my/);
  const personal = await page.request.get("/api/pncp-notifications?scope=my");
  const notifications = (await personal.json()).notifications;
  expect(notifications.some((n: { id: string }) => n.id === mine.id)).toBe(true);
  expect(notifications.some((n: { id: string }) => n.id === foreign.id)).toBe(false);
  await expect(page.getByText("SEGREDO OUTRA EMPRESA", { exact: false })).toHaveCount(0);
  await page.request.post("/api/pncp-notifications", { data: { id: foreign.id, action: "read" } });
  await page.request.delete(`/api/pncp-notifications?id=${foreign.id}`);
  expect((await db.pncpNotification.findUniqueOrThrow({ where: { id: foreign.id } })).isRead).toBe(false);

  for (const status of ["TRIAL", "SUSPENDED", "CANCELLED"] as const) {
    await db.organization.update({ where: { id: orgId }, data: { status, trialEndsAt: new Date(0) } });
    await page.goto("/checkout/professional");
    await expect(page).toHaveURL(/\/checkout\/professional/);
    await expect(page.locator("#fixture-pay")).toBeVisible();
  }
  await page.locator("#fixture-pay").click();
  await expect.poll(() => db.funnelEvent.count({ where: { organizationId: orgId, event: "payment:pending" } })).toBeGreaterThan(0);
  expect((await db.organization.findUniqueOrThrow({ where: { id: orgId } })).status).toBe("CANCELLED");
  // Client telemetry alone cannot activate the organization.
  await page.request.post("/api/funnel/activity", { data: { event: "payment:approved" } });
  expect((await db.organization.findUniqueOrThrow({ where: { id: orgId } })).status).toBe("CANCELLED");
  const webhook = { id: suffix, type: "payment", action: "payment.updated", data: { id: 90001 } };
  expect((await request.post("/api/billing/webhook-mp", { data: webhook })).status()).toBe(200);
  await expect.poll(async () => (await db.organization.findUniqueOrThrow({ where: { id: orgId } })).status).toBe("ACTIVE");
  expect((await (await request.post("/api/billing/webhook-mp", { data: webhook })).json()).duplicate).toBe(true);
});
