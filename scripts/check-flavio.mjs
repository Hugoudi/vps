const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({
  where: { name: { contains: "FLAVIO", mode: "insensitive" } },
  include: {
    pncpKeyword: true,
    pncpNotification: { take: 8, orderBy: { createdAt: "desc" }, select: { pncpId: true, objeto: true, orgaoNome: true, dataEncerramentoProposta: true, isRead: true } },
    company: true,
  },
});
console.log("ORG:", org?.name, "| uf:", org?.company?.uf ?? "?");
console.log("\nKEYWORDS:");
for (const k of org?.pncpKeyword ?? []) console.log(`  [${k.active ? "on" : "off"}] "${k.keyword}" ${k.uf ?? ""} ${k.ufs ?? ""}`);
console.log("\nÚLTIMAS NOTIFICAÇÕES DO RADAR:");
for (const n of org?.pncpNotification ?? [])
  console.log(`  ${n.isRead ? "lida " : "nova  "} prazo=${n.dataEncerramentoProposta?.toISOString().slice(0,10) ?? "-"} | ${n.orgaoNome?.slice(0,40)} | ${(n.objeto ?? "").slice(0,60)}`);
const total = await prisma.pncpNotification.count({ where: { organizationId: org.id } });
const abertas = await prisma.pncpNotification.count({ where: { organizationId: org.id, dataEncerramentoProposta: { gte: new Date() } } });
console.log(`\ntotal notif: ${total} | com prazo aberto: ${abertas}`);
await prisma.$disconnect();
