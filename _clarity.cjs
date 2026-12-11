require('dotenv').config({path:'.env.vercel-prod'});
const {Client}=require('pg');
(async()=>{
 const c=new Client({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
 await c.connect();
 const r=await c.query(`
  SELECT event, "createdAt"::text, coalesce(data->>'visitorKind','?') vk,
         coalesce(data->>'path', data->>'to', data->>'subject', '') det
  FROM "FunnelEvent"
  WHERE email ILIKE '%claritymed%' OR "organizationId"='cmvh20q8e0000l808cuoaym2i'
  ORDER BY "createdAt"`);
 console.log('=== FunnelEvent ===');
 console.table(r.rows);
 const a=await c.query(`
  SELECT action, "createdAt"::text, coalesce(details->>'email','') em
  FROM "AuditLog" WHERE details::text ILIKE '%claritymed%' ORDER BY "createdAt"`);
 console.log('=== AuditLog ===');
 console.table(a.rows);
 const s=await c.query(`
  SELECT s."createdAt"::text, s."expiresAt"::text, u.email
  FROM "Session" s JOIN "User" u ON u.id=s."userId"
  WHERE u.email ILIKE '%claritymed%'`);
 console.log('=== Sessions ===');
 console.table(s.rows);
 await c.end();
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
