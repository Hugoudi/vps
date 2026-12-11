const fs = require('fs');
const file = 'c:/controle/app/app/page.tsx';
const c = fs.readFileSync(file, 'utf8');
// Find and show all lines with W1252 special char corruptions in LandingPage
const lines = c.split('\n');
const w1252specials = new Set([0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,
  0x02C6,0x2030,0x0160,0x2039,0x0152,0x017D,0x2018,0x2019,0x201C,0x201D,
  0x2022,0x2013,0x2014,0x02DC,0x2122,0x0161,0x203A,0x0153,0x017E,0x0178]);

const startIdx = lines.findIndex(l => l.includes('function LandingPage()'));
const endIdx = lines.findIndex(l => l.includes('export default function Home()'));

const results = [];
lines.forEach((l, i) => {
  if (i < startIdx || i >= endIdx) return;
  for (let j = 0; j < l.length; j++) {
    const cp = l.charCodeAt(j);
    if (w1252specials.has(cp)) {
      results.push({ lineNum: i+1, content: JSON.stringify(l.trim().slice(0, 120)) });
      break;
    }
  }
});
console.log('Found:', results.length, 'lines');
results.forEach(r => console.log(r.lineNum + ':', r.content));
