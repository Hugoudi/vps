// Teste: gera PDF do parecer + XLSX de itens de uma Licitacoes real e envia
// pro WhatsApp via Evolution (mesmo caminho do *pdf*/*planilha* do console).
// Uso: node _test-wa-send.mjs <notificationId> <numeroSemDDI>
import {
  prisma, licitacaoDaNotificacao, parecerHtml, pdfBuffer, xlsxBuffer,
  dlPut, sendDoc, server,
} from "./scripts/wa-evo-service.mjs";
import { writeFileSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const notifId = process.argv[2];
const numero = process.argv[3] || "553491981085";
if (!notifId) { console.error("uso: node _test-wa-send.mjs <notificationId> [numero]"); process.exit(1); }

const n = await prisma.pncpNotification.findUnique({ where: { id: notifId } });
if (!n) { console.error("notificação não encontrada"); process.exit(1); }
console.log("notif:", n.id, "| importJobId:", n.importJobId);

const lic = await licitacaoDaNotificacao(n);
if (!lic) { console.error("sem Licitacoes — rode wa-analyze antes"); process.exit(1); }
console.log("lic:", lic.id, "| orgao:", lic.orgao, "| resumo:", (lic.resumoExecutivo || "").slice(0, 80));

const dir = mkdtempSync(path.join(tmpdir(), "wa-test-"));
const nome = (lic.numeroEdital || lic.orgao || "edital").replace(/[^\w\s.-]/g, "").slice(0, 40);

// sobe o /dl/ numa porta de teste se a principal estiver ocupada
await new Promise((res) => {
  server.once("error", () => res());
  server.listen(8787, () => { console.log("dl server :8787"); res(); });
});

// PDF
const pdfFile = path.join(dir, "parecer.pdf");
writeFileSync(pdfFile, await pdfBuffer(parecerHtml(lic)));
console.log("pdf bytes:", statSync(pdfFile).size);
const urlPdf = dlPut(pdfFile, "parecer-edital.pdf", "application/pdf");
await sendDoc(numero, urlPdf, `parecer-${nome}.pdf`, `📄 Parecer do edital — ${(lic.orgao || "").slice(0, 50)}`);
console.log("PDF enviado →", urlPdf);

// XLSX
const xlsxFile = path.join(dir, "itens.xlsx");
writeFileSync(xlsxFile, await xlsxBuffer(lic));
console.log("xlsx bytes:", statSync(xlsxFile).size);
const urlXlsx = dlPut(xlsxFile, "itens.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
await sendDoc(numero, urlXlsx, `itens-${nome}.xlsx`, `📊 Planilha de itens — ${(lic.orgao || "").slice(0, 50)}`);
console.log("XLSX enviado →", urlXlsx);

await prisma.$disconnect();
process.exit(0);
