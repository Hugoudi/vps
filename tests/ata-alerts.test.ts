import { describe, expect, it } from "vitest";
import { generateAlerts } from "@/lib/ata";

describe("Alertas de ATA", () => {
  it("cria alerta nos dias de aviso", () => {
    const hoje = new Date("2024-01-01");
    const dataFim = new Date("2024-01-31");
    const alerts = generateAlerts({ dataFim, diasAviso: [30, 15], hoje });
    expect(alerts.some((a) => a.daysRemaining === 30)).toBe(true);
  });

  it("marca vencida após data fim", () => {
    const hoje = new Date("2024-03-05");
    const dataFim = new Date("2024-03-02");
    const alerts = generateAlerts({ dataFim, diasAviso: [60, 30], hoje });
    expect(alerts[0].type).toBe("VENCIDA");
  });
});
