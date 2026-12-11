/**
 * GET /api/cron/enrich-contratos
 *
 * Cron de enriquecimento automático de CNPJs sem email.
 * Roda a cada 10 minutos — processa 5 CNPJs por vez.
 * 288 runs/dia × 5 CNPJs = 1440 CNPJs/dia → cobre 1000+ sem problemas.
 *
 * Prioridade: mais recentes sem email primeiro.
 * Respeita rate limit: 3s entre CNPJs + fallback sequencial entre fontes.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { ATA_EMPENHO_OR } from "@/lib/ata-empenho";
import { classifyContrato } from "@/lib/classify-contrato";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime     = "nodejs";
export const maxDuration = 120;

// 3 fontes + 5s entre fontes | avg ~3.5s/CNPJ | 30 × 3.5 ≈ 105s < 120s maxDuration
// cron 5min: 288 runs/dia × 30 = 8.640 CNPJs/dia × 92% = ~7.950 emails/dia ≈ 8k/dia
const BATCH          = 30;
const INTER_DELAY_MS = 200; // entre CNPJs

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  // Busca CNPJs únicos sem email (janela de 365d = mesma da fila de validação;
  // enriquecer contratos mais antigos não alimenta o disparo), nunca tentados
  // ou tentados há mais de 1h
  const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000);

  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor:  { not: null as null },
      emailFornecedor: null,
      dataPublicacao:  { gte: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) },
      AND: [{ OR: ATA_EMPENHO_OR }], // só docs de ata/empenho (foco da plataforma)
      OR: [
        { enrichedAt: null },
        { enrichedAt: { lt: umaHoraAtras } },
      ],
    },
    select:  { cnpjFornecedor: true, objeto: true, valorGlobal: true },
    orderBy: [
      { enrichedAt: { sort: "asc", nulls: "first" } },
      { dataPublicacao: "desc" },
    ],
    take: BATCH * 4, // pega mais para ter CNPJs únicos suficientes
  });

  const cnpjsUnicos = [...new Set(rows.map((r) => r.cnpjFornecedor!))].slice(0, BATCH);
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

  const remaining = await prisma.pncpContratoCache.groupBy({
    by: ["cnpjFornecedor"],
    where: {
      cnpjFornecedor:  { not: null as null },
      emailFornecedor: null,
      dataPublicacao:  { gte: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) },
      AND: [{ OR: ATA_EMPENHO_OR }],
    },
  }).then((r) => r.length);

  let enriched = 0;
  let comEmail  = 0;
  const agora   = new Date();
  // Para antes do timeout do Vercel: 15s de buffer de segurança
  const deadline = Date.now() + (maxDuration - 15) * 1000;

  // Sequencial com delay — paralelo causa rate limit silencioso (14% vs 60% cobertura)
  for (let i = 0; i < cnpjsUnicos.length; i++) {
    if (Date.now() > deadline) break; // para antes do Vercel matar a função

    const cnpj  = cnpjsUnicos[i] as string;
    const dados = await enrichCnpj(cnpj, i % 3);

    const updateData: Record<string, unknown> = { enrichedAt: agora };
    if (dados?.email)         updateData.emailFornecedor         = dados.email;
    if (dados?.telefone)      updateData.telefoneFornecedor      = dados.telefone;
    if (dados?.nomeFantasia)  updateData.nomeFantasiaFornecedor  = dados.nomeFantasia;
    if (dados?.porte)         updateData.porteFornecedor         = dados.porte;
    if (dados?.cnae)          updateData.cnaeFornecedor          = dados.cnae;
    if (dados?.cnaeDescricao) updateData.cnaeDescricaoFornecedor = dados.cnaeDescricao;

    await prisma.pncpContratoCache.updateMany({
      where: dados?.email
        ? { cnpjFornecedor: cnpj }
        : { cnpjFornecedor: cnpj, emailFornecedor: null },
      data: updateData,
    });

    if (dados?.cnae || dados?.cnaeDescricao) {
      const registros = await prisma.pncpContratoCache.findMany({
        where:  { cnpjFornecedor: cnpj },
        select: { id: true, objeto: true, valorGlobal: true },
      });
      await Promise.all(registros.map((r) =>
        prisma.pncpContratoCache.update({
          where: { id: r.id },
          data:  classifyContrato({ objeto: r.objeto, valorGlobal: r.valorGlobal, cnae: dados?.cnae, cnaeDescricao: dados?.cnaeDescricao }),
        }).catch(() => {})
      ));
    }

    enriched++;
    if (dados?.email) comEmail++;
    if (i < cnpjsUnicos.length - 1) await sleep(INTER_DELAY_MS);
  }

  return NextResponse.json({
    ok: true,
    enriched,
    comEmail,
    semEmail: enriched - comEmail,
    remaining: Math.max(0, remaining - enriched),
  });
}
