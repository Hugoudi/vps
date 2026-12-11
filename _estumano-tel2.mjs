import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const rows = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: "41452284000134", telefoneFornecedor: { not: null } },
  select: { telefoneFornecedor:true, numeroControlePNCP:true },
  distinct: ["telefoneFornecedor"],
});
console.log("telefones no cache:", rows);
const algum = await prisma.pncpContratoCache.findFirst({ where:{ cnpjFornecedor:"41452284000134" }, select:{ telefoneFornecedor:true, emailFornecedor:true } });
console.log("amostra:", algum);
await prisma.$disconnect();
