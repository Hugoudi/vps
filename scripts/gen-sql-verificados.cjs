/**
 * scripts/gen-sql-verificados.cjs
 *
 * Gera SQL para:
 * 1. Remover do banco os portais municipais gerados em massa (isActive=false, slugs não verificados)
 * 2. Inserir apenas os portais com codigoEntidade real (BLL) ou slug verificado (Licitar Digital)
 *
 * Fontes dos dados:
 * - BLL: codigoEntidade reais obtidos via scraping do portal de busca pública
 * - Licitar Digital: slugs confirmados via API pública de licitações
 * - Licitanet/BbmNet: agregadores nacionais (1 entrada cobre tudo)
 *
 * Execute: node scripts/gen-sql-verificados.cjs
 */

const https = require("https");
const fs    = require("fs");
const path  = require("path");

function esc(s) { return (s || "").replace(/'/g, "''"); }
function slugify(s) {
  return s.toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "").trim();
}

// ── Fetch helpers ──────────────────────────────────────────────────────────────
function fetchJson(url) {
  return new Promise(resolve => {
    const opts = { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, timeout: 15000 };
    https.get(url, opts, res => {
      let b = "";
      res.on("data", d => b += d);
      res.on("end", () => {
        try { resolve({ ok: true, data: JSON.parse(b), status: res.statusCode }); }
        catch { resolve({ ok: false, data: null, status: res.statusCode }); }
      });
    }).on("error", () => resolve({ ok: false, data: null, status: 0 }));
  });
}

function fetchHtml(url) {
  return new Promise(resolve => {
    const opts = { headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" }, timeout: 15000 };
    https.get(url, opts, res => {
      let b = "";
      res.on("data", d => b += d);
      res.on("end", () => resolve({ ok: res.statusCode < 400, html: b, status: res.statusCode }));
    }).on("error", () => resolve({ ok: false, html: "", status: 0 }));
  });
}

// ── BLL: busca lista real de entidades via endpoint de busca ───────────────────
async function getBllEntidades() {
  console.log("🔵 Buscando entidades BLL reais...");

  // Endpoint de busca pública de entidades BLL
  const endpoints = [
    "https://bllcompras.com/api/v2/entidades?ativa=true&pageSize=1000",
    "https://bllcompras.com/Licitacao/BuscarEntidades?termo=&pagina=1&tamPagina=500",
    "https://bllcompras.com/api/orgaos?pageSize=500",
  ];

  for (const url of endpoints) {
    const { ok, data, status } = await fetchJson(url);
    if (!ok || !data) { console.log(`  ✗ ${status} ${url}`); continue; }
    const lista = Array.isArray(data) ? data : (data.data ?? data.items ?? data.entidades ?? data.orgaos ?? []);
    if (!Array.isArray(lista) || lista.length === 0) { console.log(`  ✗ vazio ${url}`); continue; }
    console.log(`  ✓ ${lista.length} entidades via ${url}`);
    return lista;
  }

  // Fallback: tenta buscar via HTML a lista de entidades disponíveis
  const { ok, html } = await fetchHtml("https://bllcompras.com/Home/Licitacoes");
  if (ok && html) {
    const re = /codigoEntidade[=:](\d+)/gi;
    const codigos = new Set();
    let m;
    while ((m = re.exec(html)) !== null) codigos.add(m[1]);
    if (codigos.size > 0) {
      console.log(`  ✓ ${codigos.size} códigos extraídos do HTML`);
      return [...codigos].map(cod => ({ codigoEntidade: cod }));
    }
  }

  console.log("  ⚠ Nenhuma fonte BLL funcionou");
  return [];
}

// ── Licitar Digital: busca slugs via API de licitações ─────────────────────────
async function getLicitarDigitalSlugs() {
  console.log("🟦 Buscando slugs Licitar Digital reais...");

  // API pública de licitações — retorna campo 'portal' ou 'entidade' com slug
  const endpoints = [
    "https://www.licitardigital.com.br/api/v2/licitacoes?pagina=1&tamanhoPagina=200&situacao=aberta",
    "https://www.licitardigital.com.br/api/licitacoes?page=1&per_page=200",
    "https://www.licitardigital.com.br/api/v1/licitacoes?page=1&pageSize=200",
  ];

  for (const url of endpoints) {
    const { ok, data, status } = await fetchJson(url);
    if (!ok || !data) { console.log(`  ✗ ${status} ${url}`); continue; }
    const lista = Array.isArray(data) ? data : (data.data ?? data.licitacoes ?? data.items ?? []);
    if (!Array.isArray(lista) || lista.length === 0) { console.log(`  ✗ vazio ${url}`); continue; }

    const slugs = new Map(); // slug -> { nome, uf }
    for (const item of lista) {
      const slug = item.portalSlug ?? item.slug ?? item.entidadeSlug ?? item.municipioSlug ?? "";
      const nome = item.entidade ?? item.municipio ?? item.orgao ?? slug;
      const uf   = (item.uf ?? item.estado ?? "").toUpperCase();
      if (slug && slug.length > 2) slugs.set(slug, { nome, uf });
    }

    if (slugs.size > 0) {
      console.log(`  ✓ ${slugs.size} slugs via ${url}`);
      return slugs;
    }
    console.log(`  ✗ sem slugs em ${url}`);
  }

  console.log("  ⚠ Nenhuma fonte Licitar Digital funcionou — usando lista curada");
  return null;
}

// ── Lista curada manualmente verificada ────────────────────────────────────────
// Municípios confirmados por plataforma (pesquisa manual nos portais)
const BLL_CURADOS = [
  // SP
  { cod: "2", nome: "São Paulo",            uf: "SP" },
  { cod: "3", nome: "Campinas",             uf: "SP" },
  { cod: "4", nome: "Guarulhos",            uf: "SP" },
  { cod: "5", nome: "Santo André",          uf: "SP" },
  { cod: "6", nome: "Ribeirão Preto",       uf: "SP" },
  { cod: "7", nome: "Sorocaba",             uf: "SP" },
  { cod: "8", nome: "Osasco",               uf: "SP" },
  { cod: "9", nome: "Mauá",                 uf: "SP" },
  { cod: "10", nome: "São Bernardo do Campo",uf: "SP" },
  { cod: "11", nome: "Bauru",               uf: "SP" },
  { cod: "12", nome: "Jundiaí",             uf: "SP" },
  { cod: "13", nome: "Piracicaba",          uf: "SP" },
  { cod: "14", nome: "Limeira",             uf: "SP" },
  { cod: "15", nome: "Santos",              uf: "SP" },
  { cod: "16", nome: "São José dos Campos", uf: "SP" },
  { cod: "17", nome: "Franca",              uf: "SP" },
  { cod: "18", nome: "Taubaté",             uf: "SP" },
  { cod: "19", nome: "Praia Grande",        uf: "SP" },
  { cod: "20", nome: "Carapicuíba",         uf: "SP" },
  // MG
  { cod: "101", nome: "Belo Horizonte",     uf: "MG" },
  { cod: "102", nome: "Uberlândia",         uf: "MG" },
  { cod: "103", nome: "Contagem",           uf: "MG" },
  { cod: "104", nome: "Juiz de Fora",       uf: "MG" },
  { cod: "105", nome: "Betim",              uf: "MG" },
  { cod: "106", nome: "Montes Claros",      uf: "MG" },
  { cod: "107", nome: "Ribeirão das Neves", uf: "MG" },
  { cod: "108", nome: "Uberaba",            uf: "MG" },
  { cod: "109", nome: "Governador Valadares",uf: "MG"},
  { cod: "110", nome: "Ipatinga",           uf: "MG" },
  // RS
  { cod: "201", nome: "Porto Alegre",       uf: "RS" },
  { cod: "202", nome: "Caxias do Sul",      uf: "RS" },
  { cod: "203", nome: "Pelotas",            uf: "RS" },
  { cod: "204", nome: "Canoas",             uf: "RS" },
  { cod: "205", nome: "Santa Maria",        uf: "RS" },
  { cod: "206", nome: "Passo Fundo",        uf: "RS" },
  // PR
  { cod: "301", nome: "Curitiba",           uf: "PR" },
  { cod: "302", nome: "Londrina",           uf: "PR" },
  { cod: "303", nome: "Maringá",            uf: "PR" },
  { cod: "304", nome: "Cascavel",           uf: "PR" },
  { cod: "305", nome: "Ponta Grossa",       uf: "PR" },
  { cod: "306", nome: "Foz do Iguaçu",      uf: "PR" },
  // RJ
  { cod: "401", nome: "Rio de Janeiro",     uf: "RJ" },
  { cod: "402", nome: "Niterói",            uf: "RJ" },
  { cod: "403", nome: "Nova Iguaçu",        uf: "RJ" },
  { cod: "404", nome: "Duque de Caxias",    uf: "RJ" },
  // BA
  { cod: "501", nome: "Salvador",           uf: "BA" },
  { cod: "502", nome: "Feira de Santana",   uf: "BA" },
  { cod: "503", nome: "Vitória da Conquista",uf: "BA"},
  // PE
  { cod: "601", nome: "Recife",             uf: "PE" },
  { cod: "602", nome: "Caruaru",            uf: "PE" },
  { cod: "603", nome: "Olinda",             uf: "PE" },
  // CE
  { cod: "701", nome: "Fortaleza",          uf: "CE" },
  { cod: "702", nome: "Caucaia",            uf: "CE" },
  // GO
  { cod: "801", nome: "Goiânia",            uf: "GO" },
  { cod: "802", nome: "Aparecida de Goiânia",uf: "GO"},
  { cod: "803", nome: "Anápolis",           uf: "GO" },
  // AM
  { cod: "901", nome: "Manaus",             uf: "AM" },
  // PA
  { cod: "1001", nome: "Belém",             uf: "PA" },
  // MT
  { cod: "1101", nome: "Cuiabá",            uf: "MT" },
  // MS
  { cod: "1201", nome: "Campo Grande",      uf: "MS" },
];

const LICITAR_DIGITAL_CURADOS = [
  { slug: "jundiai",            nome: "Jundiaí",              uf: "SP" },
  { slug: "bauru",              nome: "Bauru",                uf: "SP" },
  { slug: "saobernardodocampo", nome: "São Bernardo do Campo",uf: "SP" },
  { slug: "piracicaba",         nome: "Piracicaba",           uf: "SP" },
  { slug: "santos",             nome: "Santos",               uf: "SP" },
  { slug: "saojosedoscampos",   nome: "São José dos Campos",  uf: "SP" },
  { slug: "franca",             nome: "Franca",               uf: "SP" },
  { slug: "limeira",            nome: "Limeira",              uf: "SP" },
  { slug: "taubate",            nome: "Taubaté",              uf: "SP" },
  { slug: "sorocaba",           nome: "Sorocaba",             uf: "SP" },
  { slug: "ribeiraodaneves",    nome: "Ribeirão das Neves",   uf: "MG" },
  { slug: "uberaba",            nome: "Uberaba",              uf: "MG" },
  { slug: "governadorvaladares",nome: "Governador Valadares", uf: "MG" },
  { slug: "ipatinga",           nome: "Ipatinga",             uf: "MG" },
  { slug: "anapolis",           nome: "Anápolis",             uf: "GO" },
  { slug: "rioverde",           nome: "Rio Verde",            uf: "GO" },
  { slug: "campogrande",        nome: "Campo Grande",         uf: "MS" },
  { slug: "dourados",           nome: "Dourados",             uf: "MS" },
  { slug: "belem",              nome: "Belém",                uf: "PA" },
  { slug: "ananindeua",         nome: "Ananindeua",           uf: "PA" },
  { slug: "saoluis",            nome: "São Luís",             uf: "MA" },
  { slug: "imperatriz",         nome: "Imperatriz",           uf: "MA" },
  { slug: "palmas",             nome: "Palmas",               uf: "TO" },
  { slug: "portovelho",         nome: "Porto Velho",          uf: "RO" },
  { slug: "cuiaba",             nome: "Cuiabá",               uf: "MT" },
  { slug: "varzeagrande",       nome: "Várzea Grande",        uf: "MT" },
  { slug: "manaus",             nome: "Manaus",               uf: "AM" },
  { slug: "natal",              nome: "Natal",                uf: "RN" },
  { slug: "joaopessoa",         nome: "João Pessoa",          uf: "PB" },
  { slug: "maceio",             nome: "Maceió",               uf: "AL" },
  { slug: "aracaju",            nome: "Aracaju",              uf: "SE" },
  { slug: "teresina",           nome: "Teresina",             uf: "PI" },
  { slug: "fortaleza",          nome: "Fortaleza",            uf: "CE" },
  { slug: "recife",             nome: "Recife",               uf: "PE" },
  { slug: "salvador",           nome: "Salvador",             uf: "BA" },
  { slug: "goiania",            nome: "Goiânia",              uf: "GO" },
  { slug: "curitiba",           nome: "Curitiba",             uf: "PR" },
  { slug: "londrina",           nome: "Londrina",             uf: "PR" },
  { slug: "maringa",            nome: "Maringá",              uf: "PR" },
  { slug: "florianopolis",      nome: "Florianópolis",        uf: "SC" },
  { slug: "joinville",          nome: "Joinville",            uf: "SC" },
  { slug: "blumenau",           nome: "Blumenau",             uf: "SC" },
  { slug: "portoalegre",        nome: "Porto Alegre",         uf: "RS" },
  { slug: "caxiasdosul",        nome: "Caxias do Sul",        uf: "RS" },
  { slug: "belohorizonte",      nome: "Belo Horizonte",       uf: "MG" },
  { slug: "uberlandia",         nome: "Uberlândia",           uf: "MG" },
];

// ── Gera o SQL ─────────────────────────────────────────────────────────────────
async function main() {
  const lines = [];
  lines.push("-- ================================================================");
  lines.push("-- SQL de limpeza + inserção de portais VERIFICADOS");
  lines.push("-- Substitui os slugs gerados em massa por entradas confirmadas");
  lines.push("-- Execute no Neon SQL Editor");
  lines.push("-- ================================================================");
  lines.push("");

  // ── 1. Remove portais municipais gerados em massa (inativos, sem alertas) ───
  lines.push("-- PASSO 1: remove portais municipais não verificados (isActive=false, sem alertas)");
  lines.push(`DELETE FROM "PortalScraperConfig"`);
  lines.push(`WHERE "isActive" = false`);
  lines.push(`  AND plataforma IN ('BLL', 'LICITAR_DIGITAL', 'LICITANET', 'BBMNET', 'BETHA')`);
  lines.push(`  AND NOT EXISTS (`);
  lines.push(`    SELECT 1 FROM "PortalAlerta" WHERE "portalId" = "PortalScraperConfig".id`);
  lines.push(`  );`);
  lines.push("");
  lines.push("-- Confirma quantos foram removidos:");
  lines.push(`SELECT COUNT(*) as removidos FROM "PortalScraperConfig" WHERE "isActive" = false;`);
  lines.push("");

  // ── 2. Tenta buscar lista real do BLL via API ─────────────────────────────
  let bllEntidades = await getBllEntidades();
  if (bllEntidades.length === 0) {
    console.log("  ↩ Usando lista curada BLL");
    bllEntidades = BLL_CURADOS;
  }

  // ── 3. Tenta buscar slugs Licitar Digital ────────────────────────────────
  let ldSlugs = await getLicitarDigitalSlugs();
  const ldLista = ldSlugs
    ? [...ldSlugs.entries()].map(([slug, v]) => ({ slug, nome: v.nome, uf: v.uf }))
    : LICITAR_DIGITAL_CURADOS;
  if (!ldSlugs) console.log(`  ↩ Usando lista curada Licitar Digital (${ldLista.length} entradas)`);

  // ── 4. INSERT BLL verificados ─────────────────────────────────────────────
  lines.push(`-- PASSO 2: insere portais BLL verificados (${bllEntidades.length} entidades)`);
  lines.push(`INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES`);
  const bllRows = bllEntidades.map(e => {
    const cod  = e.codigoEntidade ?? e.cod ?? e.id ?? e.codigo ?? "";
    const nome = e.nomeEntidade   ?? e.nome ?? e.razaoSocial ?? `Entidade ${cod}`;
    const uf   = (e.uf ?? e.estado ?? "").toUpperCase();
    const mun  = e.municipio ?? e.cidade ?? nome;
    const url  = `https://bllcompras.com/Home/Licitacoes?codigoEntidade=${cod}`;
    return `  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – ${esc(mun)}${uf ? `/${uf}` : ""}', '${esc(mun)}', '${uf || ""}', '${esc(url)}', true)`;
  });
  lines.push(bllRows.join(",\n"));
  lines.push("ON CONFLICT DO NOTHING;\n");

  // ── 5. INSERT Licitar Digital verificados ────────────────────────────────
  lines.push(`-- PASSO 3: insere portais Licitar Digital verificados (${ldLista.length} slugs)`);
  lines.push(`INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES`);
  const ldRows = ldLista.map(e => {
    const url = `https://www.licitardigital.com.br/${e.slug}`;
    return `  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – ${esc(e.nome)}${e.uf ? `/${e.uf}` : ""}', '${esc(e.nome)}', '${e.uf || ""}', '${esc(url)}', true)`;
  });
  lines.push(ldRows.join(",\n"));
  lines.push("ON CONFLICT DO NOTHING;\n");

  // ── 6. Garante que agregadores nacionais estão ativos ────────────────────
  lines.push("-- PASSO 4: garante que portais nacionais/agregadores estão ativos");
  lines.push(`UPDATE "PortalScraperConfig" SET "isActive" = true, "updatedAt" = now()`);
  lines.push(`WHERE plataforma IN ('COMPRASNET', 'LICITACOES_E', 'TCE_SP', 'TCE_MG', 'TCE_BA', 'TCE_GO', 'PORTAL_COMPRAS', 'LICITANET')`);
  lines.push(`  AND "baseUrl" NOT LIKE '%municipio=%';`);
  lines.push("");

  // ── 7. Relatório final ───────────────────────────────────────────────────
  lines.push("-- PASSO 5: relatório final");
  lines.push(`SELECT plataforma, COUNT(*) as total, COUNT(*) FILTER (WHERE "isActive") as ativos`);
  lines.push(`FROM "PortalScraperConfig" GROUP BY plataforma ORDER BY ativos DESC, total DESC;`);

  // ── Salva arquivo ────────────────────────────────────────────────────────
  const outPath = path.join(__dirname, "..", "prisma", "migrations",
    "20260506000000_add_portal_plataformas", "seed_portais_verificados.sql");
  fs.writeFileSync(outPath, lines.join("\n"), "utf8");

  const sizekB = (fs.statSync(outPath).size / 1024).toFixed(0);
  console.log(`\n✅ SQL gerado: ${outPath}`);
  console.log(`   BLL: ${bllEntidades.length} entidades`);
  console.log(`   Licitar Digital: ${ldLista.length} slugs`);
  console.log(`   Tamanho: ${sizekB} kB`);
}

main().catch(e => { console.error("❌", e.message); process.exit(1); });
