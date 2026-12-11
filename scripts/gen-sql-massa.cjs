/**
 * scripts/gen-sql-massa.cjs
 * Gera SQL com todos os municípios do Brasil para cada plataforma.
 * Execute: node scripts/gen-sql-massa.cjs
 */
const https = require("https");
const fs = require("fs");
const path = require("path");

function slugify(s) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function esc(s) {
  return (s || "").replace(/'/g, "''");
}

function row(plataforma, nome, municipio, uf, baseUrl, isActive = false) {
  return `  (gen_random_uuid(), now(), now(), '${plataforma}', '${esc(nome)}', '${esc(municipio)}', '${uf}', '${esc(baseUrl)}', ${isActive})`;
}

https.get("https://servicodados.ibge.gov.br/api/v1/localidades/municipios", res => {
  let body = "";
  res.on("data", d => (body += d));
  res.on("end", () => {
    const data = JSON.parse(body);

    const municipios = data
      .map(m => ({
        nome: m.nome,
        uf:
          (m.microrregiao && m.microrregiao.mesorregiao && m.microrregiao.mesorregiao.UF
            ? m.microrregiao.mesorregiao.UF.sigla
            : "") || "",
        slug: slugify(m.nome),
      }))
      .filter(m => m.uf);

    console.log(`✓ ${municipios.length} municípios carregados do IBGE`);

    const outLines = [];

    outLines.push("-- ================================================================");
    outLines.push("-- SQL gerado automaticamente — portais municipais em massa");
    outLines.push(`-- Total municípios IBGE: ${municipios.length}`);
    outLines.push("-- Execute no console SQL do Neon");
    outLines.push("-- ================================================================");
    outLines.push("");

    // ── BLL ──────────────────────────────────────────────────────────────────
    outLines.push("-- BLL Compras — 1 linha por município (filtro geográfico)");
    outLines.push('INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES');
    const bllRows = municipios.map(m =>
      row("BLL", `BLL – ${m.nome}/${m.uf}`, m.nome, m.uf, `https://bllcompras.com/Home/Licitacoes?municipio=${m.slug}`, false)
    );
    outLines.push(bllRows.join(",\n"));
    outLines.push("ON CONFLICT DO NOTHING;\n");

    // ── Licitar Digital ───────────────────────────────────────────────────────
    outLines.push("-- Licitar Digital — slug por município");
    outLines.push('INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES');
    const ldRows = municipios.map(m =>
      row("LICITAR_DIGITAL", `Licitar Digital – ${m.nome}/${m.uf}`, m.nome, m.uf, `https://www.licitardigital.com.br/${m.slug}`, false)
    );
    outLines.push(ldRows.join(",\n"));
    outLines.push("ON CONFLICT DO NOTHING;\n");

    // ── Licitanet ─────────────────────────────────────────────────────────────
    outLines.push("-- Licitanet — 1 linha por município (filtro geográfico)");
    outLines.push('INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES');
    const lnRows = municipios.map(m =>
      row("LICITANET", `Licitanet – ${m.nome}/${m.uf}`, m.nome, m.uf, "https://www.licitanet.com.br", false)
    );
    outLines.push(lnRows.join(",\n"));
    outLines.push("ON CONFLICT DO NOTHING;\n");

    // ── Betha — estados com maior presença ────────────────────────────────────
    const bethaMuns = municipios.filter(m => ["SC", "RS", "PR", "MG", "SP", "GO", "ES"].includes(m.uf));
    outLines.push(`-- Betha e-Compras — estados SC, RS, PR, MG, SP, GO, ES (${bethaMuns.length} municípios)`);
    outLines.push('INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES');
    const beRows = bethaMuns.map(m =>
      row("BETHA", `Betha – ${m.nome}/${m.uf}`, m.nome, m.uf, `https://${m.slug}.e-gov.betha.com.br`, false)
    );
    outLines.push(beRows.join(",\n"));
    outLines.push("ON CONFLICT DO NOTHING;\n");

    // ── BbmNet ────────────────────────────────────────────────────────────────
    outLines.push("-- BbmNet — 1 linha por município (filtro geográfico)");
    outLines.push('INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES');
    const bbRows = municipios.map(m =>
      row("BBMNET", `BbmNet – ${m.nome}/${m.uf}`, m.nome, m.uf, "https://www.novobbmnet.com.br", false)
    );
    outLines.push(bbRows.join(",\n"));
    outLines.push("ON CONFLICT DO NOTHING;\n");

    // ── Relatório ─────────────────────────────────────────────────────────────
    outLines.push("-- Contagem final");
    outLines.push('SELECT plataforma, COUNT(*) as total, COUNT(*) FILTER (WHERE "isActive") as ativos FROM "PortalScraperConfig" GROUP BY plataforma ORDER BY total DESC;');

    const outPath = path.join(__dirname, "..", "prisma", "migrations", "20260506000000_add_portal_plataformas", "seed_municipios_massa.sql");
    fs.writeFileSync(outPath, outLines.join("\n"), "utf8");

    const totalPortais = municipios.length * 4 + bethaMuns.length;
    const sizeMB = (fs.statSync(outPath).size / 1024 / 1024).toFixed(1);
    console.log(`\n✅ SQL gerado: ${outPath}`);
    console.log(`   Portais a inserir: ~${totalPortais.toLocaleString("pt-BR")}`);
    console.log(`   Tamanho do arquivo: ${sizeMB} MB`);
    console.log(`\n   BLL:             ${municipios.length}`);
    console.log(`   Licitar Digital: ${municipios.length}`);
    console.log(`   Licitanet:       ${municipios.length}`);
    console.log(`   Betha:           ${bethaMuns.length}`);
    console.log(`   BbmNet:          ${municipios.length}`);
  });
}).on("error", e => console.error("❌ Erro IBGE:", e));
