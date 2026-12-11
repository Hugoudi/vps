import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// prospectos
const prosp = await prisma.licitanteProspecto.findMany({ where:{ OR:[{nome:{contains:"ESTUMANO",mode:"insensitive"}},{nomeFantasia:{contains:"ESTUMANO",mode:"insensitive"}}] }, select:{ nome:true,cnpj:true,email:true,telefone:true,status:true,organizationId:true,contatadoEm:true } });
console.log("LicitanteProspecto:",JSON.stringify(prosp,null,1));
// cache PNCP fornecedores
const cache = await prisma.pncpContratoCache.findMany({ where:{ OR:[{ nomeFornecedor:{contains:"ESTUMANO",mode:"insensitive"} },{ cnpjFornecedor:{ in:[] } }] }, select:{ nomeFornecedor:true, cnpjFornecedor:true, emailFornecedor:true, numeroControlePNCP:true }, take:10 });
console.log("PncpCache:",cache.length, JSON.stringify(cache.slice(0,5),null,1));
// users sem org? user table search
const users = await prisma.user.findMany({ where:{ OR:[{name:{contains:"ESTUMANO",mode:"insensitive"}},{email:{contains:"estumano",mode:"insensitive"}}] }, select:{ name:true,email:true,organizationId:true,createdAt:true } });
console.log("Users:",JSON.stringify(users,null,1));
await prisma.$disconnect();
