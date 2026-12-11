import { describe, expect, it } from "vitest";
import { canEmpenhar, canEntregar } from "@/lib/ata";

describe("ATA saldos", () => {
  it("bloqueia empenho acima do saldo", () => {
    const res = canEmpenhar({ contratada: 100, empenhada: 90, novaQuantidade: 20 });
    expect(res.ok).toBe(false);
  });

  it("permite empenho dentro do saldo", () => {
    const res = canEmpenhar({ contratada: 100, empenhada: 40, novaQuantidade: 60 });
    expect(res.ok).toBe(true);
    expect(res.novoEmpenhado).toBe(100);
  });

  it("bloqueia entrega acima do empenhado", () => {
    const res = canEntregar({ empenhada: 50, entregue: 10, novaQuantidade: 50 });
    expect(res.ok).toBe(false);
  });

  it("permite entrega até o empenhado", () => {
    const res = canEntregar({ empenhada: 50, entregue: 10, novaQuantidade: 40 });
    expect(res.ok).toBe(true);
    expect(res.novoEntregue).toBe(50);
  });
});
