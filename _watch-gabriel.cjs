// Vigia Gabriel: mudanças em jornadas/mensagens a cada 60s
const fs=require('fs');
const env=Object.fromEntries(fs.readFileSync('.env.vercel-prod','utf8').split(/\r?\n/).filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i).trim(),l.slice(i+1).trim().replace(/^"|"$/g,'')]}));
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient({datasources:{db:{url:env.DATABASE_URL}}});
const seen=new Set();
async function snap(){
  const rows=await p.$queryRawUnsafe(`SELECT j.id jid,o.name,j.status,j."repliedAt",j.outcome,j."lastStepSent",
    (SELECT count(*) FROM "WhatsJourneyMessage" m WHERE m."journeyId"=j.id AND m."sentAt" IS NOT NULL) sent,
    (SELECT count(*) FROM "WhatsJourneyMessage" m WHERE m."journeyId"=j.id AND m."sentAt" IS NULL) pend,
    (SELECT max(m."createdAt") FROM "WhatsJourneyMessage" m WHERE m."journeyId"=j.id AND m.step=88) lastConsole
    FROM "WhatsJourney" j JOIN "Organization" o ON o.id=j."organizationId" ORDER BY j."updatedAt" DESC LIMIT 30`);
  for(const r of rows){
    const key=r.jid+'|'+r.status+'|'+(r.repliedAt?r.repliedAt.getTime():'')+'|'+r.lastStepSent+'|'+r.sent+'|'+r.pend+'|'+(r.lastConsole?r.lastConsole.getTime():'');
    if(!seen.has(key)){seen.add(key);
      console.log(new Date().toISOString().slice(11,19),'|',r.name,'|',r.status,'|step',r.lastStepSent,'|sent:'+r.sent,'pend:'+r.pend,'|reply:'+(r.repliedAt?r.repliedAt.toISOString().slice(11,19):'-'),'|outcome:'+(r.outcome||'-'));
    }
  }
}
(async()=>{await snap();setInterval(()=>snap().catch(e=>console.error('ERR',e.message)),60000)})();
