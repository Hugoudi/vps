/**
 * Backfill local otimizado — usa updateMany em lotes por valor
 * para preencher cidade e modalidade sem precisar do PNCP.
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const CIDADE_PATTERNS = [
  /^MUNICIPIO DE\s+(.+)$/i,
  /^CAMARA MUNICIPAL DE\s+(.+)$/i,
  /^CAMARA DE\s+(.+)$/i,
  /^PREFEITURA MUNICIPAL DE\s+(.+)$/i,
  /^PREFEITURA DE\s+(.+)$/i,
  /^FUNDO MUNICIPAL DE SAUDE DE\s+(.+)$/i,
  /^FUNDO MUNICIPAL DE\s+(.+)$/i,
  /^SECRETARIA MUNICIPAL DE\s+(.+)$/i,
];

const MODALIDADE_PATTERNS = [
  { regex: /dispensa\s+de\s+licita[çc][ãa]o/i, value: "Dispensa de Licitação" },
  { regex: /dispensa\s+eletr[ôo]nica/i, value: "Dispensa Eletrônica" },
  { regex: /dispensa/i, value: "Dispensa de Licitação" },
  { regex: /inexigibilidade/i, value: "Inexigibilidade" },
  { regex: /preg[ãa]o\s+eletr[ôo]nico/i, value: "Pregão Eletrônico" },
  { regex: /preg[ãa]o\s+presencial/i, value: "Pregão Presencial" },
  { regex: /preg[ãa]o/i, value: "Pregão Eletrônico" },
  { regex: /concorr[êe]ncia\s+eletr[ôo]nica/i, value: "Concorrência Eletrônica" },
  { regex: /concorr[êe]ncia/i, value: "Concorrência" },
  { regex: /tomada\s+de\s+pre[çc]os/i, value: "Tomada de Preços" },
  { regex: /convite/i, value: "Convite" },
  { regex: /leil[ãa]o/i, value: "Leilão" },
  { regex: /registro\s+de\s+pre[çc]o/i, value: "Registro de Preço" },
];

function extrairCidade(orgaoNome) {
  if (!orgaoNome) return null;
  for (const pattern of CIDADE_PATTERNS) {
    const match = orgaoNome.match(pattern);
    if (match) {
      return match[1].trim().toLowerCase()
        .replace(/(?:^|\s)\S/g, (c) => c.toUpperCase());
    }
  }
  return null;
}

function extrairModalidade(objeto) {
  if (!objeto) return null;
  for (const { regex, value } of MODALIDADE_PATTERNS) {
    if (regex.test(objeto)) return value;
  }
  return null;
}

async function main() {
  console.log("=== Backfill local otimizado ===\n");

  // 1. Atualizar cidade: agrupar por (orgaoNome, uf) e fazer updateMany
  console.log("Etapa 1: Cidade (por orgaoNome)...");
  const semCidade = await prisma.pncpNotification.findMany({
    where: { cidade: null },
    select: { orgaoNome: true, uf: true },
    distinct: ["orgaoNome"],
  });
  console.log(`  Orgaos distintos sem cidade: ${semCidade.length}`);

  let cidUpdates = 0;
  for (const { orgaoNome, uf } of semCidade) {
    const cidade = extrairCidade(orgaoNome);
    if (!cidade) continue;
    const r = await prisma.pncpNotification.updateMany({
      where: { cidade: null, orgaoNome, ...(uf ? { uf } : {}) },
      data: { cidade },
    });
    cidUpdates += r.count;
  }
  console.log(`  Cidades atualizadas: ${cidUpdates}`);

  // 2. Atualizar modalidade: agrupar por objeto (primeiros 200 chars)
  console.log("\nEtapa 2: Modalidade (por objeto)...");
  const semMod = await prisma.pncpNotification.findMany({
    where: { modalidade: null },
    select: { objeto: true },
    take: 50000,
  });
  console.log(`  Notificacoes sem modalidade: ${semMod.length}`);

  // Agrupa por modalidade extraída
  const porModalidade = new Map();
  let semMatch = 0;
  for (const n of semMod) {
    const mod = extrairModalidade(n.objeto);
    if (!mod) { semMatch++; continue; }
    if (!porModalidade.has(mod)) porModalidade.set(mod, 0);
    porModalidade.set(mod, porModalidade.get(mod) + 1);
  }
  console.log(`  Modalidades encontradas: ${porModalidade.size} tipos`);
  for (const [mod, count] of porModalidade) {
    console.log(`    ${mod}: ${count}`);
  }
  console.log(`  Sem match no objeto: ${semMatch}`);

  // Para cada modalidade, buscar objetos que contêm o padrão e atualizar
  let modUpdates = 0;
  for (const [mod] of porModalidade) {
    const pattern = MODALIDADE_PATTERNS.find((p) => p.value === mod);
    if (!pattern) continue;
    // Usa contains com o termo mais específico
    const termo = mod === "Dispensa de Licitação" ? "dispensa" :
                  mod === "Dispensa Eletrônica" ? "dispensa eletr" :
                  mod === "Inexigibilidade" ? "inexigibilidade" :
                  mod === "Pregão Eletrônico" ? "preg" :
                  mod === "Pregão Presencial" ? "preg" :
                  mod === "Concorrência Eletrônica" ? "concorr" :
                  mod === "Concorrência" ? "concorr" :
                  mod === "Tomada de Preços" ? "tomada de pre" :
                  mod === "Convite" ? "convite" :
                  mod === "Leilão" ? "leil" :
                  mod === "Registro de Preço" ? "registro de pre" : null;
    if (!termo) continue;
    
    const r = await prisma.pncpNotification.updateMany({
      where: { modalidade: null, objeto: { contains: termo, mode: "insensitive" } },
      data: { modalidade: mod },
    });
    modUpdates += r.count;
    console.log(`    ${mod}: ${r.count} atualizadas`);
  }
  console.log(`  Total modalidades atualizadas: ${modUpdates}`);

  // Resultado final
  const withCidade = await prisma.pncpNotification.count({ where: { cidade: { not: null } } });
  const withMod = await prisma.pncpNotification.count({ where: { modalidade: { not: null } } });
  const total = await prisma.pncpNotification.count();
  console.log(`\n=== Resultado final ===`);
  console.log(`Total notificacoes: ${total}`);
  console.log(`Com cidade: ${withCidade} (${Math.round(withCidade/total*100)}%)`);
  console.log(`Com modalidade: ${withMod} (${Math.round(withMod/total*100)}%)`);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("ERRO:", e.message);
  process.exit(1);
});
