// flat-mode output must be byte-identical between two versions of flowers.js
const fs=require('fs'),vm=require('vm'),crypto=require('crypto');
function load(p){const g={};g.globalThis=g;vm.runInNewContext(fs.readFileSync(p,'utf8'),g);return g.Bouquet;}
const A=load(process.argv[2]),B=load(process.argv[3]);
const N=+process.argv[4]||400;const AL='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
let bad=0,lay=0,lean=0,heads=0;
for(let i=0;i<N;i++){
  const h=crypto.createHash('sha256').update('m'+i).digest();let fp='';for(let k=0;k<12;k++)fp+=AL[h[k]%64];
  const msgs=['happy birthday rose','sorry','thank you mum tulips','i love you','get well soon sunflower','',' miss you lavender blue','congrats protea pink','hydrangea','calla white condolences'];
  const code=i%3===0?fp:A.prefix(msgs[i%msgs.length]+i)+fp;
  if(A.prefix(msgs[i%msgs.length])!==B.prefix(msgs[i%msgs.length]))bad++;
  const a=A.render(code,{}),b=B.render(code,{});
  if(a.svg!==b.svg||JSON.stringify([a.names,a.meanings,a.bg])!==JSON.stringify([b.names,b.meanings,b.bg]))bad++;
  const ar=A.render(code,{rendered:true}).svg,br=B.render(code,{rendered:true}).svg;
  const pos=s=>(s.match(/data-x="[^"]+" data-y="[^"]+" data-r="[^"]+"/g)||[]).join('|');
  if(pos(ar)!==pos(br))lay++;
  lean+=(br.match(/-t\d-\d/g)||[]).length; heads+=(br.match(/class="bloom"/g)||[]).length;
}
console.log(`codes=${N} flat-mismatches=${bad} rendered-layout-mismatches=${lay} lean-images=${lean} blooms=${heads}`);
process.exit(bad||lay?1:0);
