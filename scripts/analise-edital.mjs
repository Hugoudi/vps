import fs from 'fs';
const txt = fs.readFileSync('C:\\Controle\\edital-raw.txt', 'utf8');

function secao(label, len = 5000) {
  const idx = txt.indexOf(label);
  if (idx < 0) return `[NÃO ENCONTRADO: ${label}]`;
  return txt.substring(idx, idx + len);
}

// Mapeamento de seções relevantes
const secoes = [
  ['7 –', 3000],
  ['6 –', 3000],
  ['8 –', 3000],
  ['9 –', 3000],
  ['10 –', 2000],
  ['11 –', 2000],
  ['12 –', 2000],
  ['13 –', 2000],
  ['14 –', 2000],
  ['15 –', 2000],
];

// Identificar numeração das seções
const secoesRe = [...txt.matchAll(/(\d{1,2})\s+[–-]\s+([A-ZÁÉÍÓÚÀÃÕ][A-ZÁÉÍÓÚÀÃÕ\s]{5,50})/g)];
console.log('=== ÍNDICE DE SEÇÕES ===');
secoesRe.slice(0, 30).forEach(m => console.log(`  pos=${m.index} | ${m[0].trim()}`));

// Seção de habilitação
const habIdx = txt.search(/\d+\s+[–-]\s+DA HABILITAÇÃO/);
console.log('\n\n=== SEÇÃO HABILITAÇÃO (pos=' + habIdx + ') ===');
if (habIdx > 0) console.log(txt.substring(habIdx, habIdx + 6000));

// Modelo de proposta
const propIdx = txt.search(/Modelo de Proposta|MODELO DE PROPOSTA|ANEXO II/i);
console.log('\n\n=== ANEXO II / MODELO PROPOSTA (pos=' + propIdx + ') ===');
if (propIdx > 0) console.log(txt.substring(propIdx, propIdx + 3000));

// Sanções
const sancIdx = txt.search(/SANÇÃO|PENALIDADE|multa|DAS SANÇÕES/i);
console.log('\n\n=== SANÇÕES (pos=' + sancIdx + ') ===');
if (sancIdx > 0) console.log(txt.substring(sancIdx, sancIdx + 3000));

// Garantia contratual
const garIdx = txt.search(/garantia contratual|DA GARANTIA|garantia de execução/i);
console.log('\n\n=== GARANTIA (pos=' + garIdx + ') ===');
if (garIdx > 0) console.log(txt.substring(garIdx, garIdx + 2000));

// Prazo de entrega
const entIdx = txt.search(/prazo de entrega|PRAZO DE ENTREGA|Local\/Horário de Entrega/i);
console.log('\n\n=== PRAZO ENTREGA (pos=' + entIdx + ') ===');
if (entIdx > 0) console.log(txt.substring(entIdx, entIdx + 2000));

// Impugnação
const impIdx = txt.search(/impugnação|IMPUGNAÇÃO/i);
console.log('\n\n=== IMPUGNAÇÃO (pos=' + impIdx + ') ===');
if (impIdx > 0) console.log(txt.substring(impIdx, impIdx + 1500));

// MEI/ME/EPP empate ficto
const meIdx = txt.search(/empate ficto|ME\/EPP|LC\s*123|microempresa/i);
console.log('\n\n=== ME/EPP / EMPATE FICTO (pos=' + meIdx + ') ===');
if (meIdx > 0) console.log(txt.substring(meIdx, meIdx + 2000));

// Garantia de produto
const garProdIdx = txt.search(/garantia do fabricante|garantia de \d|meses de garantia/i);
console.log('\n\n=== GARANTIA DE PRODUTO (pos=' + garProdIdx + ') ===');
if (garProdIdx > 0) console.log(txt.substring(garProdIdx - 100, garProdIdx + 500));

// Lote 1 itens completos com valores - segunda tabela (com valores)
const tabelaComValores = txt.indexOf('Valor unitário Valor total');
console.log('\n\n=== TODOS ITENS DO LOTE 1 COM VALORES ===');
const lote1end = txt.indexOf('Valor total\nLOTE 2', tabelaComValores);
const lote1Sec = txt.substring(tabelaComValores, lote1end > 0 ? lote1end + 50 : tabelaComValores + 40000);
// Extrair padrão item
const re = /\b(\d{1,2})\b\s+[^]*?UND\s+(\d+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)/g;
const items = [];
let m;
while ((m = re.exec(lote1Sec)) !== null && items.length < 40) {
  // Pegar uma fatia de descrição (200 chars antes do UND)
  const itemStart = m.index;
  const undPos = lote1Sec.indexOf('UND', itemStart);
  const desc = lote1Sec.substring(itemStart + m[1].length + 1, undPos).replace(/\s+/g,' ').trim().substring(0, 150);
  items.push({ item: m[1], desc, qtd: m[2], vUnit: m[3], vTotal: m[4] });
}
items.forEach(it => console.log(`Item ${it.item.padStart(2)} | Qtd ${it.qtd.padStart(4)} | R$ ${it.vUnit.padStart(12)} | R$ ${it.vTotal.padStart(15)} | ${it.desc.substring(0,80)}`));
