import { describe, it, expect } from "vitest";
import { fmtCurrency, fmtDate, formatCnpj, UFS } from "../../app/components/inteligencia/utils";

describe("fmtCurrency", () => {
  it("formata valor positivo em BRL", () => {
    const result = fmtCurrency(1500.5);
    expect(result).toContain("1.500");
    expect(result).toContain("50");
  });
  it("formata zero", () => {
    const result = fmtCurrency(0);
    expect(result).toContain("0");
  });
  it("formata valor grande", () => {
    const result = fmtCurrency(1_000_000);
    expect(result).toContain("1.000.000");
  });
  it("retorna string", () => {
    expect(typeof fmtCurrency(100)).toBe("string");
  });
});

describe("fmtDate", () => {
  it("formata ISO date string para pt-BR", () => {
    const result = fmtDate("2025-06-15");
    expect(result).toMatch(/15/);
    expect(result).toMatch(/06|jun/i);
    expect(result).toMatch(/2025/);
  });
  it("retorna '-' para null", () => {
    expect(fmtDate(null)).toBe("-");
  });
  it("retorna '-' para undefined", () => {
    expect(fmtDate(undefined)).toBe("-");
  });
  it("retorna '-' para string vazia", () => {
    expect(fmtDate("")).toBe("-");
  });
});

describe("formatCnpj", () => {
  it("formata CNPJ de 14 dígitos corretamente", () => {
    expect(formatCnpj("12345678901234")).toBe("12.345.678/9012-34");
  });
  it("formata CNPJ com zeros", () => {
    expect(formatCnpj("00000000000000")).toBe("00.000.000/0000-00");
  });
  it("retorna string", () => {
    expect(typeof formatCnpj("12345678901234")).toBe("string");
  });
});

describe("UFS", () => {
  it("contém 27 UFs (26 estados + DF)", () => {
    expect(UFS.length).toBe(27);
  });
  it("contém SP", () => {
    expect(UFS).toContain("SP");
  });
  it("contém RJ", () => {
    expect(UFS).toContain("RJ");
  });
  it("contém todas as regiões do Brasil", () => {
    const norte = ["AM", "PA", "AC", "RO", "RR", "AP", "TO"];
    const nordeste = ["MA", "PI", "CE", "RN", "PB", "PE", "AL", "SE", "BA"];
    const centroOeste = ["MT", "MS", "GO", "DF"];
    const sudeste = ["SP", "RJ", "MG", "ES"];
    const sul = ["PR", "SC", "RS"];
    const todas = [...norte, ...nordeste, ...centroOeste, ...sudeste, ...sul];
    for (const uf of todas) {
      expect(UFS).toContain(uf);
    }
  });
  it("não contém duplicatas", () => {
    expect(new Set(UFS).size).toBe(UFS.length);
  });
});
