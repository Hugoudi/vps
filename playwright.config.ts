import { defineConfig, devices } from "@playwright/test";

/**
 * Configuração do Playwright para testes E2E.
 *
 * Em CI: roda contra a URL de staging/preview (PLAYWRIGHT_BASE_URL).
 * Em dev local: sobe o servidor Next.js automaticamente.
 *
 * Variáveis necessárias para os testes:
 *   E2E_EMAIL    — email de um usuário de teste ativo
 *   E2E_PASSWORD — senha do usuário de teste
 *   PLAYWRIGHT_BASE_URL — (opcional) URL base; padrão: http://localhost:3000
 */

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",

  use: {
    baseURL: BASE_URL,
    // Persiste autenticação entre testes do mesmo arquivo
    storageState: "e2e/.auth/session.json",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    // Setup global: faz login e salva sessão
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
      use: { storageState: { cookies: [], origins: [] } },
    },

    // Testes com Chromium usando sessão autenticada
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
  ],

  // Sobe Next.js automaticamente em dev local
  webServer: process.env.CI
    ? undefined
    : {
        command: "npm run dev",
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
