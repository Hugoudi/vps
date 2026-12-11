const { prisma } = await import("../lib/db.ts");
const agora = new Date();
const BUSCAS = {
  CIDADE:  ["publicidade","jornal","mídia","midia","veiculação","veiculacao","imprensa","divulgação","divulgacao","propaganda","impressão","impressao","gráfica","grafica","livro","editora"],
  arrf:    ["medicamento","farmac","hospitalar","cosmético","cosmetico","perfum","fralda","insumo","higiene pessoal","vitamina"],
};
for (const [nome, termos] of Object.entries(BUSCAS)) {
  const org = await prisma.organization.findFirst({ where: { name: { contains: nome, mode: "insensitive" } } });
  const notifs = await prisma.pncpNotification.findMany({
    where: { organizationId: org.id, OR: [{ dataEncerramentoProposta: { gte: agora } }, { dataEncerramentoProposta: null }] },
    take: 3000,
  });
  const hits = notifs.filter(n => termos.some(t => (n.objeto ?? "").toLowerCase().includes(t)));
  console.log(`\n══ ${org.name}: ${hits.length} notifs do nicho (de ${notifs.length} abertas)`);
  for (const n of hits.slice(0, 10))
    console.log(`  ${n.dataEncerramentoProposta?.toISOString().slice(0,10) ?? "—"} | ${(n.objeto ?? "").slice(0,75)}`);
}
await prisma.$disconnect();
