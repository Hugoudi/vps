import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const cnpj="41452284000134";
// prospecto por cnpj
const p = await prisma.licitanteProspecto.findFirst({ where:{ cnpj }, select:{ nome:true, telefone:true, email:true, status:true, contatadoEm:true, enrichedAt:true } });
console.log("LicitanteProspecto:", p);
// cache: alguma coluna de telefone?
const cols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name='PncpContratoCache' AND (column_name ILIKE '%tel%' OR column_name ILIKE '%fone%' OR column_name ILIKE '%whats%' OR column_name ILIKE '%contat%')`;
console.log("colunas tel no cache:", cols);
// prospect email table
const pe = await prisma.prospectEmail.findUnique({ where:{ cnpj }, select:{ email:true, source:true } });
console.log("ProspectEmail:", pe);
// enrich: outras tabelas com telefone? Empresa/Company?
const comp = await prisma.company.findFirst({ where:{ cnpj }, select:{ nome:true, telefone:true, email:true } }).catch(()=>null);
console.log("Company:", comp);
await prisma.$disconnect();
