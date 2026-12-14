const S=require('../../projects/site/sun.js'); const fs=require('fs');
const model=S.makeModel(JSON.parse(fs.readFileSync('dsm.json')));
const beds=JSON.parse(fs.readFileSync('beds.json'));
const th=133*Math.PI/180, ue=[Math.sin(th),Math.cos(th)], ve=[Math.sin(th-Math.PI/2),Math.cos(th-Math.PI/2)];
const en=(u,v)=>[u*ue[0]+v*ve[0],u*ue[1]+v*ve[1]];
const Z=0.5;
function bedPts(b){const P=[]; if(b.d){for(const [a,c] of [[0,0],[.3,0],[-.3,0],[0,.3],[0,-.3]])P.push([...en(b.u+a,b.v+c),Z]);return P;}
  for(let i=0;i<3;i++)for(let j=0;j<5;j++)P.push([...en(b.u+(i-1)*b.W*0.32,b.v+(j-2)*b.L*0.2),Z]);return P;}
const dates={winter:[2026,12,21],spring:[2026,3,20],summer:[2026,6,21],fall:[2026,9,22]};
const months=[3,4,5,6,7,8,9,10].map(m=>[2026,m,15]);
const res={};
const t0=Date.now();
for(const b of beds){const P=bedPts(b); res[b.id]={};
  for(const [k,dt] of Object.entries(dates)){const r=S.dailyHours(model,P,...dt,10); const h=[...r.hours]; res[b.id][k]={mean:h.reduce((a,c)=>a+c,0)/h.length,min:Math.min(...h),max:Math.max(...h),day:r.daylight};}
  res[b.id].monthly=months.map(dt=>{const r=S.dailyHours(model,P,...dt,15);const h=[...r.hours];return +(h.reduce((a,c)=>a+c,0)/h.length).toFixed(2);});
}
console.log('ms',Date.now()-t0);
console.log('bed  | winter  spring  summer  fall  | monthly Mar..Oct');
for(const b of beds){const r=res[b.id];console.log(b.id.padEnd(4),'|',['winter','spring','summer','fall'].map(k=>r[k].mean.toFixed(1)+'('+r[k].min.toFixed(1)+'-'+r[k].max.toFixed(1)+')').join(' '),'|',r.monthly.join(' '));}
console.log('daylight',Object.fromEntries(Object.entries(res.A1).filter(([k])=>k!=='monthly').map(([k,v])=>[k,v.day.toFixed(2)])));
fs.writeFileSync('bed_results.json',JSON.stringify(res));
