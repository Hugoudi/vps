const fs = require('fs');
const file = 'c:/controle/app/app/page.tsx';
const c = fs.readFileSync(file, 'utf8');
const lines = c.split('\n');

// Windows-1252 special chars (0x80-0x9F) → original byte values
const w1252ToBytes = {
  0x20AC: 0x80, // € 
  0x201A: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201E: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02C6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8A, // Š
  0x2039: 0x8B, // ‹
  0x0152: 0x8C, // Œ
  0x017D: 0x8E, // Ž
  0x2018: 0x91, // '
  0x2019: 0x92, // '
  0x201C: 0x93, // "
  0x201D: 0x94, // "
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02DC: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9A, // š
  0x203A: 0x9B, // ›
  0x0153: 0x9C, // œ
  0x017E: 0x9E, // ž
  0x0178: 0x9F, // Ÿ
};

function getW1252Byte(cp) {
  if (cp >= 0x00 && cp <= 0xFF) return cp; // Latin-1 (includes 0x80-0xFF)
  if (w1252ToBytes[cp] !== undefined) return w1252ToBytes[cp];
  return null;
}

function fixLine(str) {
  let out = '';
  let i = 0;
  while (i < str.length) {
    const cp1 = str.charCodeAt(i);
    
    // Try to get original byte
    const b1 = getW1252Byte(cp1);
    if (b1 !== null) {
      // Check for 4-byte UTF-8 sequence (emojis etc)
      if (b1 >= 0xF0 && b1 <= 0xF4 && i+3 < str.length) {
        const b2 = getW1252Byte(str.charCodeAt(i+1));
        const b3 = getW1252Byte(str.charCodeAt(i+2));
        const b4 = getW1252Byte(str.charCodeAt(i+3));
        if (b2 !== null && b2 >= 0x80 && b2 <= 0xBF &&
            b3 !== null && b3 >= 0x80 && b3 <= 0xBF &&
            b4 !== null && b4 >= 0x80 && b4 <= 0xBF) {
          out += Buffer.from([b1, b2, b3, b4]).toString('utf8');
          i += 4; continue;
        }
      }
      // Check for 3-byte UTF-8 sequence
      if (b1 >= 0xE0 && b1 <= 0xEF && i+2 < str.length) {
        const b2 = getW1252Byte(str.charCodeAt(i+1));
        const b3 = getW1252Byte(str.charCodeAt(i+2));
        if (b2 !== null && b2 >= 0x80 && b2 <= 0xBF &&
            b3 !== null && b3 >= 0x80 && b3 <= 0xBF) {
          out += Buffer.from([b1, b2, b3]).toString('utf8');
          i += 3; continue;
        }
      }
      // Check for 2-byte UTF-8 sequence
      if (b1 >= 0xC2 && b1 <= 0xDF && i+1 < str.length) {
        const b2 = getW1252Byte(str.charCodeAt(i+1));
        if (b2 !== null && b2 >= 0x80 && b2 <= 0xBF) {
          out += Buffer.from([b1, b2]).toString('utf8');
          i += 2; continue;
        }
      }
    }
    out += str[i];
    i++;
  }
  return out;
}

const startIdx = lines.findIndex(l => l.includes('function LandingPage()'));
const endIdx = lines.findIndex(l => l.includes('export default function Home()'));
console.log(`Processing lines ${startIdx+1} to ${endIdx}`);

const w1252specials = new Set(Object.keys(w1252ToBytes).map(Number));

const fixed = lines.map((l, i) => {
  if (i < startIdx || i >= endIdx) return l;
  // Check if line needs fixing
  const needsFix = [...l].some(ch => w1252specials.has(ch.charCodeAt(0)));
  if (!needsFix) return l;
  return fixLine(l);
});

fs.writeFileSync(file, fixed.join('\n'), 'utf8');
console.log('Done. Running verification...');

// Verify
const result = fs.readFileSync(file, 'utf8').split('\n');
let remaining = 0;
result.forEach((l, i) => {
  if (i < startIdx || i >= endIdx) return;
  if ([...l].some(ch => w1252specials.has(ch.charCodeAt(0)))) {
    remaining++;
    console.log('STILL BROKEN:', i+1, JSON.stringify(l.trim().slice(0, 80)));
  }
});
if (remaining === 0) console.log('All encoding issues fixed!');
