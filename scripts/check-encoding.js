const fs=require('fs');
const c=fs.readFileSync('c:/controle/app/app/page.tsx','utf8');
const lines=c.split('\n');
lines.forEach((l,i)=>{
  if(i<138||i>=598) return;
  // Check for 3-byte corruptions (em-dash etc)
  if(l.includes('\u00e2\u20ac') || l.includes('\u00e2\u0192') || l.includes('\u00c2\u00b7')) {
    console.log((i+1)+':', JSON.stringify(l.trim().slice(0,120)));
  }
});
