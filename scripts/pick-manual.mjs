const { prisma } = await import("../lib/db.ts");
const agora = new Date();
for (const nome of ["MIRIAM", "CIDADE", "arrf"]) {
  const org = await prisma.organization.findFirst({ where: { name: { contains: nome, mode: "insensitive" } } });
  const notifs = await prisma.pncpNotification.findMany({
    where: { organizationId: org.id, OR: [{ dataEncerramentoProposta: { gte: agora } }, { dataEncerramentoProposta: null }] },
    orderBy: { dataEncerramentoProposta: "asc" },
    take: 15,
    select: { objeto: true, orgaoNome: true, dataEncerramentoProposta: true, keyword: true },
  });
  console.log(`\n══ ${org.name} — ${notifs.length} abertas:`);
  for (const n of notifs)
    console.log(`  ${n.dataEncerramentoProposta?.toISOString().slice(0,10) ?? "—"} | kw=${(n.keyword ?? "-").slice(0,20).padEnd(21)} | ${(n.objeto ?? "").slice(0,72)}`);
}
await prisma.$disconnect();
