import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function clean(str?: string | null) {
  return typeof str === "string" ? str.replace(/\*\*/g, "").trim() : str;
}

async function main() {
  const stringFields = [
    "orgao",
    "numeroProcesso",
    "numeroEdital",
    "resumoCompleto",
    "parecerCompleto",
    "bloco1_identificacao",
    "bloco2_objeto",
    "bloco3_habilitacao_juridica",
    "bloco4_qualificacao_economica",
    "bloco5_qualificacao_tecnica",
    "bloco6_sancoes",
    "bloco7_pagamento",
    "bloco8_alertas",
  ] as const;

  const records = await prisma.licitacoes.findMany();
  let updated = 0;

  for (const rec of records) {
    const updates: Record<string, any> = {};

    for (const field of stringFields) {
      const current = (rec as any)[field] as string | null | undefined;
      const next = clean(current);
      if (next !== current) updates[field] = next;
    }

    // Limpar cabecalho (JSON)
    if (rec.cabecalho && typeof rec.cabecalho === "object") {
      const cab = { ...(rec.cabecalho as any) };
      let changed = false;
      for (const key of Object.keys(cab)) {
        if (typeof cab[key] === "string") {
          const next = clean(cab[key]);
          if (next !== cab[key]) {
            cab[key] = next;
            changed = true;
          }
        }
      }
      if (changed) updates.cabecalho = cab;
    }

    if (Object.keys(updates).length > 0) {
      await prisma.licitacoes.update({ where: { id: rec.id }, data: updates });
      updated += 1;
    }
  }

  console.log(`Limpeza concluída. Registros atualizados: ${updated}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
