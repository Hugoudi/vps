const fs=require('fs');
const c=fs.readFileSync('c:/controle/app/app/page.tsx','utf8');
const lines=c.split('\n');
const broken=[];
lines.forEach((l,i)=>{
  if(i<138||i>=598) return;
  // Check for any character > U+02FF that isn't in JSX attribute values/logic
  for(let j=0;j<l.length;j++){
    const code=l.charCodeAt(j);
    if(code>0x02FF && code!==8208) { // above basic latin extended
      broken.push({line:i+1, char:l[j], code:code.toString(16), ctx:JSON.stringify(l.trim().slice(Math.max(0,j-10),j+20))});
      break;
    }
  }
});
console.log('Broken lines:', broken.length);
broken.slice(0,20).forEach(b=>console.log(b.line,b.char,'U+'+b.code, b.ctx));
