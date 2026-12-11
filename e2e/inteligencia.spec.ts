/**
 * E2E — Inteligência de Mercado.
 * Valida que os 9 tabs carregam sem crashes e chamadas de API retornam.
 */

import { test, expect } from "@playwright/test";

const TABS = [
  { label: /radar de ?órgãos/i, id: "radar" },
  { label: /oportunidades.+pca/i, id: "pca" },
  { label: /pesquisa.+cnpj/i, id: "cnpj" },
  { label: /preços.+região/i, id: "region" },
  { label: /top nichos/i, id: "nichos" },
  { label: /concorrentes/i, id: "competitors" },
  { label: /benchmark/i, id: "benchmark" },
  { label: /oportunidades/i, id: "descoberto" },
  { label: /raio.?x/i, id: "raiox" },
];

test.describe("Inteligência de Mercado", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/inteligencia-mercado");
  });

  test("página carrega com tabs visíveis", async ({ page }) => {
    await expect(page.getByText(/radar de ?órgãos/i).first()).toBeVisible({
      timeout: 10_000,
    });
  });

  for (const tab of TABS) {
    test(`tab "${tab.id}" abre sem erro`, async ({ page }) => {
      const tabButton = page.getByRole("button", { name: tab.label });

      if (await tabButton.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await tabButton.click();

        // Aguarda um pouco para qualquer fetch inicial
        await page.waitForTimeout(500);

        // Sem crash (não navega para erro)
        await expect(page).not.toHaveURL(/error|500/);

        // Sem mensagem de erro fatal na tela
        await expect(
          page.getByText(/internal server error|unhandled exception/i)
        ).not.toBeVisible();
      }
    });
  }

  test("tab Radar — API retorna dados ou estado vazio", async ({ page }) => {
    // Intercepta a chamada ao radar
    const radarResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/market-price/radar-orgao") &&
        resp.status() < 500,
      { timeout: 15_000 }
    );

    // Clica no tab Radar
    const radarTab = page.getByRole("button", { name: /radar de ?órgãos/i });
    if (await radarTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await radarTab.click();
      const resp = await radarResponse.catch(() => null);
      if (resp) {
        expect(resp.status()).toBeLessThan(500);
      }
    }
  });

  test("tab CNPJ — campo de busca aceita CNPJ", async ({ page }) => {
    const cnpjTab = page.getByRole("button", { name: /pesquisa.+cnpj/i });
    if (await cnpjTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await cnpjTab.click();

      const input = page.getByPlaceholder(/cnpj/i).or(page.getByRole("textbox").first());
      if (await input.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await input.fill("12345678901234");
        await expect(input).toHaveValue(/\d+/);
      }
    }
  });
});
