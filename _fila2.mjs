import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const total = await prisma.pncpContratoCache.count();
const comEmail = await prisma.pncpContratoCache.count({ where:{ emailFornecedor:{ not:null } } });
const enviados = await prisma.pncpContratoCache.count({ where:{ emailProspeccaoEnviadoEm:{ not:null } } });
const pendentes = await prisma.pncpContratoCache.count({ where:{ emailFornecedor:{ not:null }, emailProspeccaoEnviadoEm:null } });
console.log({ total, comEmail, enviados, pendentes });
// ultimos envios
const ultimos = await prisma.pncpContratoCache.findMany({ where:{ emailProspeccaoEnviadoEm:{ not:null } }, orderBy:{ emailProspeccaoEnviadoEm:"desc" }, take:5, select:{ emailProspeccaoEnviadoEm:true, emailFornecedor:true, cnpjFornecedor:true } });
console.log(ultimos);
await prisma.$disconnect();
