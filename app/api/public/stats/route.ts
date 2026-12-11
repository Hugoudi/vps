/**
 * GET /api/public/stats
 *
 * Números públicos de cobertura para landing/signup — somente agregados,
 * nenhum dado pessoal. Cache em memória de 1h + rate limit por IP.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TTL_MS = 60 * 60 * 1000; // 1h
let memCache: { at: number; data: PublicStats } | null = null;

interface PublicStats {
  contratosIndexados: number;
  valorTotalMapeado: number;
  orgaosCobertos: number;
  fornecedoresComHistorico: number;
  fornecedoresMeEpp: number;
  segmentosCobertos: number;
  municipiosCobertos: number;
  ufsCobertas: number;
  atasDeRegistro: number;
  empenhos: number;
  orgsAtivas: number;
  signups: number;
  geradoEm: string;
}

async function computeStats(): Promise<PublicStats> {
  const [
    contratosIndexados,
    valorAgg,
    orgaos,
    fornecedores,
    municipios,
    ufs,
    atas,
    empenhos,
    meEpp,
    segmentos,
    orgsAtivas,
    signups,
  ] = await Promise.all([
    prisma.pncpContratoCache.count(),
    prisma.pncpContratoCache.aggregate({ _sum: { valorGlobal: true } }),
    prisma.pncpContratoCache.groupBy({ by: ["nomeOrgao"], where: { nomeOrgao: { not: null } } }),
    prisma.pncpContratoCache.groupBy({ by: ["cnpjFornecedor"], where: { cnpjFornecedor: { not: null } } }),
    prisma.pncpContratoCache.groupBy({ by: ["municipioOrgao"], where: { municipioOrgao: { not: null } } }),
    prisma.pncpContratoCache.groupBy({ by: ["ufOrgao"], where: { ufOrgao: { not: null } } }),
    prisma.pncpContratoCache.count({ where: { tipoContratoNome: { contains: "ata", mode: "insensitive" } } }),
    prisma.pncpContratoCache.count({ where: { tipoContratoNome: { contains: "empenho", mode: "insensitive" } } }),
    prisma.pncpContratoCache.groupBy({
      by: ["cnpjFornecedor"],
      where: {
        cnpjFornecedor: { not: null },
        OR: [
          { porteFornecedor: { contains: "micro", mode: "insensitive" } },
          { porteFornecedor: { contains: "pequeno", mode: "insensitive" } },
          { porteFornecedor: { contains: "mei", mode: "insensitive" } },
        ],
      },
    }),
    prisma.pncpContratoCache.groupBy({ by: ["cnaeDescricaoFornecedor"], where: { cnaeDescricaoFornecedor: { not: null } } }),
    prisma.organization.count({ where: { status: { in: ["TRIAL", "ACTIVE"] } } }),
    prisma.funnelEvent.count({ where: { event: "signup:complete" } }),
  ]);

  return {
    contratosIndexados,
    valorTotalMapeado: valorAgg._sum.valorGlobal ?? 0,
    orgaosCobertos: orgaos.length,
    fornecedoresComHistorico: fornecedores.length,
    fornecedoresMeEpp: meEpp.length,
    segmentosCobertos: segmentos.length,
    municipiosCobertos: municipios.length,
    ufsCobertas: ufs.length,
    atasDeRegistro: atas,
    empenhos,
    orgsAtivas,
    signups,
    geradoEm: new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon";
  const rl = await rateLimit(`public-stats:${ip}`, 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "Muitas requisições." }, { status: 429 });
  }

  try {
    if (!memCache || Date.now() - memCache.at > TTL_MS) {
      memCache = { at: Date.now(), data: await computeStats() };
    }
    return NextResponse.json(memCache.data, {
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "Indisponível." }, { status: 502 });
  }
}
