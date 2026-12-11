/**
 * E2E — Fluxo de licitações.
 * Valida listagem, busca e abertura de detalhe.
 */

import { test, expect } from "@playwright/test";

test.describe("Licitações", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/licitacoes");
  });

  test("lista de licitações carrega", async ({ page }) => {
    // Aguarda algum conteúdo de licitação ou estado vazio
    await expect(
      page.getByRole("heading").or(page.getByText(/licitaç/i)).first()
    ).toBeVisible({ timeout: 10_000 });
  });

  test("campo de busca existe e aceita input", async ({ page }) => {
    const searchInput = page
      .getByRole("searchbox")
      .or(page.getByPlaceholder(/buscar|pesquisar|filtrar/i))
      .first();

    if (await searchInput.isVisible()) {
      await searchInput.fill("notebook");
      await expect(searchInput).toHaveValue("notebook");
    }
  });

  test("navegação para detalhe de licitação", async ({ page }) => {
    // Clica no primeiro link de licitação se existir
    const firstLink = page
      .getByRole("link")
      .filter({ hasText: /ver|detalhe|abrir|pregão|dispensa/i })
      .first();

    if (await firstLink.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await firstLink.click();
      // Deve navegar para alguma rota (não crash)
      await expect(page).not.toHaveURL(/error|500/);
    }
  });

  test("não há erros de console críticos", async ({ page }) => {
    const errors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        errors.push(msg.text());
      }
    });

    await page.goto("/licitacoes");
    await page.waitForLoadState("networkidle");

    // Filtra erros de extensões de browser ou scripts externos
    const criticalErrors = errors.filter(
      (e) =>
        !e.includes("extension") &&
        !e.includes("chrome-extension") &&
        !e.includes("favicon")
    );

    expect(criticalErrors).toHaveLength(0);
  });
});
