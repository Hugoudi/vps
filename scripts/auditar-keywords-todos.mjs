const { prisma } = await import("../lib/db.ts");
const LIXO = new Set(["serviços","servicos","serviço","despesas","empenho","empenha","periodo","período","campanha","valor","atender","que","agosto","aquisição","aquisicao","contratação","contratacao","objeto","registro","preços","precos","empresa","fornecimento","bens","material","materiais","produto","produtos","conforme","demanda","futura","execução","execucao","prestação","prestacao","pedido","cobrir","mod","empenho para cobrir","foco","tecnica","técnica","gestao","gestão","varejo","comércio varejista","diversos","itens","lote","contrato","processo","edital","licitação","licitacao","compra","compras","cobertura","total","parcial","mensal","anual","obra","obras"]);
const orgs = await prisma.organization.findMany({
  where: { pncpKeyword: { some: { isActive: true } } },
  include: {
    pncpKeyword: { where: { isActive: true }, select: { keyword: true } },
    _count: { select: { pncpNotification: true } },
  },
});
console.log(`${orgs.length} orgs com keywords ativas\n`);
let afetadas = 0, totalLixo = 0, totalKw = 0;
for (const o of orgs) {
  const kws = o.pncpKeyword.map(k => k.keyword);
  const lixo = kws.filter(k => LIXO.has(k.toLowerCase().trim()) || (k.trim().split(/\s+/).length === 1 && k.trim().length <= 4));
  totalKw += kws.length; totalLixo += lixo.length;
  if (lixo.length) afetadas++;
  console.log(`${o.name.slice(0,38).padEnd(39)} [${o.status.padEnd(9)}] kw:${String(kws.length).padStart(2)} lixo:${String(lixo.length).padStart(2)} notif:${o._count.pncpNotification}${lixo.length ? "  → " + JSON.stringify(lixo.slice(0,8)) : ""}`);
}
console.log(`\nRESUMO: ${afetadas}/${orgs.length} orgs afetadas · ${totalLixo}/${totalKw} keywords são genéricas`);
await prisma.$disconnect();
