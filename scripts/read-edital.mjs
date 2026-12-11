import path from 'path';
import { pathToFileURL } from 'url';
import fs from 'fs';

// Polyfills
if (!globalThis.DOMMatrix) {
  globalThis.DOMMatrix = class DOMMatrix {
    constructor(_) { this.a=1;this.b=0;this.c=0;this.d=1;this.e=0;this.f=0; }
    scale(sx=1,sy=sx){const m=new globalThis.DOMMatrix();m.a=sx;m.d=sy;return m;}
    translate(tx=0,ty=0){const m=new globalThis.DOMMatrix();m.e=tx;m.f=ty;return m;}
    multiply(o){return o;} inverse(){return this;} transformPoint(p){return p;}
  };
}
if (!globalThis.DOMPoint) {
  globalThis.DOMPoint = class DOMPoint {
    constructor(x=0,y=0,z=0,w=1){this.x=x;this.y=y;this.z=z;this.w=w;}
  };
}

const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  path.join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs')
).href;

const buf = fs.readFileSync('C:\\Controle\\2.2E7.305_-_EDITAL.pdf');
const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
const pdf = await pdfjsLib.getDocument({ data, stopAtErrors: false, verbosity: 0 }).promise;

console.log(`Total de páginas: ${pdf.numPages}`);

let full = '';
for (let i = 1; i <= pdf.numPages; i++) {
  const page = await pdf.getPage(i);
  const content = await page.getTextContent();
  const txt = content.items.map(x => x.str ?? '').join(' ').replace(/\s+/g, ' ').trim();
  full += txt + '\n';
}

console.log(`Total de caracteres extraídos: ${full.length}`);

// Salvar texto completo bruto
import fs2 from 'fs';
fs2.writeFileSync('C:\\Controle\\edital-raw.txt', full, 'utf8');
console.log('Texto bruto salvo. Total chars:', full.length);
{
const tabIdx2 = full.indexOf('Valor unitário Valor total');
const lote2Idx = full.indexOf('LOTE 2', tabIdx2);
const lote3Idx = full.indexOf('LOTE 3', lote2Idx);
const fimTabela2 = full.indexOf('Total Lote 3', lote3Idx);
console.log('=== LOTES 2 e 3 ===');
console.log(full.substring(lote2Idx, fimTabela2 > 0 ? fimTabela2 + 300 : lote3Idx + 8000));
}

// ── Cabeçalho ──
const regexObj = /Objeto[:\s]+([^\n]{30,300})/i;
const mObj = full.match(regexObj);
console.log('\n=== CABEÇALHO ===');
console.log('Órgão: Prefeitura Municipal de Candeias do Jamari - RO');
console.log('CNPJ: 63.761.902/0001-60');
console.log('Modalidade: Pregão Eletrônico nº 002/2026');
console.log('Processo: 0001008.02.01-2025');
console.log('Abertura: 10/03/2026 às 10:00h (Licitanet)');
console.log('Valor Total Estimado: R$ 3.571.971,59');
if (mObj) console.log('Objeto resumo:', mObj[1].substring(0,200));

// ── Extrair itens por padrão UND/UNID <qtd> R$ <unit> R$ <total> ──
console.log('\n=== ITENS COM VALORES ===');

// Encontrar seção da tabela com valores (3ª ocorrência de LOTE 1 = com valores)
const lotesOcc = [...full.matchAll(/LOTE\s+(\d+)\s+Material/gi)];
console.log(`Ocorrências de tabelas de lote: ${lotesOcc.length}`);

// Pegar a parte com valores (que contem "Valor unitário Valor total")
const tabelaIdx = full.indexOf('Valor unitário Valor total');
if (tabelaIdx > 0) {
  const tabelaFim = full.indexOf('Total do Lote', tabelaIdx + 10);
  const secao = full.substring(tabelaIdx, tabelaFim > 0 ? tabelaFim + 500 : tabelaIdx + 50000);
  
  // Extrair padrão: <numero> ... UND <qtd> R$ <unit> R$ <total>
  const re = /\b(\d{1,2})\b[^]*?UND\s+(\d+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)/g;
  let m;
  const itens = [];
  while ((m = re.exec(secao)) !== null) {
    if (itens.length < 30) { // limite de segurança
      itens.push({ item: m[1], qtd: m[2], vUnit: 'R$ ' + m[3], vTotal: 'R$ ' + m[4] });
    }
  }
  
  if (itens.length > 0) {
    console.log(`\nLOTE 1 - Material Permanente / Equipamentos de Informática:`);
    itens.forEach(it => {
      console.log(`  Item ${it.item.padStart(2)}: Qtd ${it.qtd.padStart(4)} | Unit ${it.vUnit.padStart(15)} | Total ${it.vTotal}`);
    });
  }
}

// Encontrar todos os totais de lote
console.log('\n=== TOTAIS POR LOTE ===');
const reTotalLote = /Total\s+Lote\s+(\d+)[:\s]+R\$\s*([\d.,]+)|TOTAL\s+(?:DO\s+)?LOTE\s+(\d+)[:\s]+R\$\s*([\d.,]+)/gi;
let mt;
while ((mt = reTotalLote.exec(full)) !== null) {
  console.log(`Lote ${mt[1] || mt[3]}: R$ ${mt[2] || mt[4]}`);
}

// Buscar por contexto de total próximo a cada LOTE
const totalContextRe = /LOTE\s+(\d+)[^]*?Total[:\s]+R\$\s*([\d.,]+)/gi;
const seen = new Set();
let tc;
while ((tc = totalContextRe.exec(full)) !== null) {
  const key = `${tc[1]}-${tc[2]}`;
  if (!seen.has(key)) { seen.add(key); console.log(`  Lote ${tc[1]} total: R$ ${tc[2]}`); }
  if (seen.size > 10) break;
}

// Mostrar raw da região de totais
const totalIdx = full.search(/TOTAL\s+GERAL|Total\s+Geral|VALOR\s+GLOBAL/i);
if (totalIdx > 0) {
  console.log('\n=== TOTAL GERAL ===');
  console.log(full.substring(totalIdx, totalIdx + 400));
}
