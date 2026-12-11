require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  // todos os eventos de engajamento humano desde 29/09
  const evs = await p.$queryRawUnsafe(`
    WITH sent AS (
      SELECT data->>'messageId' mid, data->>'signupToken' tok,
             data->>'nomeEmpresa' nome, data->>'cnpjFornecedor' cnpj,
             data->>'subject' subj
      FROM "FunnelEvent" WHERE event='email:sent'
    )
    SELECT e.event, e."createdAt" at,
           COALESCE(s1.cnpj, s2.cnpj) cnpj,
           COALESCE(s1.nome, s2.nome) nome,
           COALESCE(s1.subj, s2.subj) subj,
           e.data->'visitor'->>'city' city,
           e.data->'visitor'->>'ua' ua
    FROM "FunnelEvent" e
    LEFT JOIN sent s1 ON s1.mid = e.data->>'messageId'
    LEFT JOIN sent s2 ON s2.tok = e.data->>'signupToken'
    WHERE e."createdAt" >= '2026-09-29'
      AND COALESCE(e.data->>'visitorKind','human')='human'
      AND e.event IN ('email:clicked','convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started')
    ORDER BY e."createdAt"`);

  // agrupa por lead (cnpj ou token)
  const leads = {};
  for (const e of evs) {
    const key = e.cnpj || e.nome || 'desc';
    leads[key] = leads[key] || { cnpj: e.cnpj, nome: e.nome, subj: e.subj, city: e.city, ua: e.ua, stages: new Set(), events: [] };
    leads[key].stages.add(e.event);
    leads[key].events.push(`${e.at.toISOString().slice(5,16)} ${e.event}`);
    if (e.city && !leads[key].city) leads[key].city = e.city;
    if (e.ua && !leads[key].ua) leads[key].ua = e.ua;
  }

  // enriquece com o doc do cache (valor, tipo, objeto, orgao)
  for (const k of Object.keys(leads)) {
    const L = leads[k];
    if (!L.cnpj) continue;
    const docs = await p.$queryRawUnsafe(`
      SELECT "tipoContratoNome" tipo, "valorGlobal" v, objeto, "nomeOrgao" orgao,
             "ufOrgao" uf, "municipioOrgao" mun, "dataPublicacao"::text dt,
             "porteFornecedor" porte, "cnaeDescricaoFornecedor" cnae, segmento
      FROM "PncpContratoCache" WHERE "cnpjFornecedor"=$1
      ORDER BY "dataPublicacao" DESC LIMIT 3`, L.cnpj);
    L.docs = docs;
    const c = docs[0];
    if (c) { L.tipo = c.tipo; L.valor = c.v; L.objeto = (c.objeto||'').slice(0,90); L.orgao = c.orgao; L.uf = c.uf; L.data = c.dt; L.porte = c.porte; L.cnae = c.cnae; L.segmento = c.segmento; L.mun = c.mun; }
  }

  for (const [k, L] of Object.entries(leads)) {
    const mob = /Mobile|Android|iPhone/i.test(L.ua||'') ? 'MOBILE' : 'DESKTOP';
    const conv = L.stages.has('signup:complete') ? '✅ CONVERTEU' : L.stages.has('signup:abandoned') ? '❌ abandonou' : L.stages.has('signup:start') ? '⏳ no form' : '👀 só olhou';
    console.log(`\n=== ${L.nome || k} | ${L.cnpj || '?'} | ${conv}`);
    console.log(`    tipo=${L.tipo||'?'} valor=R$${L.valor||'?'} uf=${L.uf||'?'} data=${L.data||'?'} | ${mob} | ${L.city||'?'}`);
    console.log(`    objeto: ${L.objeto||'-'}`);
    console.log(`    orgao: ${L.orgao||'-'} | ${L.mun||'?'} | porte=${L.porte||'?'} | segmento=${L.segmento||'?'}`);
    if (L.cnae) console.log(`    cnae: ${L.cnae.slice(0,90)}`);
    console.log(`    jornada: ${[...L.stages].join(' → ')}`);
    console.log(`    eventos: ${L.events.join(' | ')}`);
  }
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
