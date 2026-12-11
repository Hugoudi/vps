// Rebuild PncpContratoCache to reclaim dead space (Neon 512MB cap).
// Exports were taken to scripts/pncp-contrato-cache-backup.json beforehand.
// Usage: node scripts/rebuild-contrato-cache.cjs
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");

const BACKUP = "scripts/pncp-contrato-cache-backup.json";

const COLUMNS = `
  "id" text NOT NULL,
  "createdAt" timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "numeroControlePNCP" text NOT NULL,
  "dataPublicacao" timestamp without time zone NOT NULL,
  "tipoContratoId" integer,
  "tipoContratoNome" text,
  "cnpjFornecedor" text,
  "nomeFornecedor" text,
  "cnpjOrgao" text,
  "nomeOrgao" text,
  "ufOrgao" text,
  "municipioOrgao" text,
  "objeto" text,
  "valorGlobal" double precision,
  "dataVigenciaInicio" timestamp without time zone,
  "dataVigenciaFim" timestamp without time zone,
  "numeroContratoEmpenho" text,
  "numeroControlePncpCompra" text,
  "processo" text,
  "urlContrato" text,
  "payload" jsonb,
  "emailFornecedor" text,
  "telefoneFornecedor" text,
  "nomeFantasiaFornecedor" text,
  "porteFornecedor" text,
  "cnaeFornecedor" text,
  "cnaeDescricaoFornecedor" text,
  "enrichedAt" timestamp without time zone,
  "segmento" text,
  "categoriaObjeto" text,
  "faixaValor" text,
  "pdfTipoDocumento" text,
  "pdfEmailExtraido" text,
  "pdfNumeroDocumento" text,
  "pdfVigenciaInicio" text,
  "pdfVigenciaFim" text,
  "pdfParsedAt" timestamp without time zone,
  "itensCompra" jsonb,
  "totalItensCompra" integer,
  "itensFetchedAt" timestamp without time zone,
  "emailProspeccaoEnviadoEm" timestamp without time zone,
  "modalidade" text
`;

const INDEXES = [
  'CREATE UNIQUE INDEX "PncpContratoCache_numeroControlePNCP_key" ON "PncpContratoCache" ("numeroControlePNCP")',
  'CREATE INDEX "PncpContratoCache_dataPublicacao_idx" ON "PncpContratoCache" ("dataPublicacao")',
  'CREATE INDEX "PncpContratoCache_cnpjFornecedor_idx" ON "PncpContratoCache" ("cnpjFornecedor")',
  'CREATE INDEX "PncpContratoCache_ufOrgao_idx" ON "PncpContratoCache" ("ufOrgao")',
  'CREATE INDEX "PncpContratoCache_tipoContratoId_idx" ON "PncpContratoCache" ("tipoContratoId")',
  'CREATE INDEX "PncpContratoCache_dataPublicacao_ufOrgao_idx" ON "PncpContratoCache" ("dataPublicacao", "ufOrgao")',
  'CREATE INDEX "PncpContratoCache_dataPublicacao_tipoContratoId_idx" ON "PncpContratoCache" ("dataPublicacao", "tipoContratoId")',
  'CREATE INDEX "PncpContratoCache_segmento_idx" ON "PncpContratoCache" (segmento)',
  'CREATE INDEX "PncpContratoCache_faixaValor_idx" ON "PncpContratoCache" ("faixaValor")',
  'CREATE INDEX "PncpContratoCache_dataPublicacao_segmento_idx" ON "PncpContratoCache" ("dataPublicacao", segmento)',
  'CREATE INDEX "PncpContratoCache_ufOrgao_segmento_idx" ON "PncpContratoCache" ("ufOrgao", segmento)',
  'CREATE INDEX "PncpContratoCache_modalidade_idx" ON "PncpContratoCache" (modalidade)',
];

(async () => {
  const p = new PrismaClient();
  const rows = JSON.parse(fs.readFileSync(BACKUP, "utf8"));
  console.log(`backup: ${rows.length} linhas`);

  console.log("DROP TABLE...");
  await p.$executeRawUnsafe('DROP TABLE "PncpContratoCache"');

  console.log("CREATE TABLE...");
  await p.$executeRawUnsafe(
    `CREATE TABLE "PncpContratoCache" (${COLUMNS}, CONSTRAINT "PncpContratoCache_pkey" PRIMARY KEY ("id"))`
  );

  console.log("reimportando via jsonb_populate_recordset...");
  const inserted = await p.$executeRawUnsafe(
    `INSERT INTO "PncpContratoCache"
     SELECT * FROM jsonb_populate_recordset(NULL::"PncpContratoCache", $1::jsonb)`,
    JSON.stringify(rows)
  );
  console.log("inseridas:", inserted);

  console.log("recriando índices...");
  for (const sql of INDEXES) await p.$executeRawUnsafe(sql);

  const [c] = await p.$queryRawUnsafe(
    'SELECT COUNT(*)::int n, pg_size_pretty(pg_total_relation_size(\'"PncpContratoCache"\')) sz FROM "PncpContratoCache"'
  );
  const [db] = await p.$queryRawUnsafe(
    "SELECT pg_size_pretty(pg_database_size(current_database())) sz"
  );
  console.log(`verificação: ${c.n} linhas | tabela: ${c.sz} | DB total: ${db.sz}`);

  const [w] = await p.$queryRawUnsafe(
    "SELECT MIN(\"dataPublicacao\")::timestamp mn, MAX(\"dataPublicacao\")::timestamp mx, COUNT(DISTINCT \"cnpjFornecedor\")::int cnpjs FROM \"PncpContratoCache\""
  );
  console.log(`faixa: ${String(w.mn).slice(0, 25)} -> ${String(w.mx).slice(0, 25)} | cnpjs: ${w.cnpjs}`);

  await p.$disconnect();
})().catch((e) => {
  console.error("FALHOU:", e.message);
  process.exit(1);
});
