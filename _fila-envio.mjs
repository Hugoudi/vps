import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// fila de prospecção: o que já foi marcado como processado/enviado
const porStatus = await prisma.pncpContratoCache.groupBy({ by:["statusEnvio"], _count:{ statusEnvio:true } }).catch(()=>null);
console.log("statusEnvio:", porStatus);
// colunas reais
const cols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name='PncpContratoCache' AND (column_name ILIKE '%envio%' OR column_name ILIKE '%email%' OR column_name ILIKE '%status%' OR column_name ILIKE '%process%')`;
console.log("colunas:", cols);
await prisma.$disconnect();
