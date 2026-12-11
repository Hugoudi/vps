const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } } });
const KWS = ["mídia","midia","publicidade","publicitária","social media","tráfego","propaganda","divulgação"];
const notifs = await prisma.pncpNotification.findMany({
  where: { organizationId: org.id },
  select: { objeto: true, orgaoNome: true, dataEncerramentoProposta: true, keyword: true, isRead: true, createdAt: true },
  orderBy: { createdAt: "desc" },
});
const match = notifs.filter(n => KWS.some(k => (n.objeto ?? "").toLowerCase().includes(k)));
const abertas = match.filter(n => !n.dataEncerramentoProposta || n.dataEncerramentoProposta > new Date());
console.log(`notifs totais: ${notifs.length} | de mídia/publi: ${match.length} | abertas: ${abertas.length}`);
for (const n of abertas.slice(0, 15))
  console.log(`  prazo=${n.dataEncerramentoProposta?.toISOString().slice(0,10) ?? "aberto"} | kw="${n.keyword}" | ${(n.objeto ?? "").slice(0,75)}`);
await prisma.$disconnect();
