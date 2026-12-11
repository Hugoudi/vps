import { test, expect } from "@playwright/test";

test.use({ storageState: undefined });

test.describe("Health e páginas públicas", () => {
  test("/api/health responde 200", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
  });

  test("página de login carrega", async ({ page }) => {
    await page.goto("/login");
    await expect(page).toHaveURL(/login/);
    await expect(page.getByRole("button", { name: /entrar/i })).toBeVisible();
  });
});
