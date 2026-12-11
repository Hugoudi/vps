/**
 * Teste de integração: simula o usuário cadastrando a keyword "computador"
 * e verifica quantas licitações foram encontradas e se o email foi enviado.
 *
 * Abordagem de caixa preta:
 *  - Usa dados reais via API pública do PNCP (sem mock de rede)
 *  - Mocka apenas Prisma (DB) e email (SMTP)
 *  - Verifica o comportamento observável: stats.matches, stats.emailsSent
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ── Mocks de infraestrutura (não de lógica de negócio) ───────────────────────

// Redis — desativado para o teste (acquireLock retorna true implicitamente)
vi.mock("@upstash/redis", () => ({
  Redis: vi.fn().mockImplementation(() => ({
    set: vi.fn().mockResolvedValue("OK"),
    del: vi.fn().mockResolvedValue(1),
  })),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Keyword "computador" cadastrada pela organização fictícia
const ORG_ID = "org-computador-test";
const USER_EMAIL = "compras@prefeitura.example.com";

const mockPncpKeywordFindMany = vi.fn().mockResolvedValue([
  { organizationId: ORG_ID, keyword: "computador" },
]);

const mockUpsert   = vi.fn().mockImplementation(async ({ create }) => ({
  ...create,
  id: `notif-${Math.random()}`,
  createdAt: new Date(),               // isNew = true
  updatedAt: new Date(),
}));

const mockUserFindMany = vi.fn().mockResolvedValue([
  { id: "user-1", email: USER_EMAIL, name: "Luis Compras", organizationId: ORG_ID },
]);

vi.mock("@/lib/db", () => ({
  prisma: {
    pncpKeyword:       { findMany: mockPncpKeywordFindMany },
    pncpNotification:  { upsert: mockUpsert },
    user:              { findMany: mockUserFindMany },
  },
}));

const mockSendAlert = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/email", () => ({
  sendPncpMatchAlert: mockSendAlert,
}));

// ── Helper ───────────────────────────────────────────────────────────────────

function makeRequest() {
  process.env.CRON_SECRET = "test-secret";
  return new NextRequest("http://localhost/api/cron/pncp-scan", {
    method: "GET",
    headers: { authorization: "Bearer test-secret" },
  });
}

// ── Testes ───────────────────────────────────────────────────────────────────

describe("Fluxo pncp-scan — usuário com keyword 'computador'", () => {
  let GET: (req: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    vi.clearAllMocks();

    // Re-importa a rota a cada teste
    vi.resetModules();

    // Redis env — força lock desativado para não depender da conexão real
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    const mod = await import("@/app/api/cron/pncp-scan/route");
    GET = mod.GET;
  });

  it(
    "encontra licitações com 'computador' no PNCP e envia email para o usuário",
    async () => {
      const res = await GET(makeRequest());
      expect(res.status).toBe(200);

      const body = await res.json() as {
        ok: boolean;
        stats: {
          contratacoes: number;
          matches: number;
          inserted: number;
          emailsSent: number;
          errors: string[];
        };
        note?: string;
      };

      console.log("\n=== Resultado do scan ===");
      console.log(`  Contratações lidas do PNCP : ${body.stats?.contratacoes ?? "N/A"}`);
      console.log(`  Matches para 'computador'  : ${body.stats?.matches ?? "N/A"}`);
      console.log(`  Notificações inseridas      : ${body.stats?.inserted ?? "N/A"}`);
      console.log(`  Emails enviados             : ${body.stats?.emailsSent ?? "N/A"}`);
      if (body.stats?.errors?.length) {
        console.log(`  Erros                       : ${body.stats.errors.join(", ")}`);
      }
      if (body.note) {
        console.log(`  Nota                        : ${body.note}`);
      }
      console.log("========================\n");

      expect(body.ok).toBe(true);

      // O PNCP deve retornar ao menos 1 contratação quando chamado com dados reais
      // (scan de 50 páginas × 50 itens = ~2500 propostas abertas)
      expect(body.stats.contratacoes).toBeGreaterThan(0);

      // Se encontrou matches: deve ter persistido e enviado email
      if (body.stats.matches > 0) {
        expect(body.stats.inserted).toBe(body.stats.matches);
        // 1 usuário por org → 1 email por match inserido
        expect(body.stats.emailsSent).toBe(body.stats.inserted);
        expect(mockSendAlert).toHaveBeenCalledWith(
          USER_EMAIL,
          "Luis Compras",
          expect.objectContaining({
            keyword: "computador",
            objeto:  expect.any(String),
            pncpUrl: expect.stringContaining("pncp.gov.br"),
          }),
        );
      } else {
        // Aceitável: "computador" pode não estar em nenhuma licitação aberta hoje
        console.log("  (nenhum match hoje para 'computador' — comportamento esperado)");
        expect(body.stats.emailsSent).toBe(0);
        expect(mockSendAlert).not.toHaveBeenCalled();
      }

      // Nunca deve ter erros críticos
      expect(body.stats.errors).toHaveLength(0);
    },
    // Timeout estendido: o teste faz chamadas reais ao PNCP (pode demorar ~30 s)
    120_000,
  );

  it("retorna 401 quando o Bearer token estiver incorreto", async () => {
    process.env.CRON_SECRET = "secret-correto";
    const req = new NextRequest("http://localhost/api/cron/pncp-scan", {
      method: "GET",
      headers: { authorization: "Bearer token-errado" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("ignora org sem keywords cadastradas (note: no_keywords)", async () => {
    mockPncpKeywordFindMany.mockResolvedValueOnce([]);
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    // Pode retornar note=no_keywords OU ok=true sem matches
    expect(body.ok).toBe(true);
    expect(mockSendAlert).not.toHaveBeenCalled();
  }, 120_000);

  it("não envia email duplicado para licitação já notificada (upsert idempotente)", async () => {
    // Simula licitação já existente no banco: upsert retorna createdAt no passado
    const passado = new Date(Date.now() - 60_000); // 1 minuto atrás
    mockUpsert.mockImplementation(async ({ create }) => ({
      ...create,
      id: "notif-existente",
      createdAt: passado,       // isNew = false
      updatedAt: passado,
    }));

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json() as any;

    // inserted = 0 pois nenhuma é nova
    expect(body.stats.inserted).toBe(0);
    expect(body.stats.emailsSent).toBe(0);
    expect(mockSendAlert).not.toHaveBeenCalled();
  }, 120_000);
});
