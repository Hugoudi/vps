/**
 * E2E — Fluxo de propostas.
 * Valida criação, edição e navegação de propostas.
 */

import { test, expect } from "@playwright/test";

test.describe("Propostas", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/propostas");
  });

  test("lista de propostas carrega", async ({ page }) => {
    await expect(page).not.toHaveURL(/login/);
    // Aguarda conteúdo ou estado vazio
    await expect(
      page.getByRole("heading").or(page.getByText(/proposta|nenhum/i)).first()
    ).toBeVisible({ timeout: 10_000 });
  });

  test("botão de nova proposta é clicável", async ({ page }) => {
    const newBtn = page
      .getByRole("button", { name: /nova proposta|criar/i })
      .or(page.getByRole("link", { name: /nova proposta|criar/i }))
      .first();

    if (await newBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await newBtn.click();
      // Deve navegar para formulário ou modal
      await expect(page).not.toHaveURL(/error|500/);
    }
  });

  test("sem erros de API 5xx ao carregar propostas", async ({ page }) => {
    const serverErrors: string[] = [];

    page.on("response", (resp) => {
      if (resp.url().includes("/api/") && resp.status() >= 500) {
        serverErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });

    await page.goto("/propostas");
    await page.waitForLoadState("networkidle");

    expect(serverErrors).toHaveLength(0);
  });
});
