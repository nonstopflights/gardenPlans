const S=require('../../projects/site/sun.js'); const fs=require('fs');
const dsm=JSON.parse(fs.readFileSync('dsm.json'));
const beds=JSON.parse(fs.readFileSync('beds.json'));
const th=133*Math.PI/180, ue=[Math.sin(th),Math.cos(th)], ve=[Math.sin(th-Math.PI/2),Math.cos(th-Math.PI/2)];
const en=(u,v)=>[u*ue[0]+v*ve[0],u*ue[1]+v*ve[1]];
const pts=b=>{const P=[];if(b.d){P.push([...en(b.u,b.v),0.5]);return P;}for(let i=0;i<3;i++)for(let j=0;j<5;j++)P.push([...en(b.u+(i-1)*b.W*0.32,b.v+(j-2)*b.L*0.2),0.5]);return P;};
function withCrop(bedId,top){const m=S.makeModel(dsm); m.grp=Uint8Array.from(m.grp); m.norm=Uint8Array.from(m.norm);
  m.groups[13]={name:'crop',kind:'evergreen',top,base:0,on:true};
  const b=beds.find(x=>x.id===bedId); const W=b.W||b.d, L=b.L||b.d;
  for(let i=0;i<m.H;i++)for(let j=0;j<m.W;j++){const E=m.E0+(j+.5)*m.res,N=m.N1-(i+.5)*m.res; const u=E*ue[0]+N*ue[1], v=E*ve[0]+N*ve[1];
    if(Math.abs(u-b.u)<=W/2&&Math.abs(v-b.v)<=L/2){m.grp[i*m.W+j]=13;m.norm[i*m.W+j]=255;}}
  return m;}
const base=S.makeModel(dsm);
const hours=(m,b,mo)=>{const r=S.dailyHours(m,pts(b),2026,mo,15,10).hours;let s=0;for(const x of r)s+=x;return s/r.length;};
const res={};
for(const mo of [6,8]){
  const b0=Object.fromEntries(beds.map(b=>[b.id,hours(base,b,mo)])); res[mo]={};
  for(const src of beds){const m=withCrop(src.id,2.3); res[mo][src.id]={};
    for(const t of beds){ if(t.id===src.id)continue; const loss=b0[t.id]-hours(m,t,mo); if(loss>0.05)res[mo][src.id][t.id]=+loss.toFixed(2);} }
  console.log(`\n== ${mo===6?'Jun':'Aug'} 15: hours lost by neighbours when a 6-ft crop (top 7.5 ft above ground) fills the bed ==`);
  for(const src of beds){console.log(src.id.padEnd(3),'→',JSON.stringify(res[mo][src.id]));}
}
fs.writeFileSync('cropshade.json',JSON.stringify(res));
