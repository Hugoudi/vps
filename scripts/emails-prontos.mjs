const { prisma } = await import("../lib/db.ts");

const total = await prisma.licitanteProspecto.count();
const comEmail = await prisma.licitanteProspecto.count({ where: { email: { not: null, notIn: [""] } } });
const novosComEmail = await prisma.licitanteProspecto.count({ where: { email: { not: null, notIn: [""] }, status: "NOVO" } });

// suprimidos (bounce/catchall/descarte/unsubscribe)
const optouts = await prisma.emailOptOut.findMany({ select: { email: true } });
const suprimidos = new Set(optouts.map(o => o.email.toLowerCase()));

const prontos = await prisma.licitanteProspecto.findMany({
  where: { email: { not: null, notIn: [""] }, status: "NOVO" },
  select: { email: true },
});
const enviaveis = prontos.filter(p => !suprimidos.has(p.email.toLowerCase()));

// por UF top 10
const porUf = await prisma.licitanteProspecto.groupBy({
  by: ["uf"], where: { email: { not: null, notIn: [""] }, status: "NOVO" },
  _count: true, orderBy: { _count: { uf: "desc" } }, take: 10,
});

console.log(`prospectos total:        ${total}`);
console.log(`com email:               ${comEmail}`);
console.log(`NOVO + email:            ${novosComEmail}`);
console.log(`suprimidos (EmailOptOut): ${suprimidos.size}`);
console.log(`ENVIÁVEIS agora:         ${enviaveis.length}`);
console.log("\ntop UF dos enviáveis-ish:");
for (const u of porUf) console.log(`  ${u.uf}: ${u._count}`);
await prisma.$disconnect();
