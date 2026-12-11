/**
 * Setup global de autenticação para os testes E2E.
 * Faz login uma vez e salva o cookie de sessão para todos os testes.
 *
 * Requer variáveis de ambiente:
 *   E2E_EMAIL    — email do usuário de teste
 *   E2E_PASSWORD — senha do usuário de teste
 */

import { test as setup, expect } from "@playwright/test";
import path from "path";

const SESSION_FILE = path.join(__dirname, ".auth/session.json");

setup("autenticar usuário de teste", async ({ page }) => {
  const email = process.env.E2E_EMAIL ?? "e2e@controle.local";
  const password = process.env.E2E_PASSWORD ?? "E2ETest@123";

  await page.goto("/login");
  await expect(page).toHaveURL(/login/);

  // Preenche credenciais
  await page.getByLabel(/email/i).fill(email as string);
  await page.getByLabel(/senha/i).fill(password as string);

  // Submete (Turnstile é bypassado em NODE_ENV=development)
  await page.getByRole("button", { name: /entrar/i }).click();

  // Aguarda redirecionamento pós-login (para dashboard ou licitações)
  await page.waitForURL((url) => !url.pathname.includes("/login"), {
    timeout: 10_000,
  });

  // Persiste cookies e localStorage
  await page.context().storageState({ path: SESSION_FILE });
});
