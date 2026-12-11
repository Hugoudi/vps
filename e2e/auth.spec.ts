/**
 * E2E — Fluxo de autenticação.
 * Valida login, proteção de rotas e logout.
 */

import { test, expect } from "@playwright/test";

test.describe("Autenticação", () => {
  test("página de login carrega corretamente", async ({ page }) => {
    // Usa sessão sem auth para testar o login
    await page.context().clearCookies();
    await page.goto("/login");

    await expect(page).toHaveURL(/login/);
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/senha/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /entrar/i })).toBeVisible();
  });

  test("rota protegida redireciona para login sem sessão", async ({ page }) => {
    await page.context().clearCookies();
    await page.goto("/licitacoes");

    // Deve redirecionar para login
    await expect(page).toHaveURL(/login/);
  });

  test("usuário autenticado acessa dashboard", async ({ page }) => {
    // storageState já está carregado via playwright.config.ts
    await page.goto("/");
    await expect(page).not.toHaveURL(/login/);
  });

  test("credenciais inválidas exibem mensagem de erro", async ({ page }) => {
    await page.context().clearCookies();
    await page.goto("/login");

    await page.getByLabel(/email/i).fill("invalido@exemplo.com");
    await page.getByLabel(/senha/i).fill("senhaerrada123");
    await page.getByRole("button", { name: /entrar/i }).click();

    // Aguarda mensagem de erro aparecer
    await expect(
      page.getByText(/credenciais|inválid|incorret|erro/i)
    ).toBeVisible({ timeout: 5_000 });

    // Permanece na página de login
    await expect(page).toHaveURL(/login/);
  });
});
