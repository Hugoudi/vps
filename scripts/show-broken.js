const fs = require('fs');
const file = 'c:/controle/app/app/page.tsx';
const c = fs.readFileSync(file, 'utf8');
const lines = c.split('\n');
[207, 214, 257, 332, 398, 429, 438].forEach(n => {
  console.log(n + ':', JSON.stringify(lines[n-1].trim()));
});
