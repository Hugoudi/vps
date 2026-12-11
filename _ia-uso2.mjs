import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
for(const m of ["importJob","bid","proposal","pncpNotification"]){
  try{ console.log(m, await prisma[m].count()); }catch(e){ console.log(m,"ERR",e.message.slice(0,60)); }
}
const jobs = await prisma.importJob.findMany({ orderBy:{ createdAt:"desc" }, take:10, select:{ createdAt:true, status:true, organizationId:true } });
console.log("\núltimos importJobs:");
for(const j of jobs) console.log(` ${j.createdAt.toISOString().slice(5,16)} ${j.status} org:${j.organizationId?.slice(0,8)}`);
await prisma.$disconnect();
