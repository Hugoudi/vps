import { describe, it, expect } from "vitest";
import {
  byRegionCacheKey,
  benchmarkCacheKey,
  raioXCacheKey,
  byCnpjCacheKey,
  winnersCacheKey,
  radarOrgaoCacheKey,
  fracassadasCacheKey,
  topNichosCacheKey,
  CACHE_TTL_6H,
  CACHE_TTL_2H,
  CACHE_TTL_30M,
} from "../pncp-cache";

describe("byRegionCacheKey", () => {
  it("normaliza produto para lowercase com underscores", () => {
    expect(byRegionCacheKey("Notebook Dell", "SP", "2025")).toBe(
      "by-region:notebook_dell:SP:2025"
    );
  });
  it("usa 'all' quando uf ou ano estão em branco", () => {
    expect(byRegionCacheKey("cadeira", "", "")).toBe(
      "by-region:cadeira:all:all"
    );
  });
  it("remove espaços extras", () => {
    expect(byRegionCacheKey("  monitor  ", "RJ", "2024")).toBe(
      "by-region:monitor:RJ:2024"
    );
  });
});

describe("benchmarkCacheKey", () => {
  it("gera chave correta com todos os parâmetros", () => {
    expect(benchmarkCacheKey("impressora", "MG", "2025-01-01", "2025-12-31")).toBe(
      "benchmark:impressora:MG:2025-01-01:2025-12-31"
    );
  });
  it("usa 'all' quando uf está em branco", () => {
    expect(benchmarkCacheKey("teclado", "", "2025-01-01", "2025-06-30")).toBe(
      "benchmark:teclado:all:2025-01-01:2025-06-30"
    );
  });
  it("normaliza termo com espaços", () => {
    expect(benchmarkCacheKey("Monitor LED 24", "SP", "2024-01-01", "2024-12-31")).toBe(
      "benchmark:monitor_led_24:SP:2024-01-01:2024-12-31"
    );
  });
});

describe("raioXCacheKey", () => {
  it("gera chave com CNPJ limpo", () => {
    expect(raioXCacheKey("12345678901234")).toBe("raio-x:12345678901234");
  });
});

describe("byCnpjCacheKey", () => {
  it("gera chave com CNPJ", () => {
    expect(byCnpjCacheKey("98765432100012")).toBe("by-cnpj:98765432100012");
  });
});

describe("winnersCacheKey", () => {
  it("normaliza termo e gera chave completa", () => {
    expect(winnersCacheKey("Notebook Lenovo", "GO", "2025-01-01", "2025-12-31")).toBe(
      "winners:notebook_lenovo:GO:2025-01-01:2025-12-31"
    );
  });
  it("usa 'all' quando uf está em branco", () => {
    expect(winnersCacheKey("switch", "", "2025-01-01", "2025-06-30")).toBe(
      "winners:switch:all:2025-01-01:2025-06-30"
    );
  });
});

describe("radarOrgaoCacheKey", () => {
  it("gera chave com data de hoje no formato YYYY-MM-DD", () => {
    const key = radarOrgaoCacheKey();
    const today = new Date().toISOString().slice(0, 10);
    expect(key).toBe(`radar-orgao:${today}`);
  });
  it("não muda dentro do mesmo dia", () => {
    expect(radarOrgaoCacheKey()).toBe(radarOrgaoCacheKey());
  });
});

describe("fracassadasCacheKey", () => {
  it("gera chave com uf, termo e dias", () => {
    expect(fracassadasCacheKey("SP", "notebook", "90")).toBe(
      "fracassadas:SP:notebook:90"
    );
  });
  it("usa 'all' quando uf e termo estão em branco", () => {
    expect(fracassadasCacheKey("", "", "60")).toBe("fracassadas:all:all:60");
  });
  it("normaliza termo com acentos (já normalizado pelo caller)", () => {
    expect(fracassadasCacheKey("BA", "computador", "30")).toBe(
      "fracassadas:BA:computador:30"
    );
  });
});

describe("topNichosCacheKey", () => {
  it("gera chave com ano, limit e query", () => {
    expect(topNichosCacheKey("2025", "10", "notebook")).toBe(
      "top-nichos:2025:10:notebook"
    );
  });
  it("usa 'all' quando q está em branco", () => {
    expect(topNichosCacheKey("2025", "5", "")).toBe("top-nichos:2025:5:all");
  });
});

describe("Constantes de TTL", () => {
  it("TTL_6H = 21600 segundos", () => {
    expect(CACHE_TTL_6H).toBe(21600);
  });
  it("TTL_2H = 7200 segundos", () => {
    expect(CACHE_TTL_2H).toBe(7200);
  });
  it("TTL_30M = 1800 segundos", () => {
    expect(CACHE_TTL_30M).toBe(1800);
  });
  it("TTL_6H > TTL_2H > TTL_30M", () => {
    expect(CACHE_TTL_6H).toBeGreaterThan(CACHE_TTL_2H);
    expect(CACHE_TTL_2H).toBeGreaterThan(CACHE_TTL_30M);
  });
});
