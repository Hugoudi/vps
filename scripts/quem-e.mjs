const { prisma } = await import("../lib/db.ts");
for (const email of ["jose.carlos.antero.73@gmail.com", "emersongomes84@gmail.com", "jpc.comercioeservicos@gmail.com"]) {
  const u = await prisma.user.findFirst({ where: { email }, include: { organization: { select: { name: true, status: true } } } });
  const lead = await prisma.licitanteProspecto.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { nomeFantasia: true, municipio: true, uf: true, cnaeDescricao: true, telefone: true, totalContratos: true, valorTotal: true },
  });
  console.log(`${email}\n  conta=${u ? u.organization?.name + " [" + u.organization.status + "]" : "SEM CONTA"}`);
  if (lead) console.log(`  lead: ${lead.nomeFantasia} | ${lead.municipio}-${lead.uf} | ${lead.cnaeDescricao?.slice(0,60)} | tel=${lead.telefone} | ${lead.totalContratos} contratos R$${lead.valorTotal}`);
}
await prisma.$disconnect();
