const S=require('../../projects/site/sun.js'); const fs=require('fs');
const model=S.makeModel(JSON.parse(fs.readFileSync('dsm.json')));
const beds=JSON.parse(fs.readFileSync('beds.json'));
const th=133*Math.PI/180, ue=[Math.sin(th),Math.cos(th)], ve=[Math.sin(th-Math.PI/2),Math.cos(th-Math.PI/2)];
const en=(u,v)=>[u*ue[0]+v*ve[0],u*ue[1]+v*ve[1]];
const pts=b=>{const P=[];if(b.d){P.push([...en(b.u,b.v),0.5]);return P;}for(let i=0;i<3;i++)for(let j=0;j<5;j++)P.push([...en(b.u+(i-1)*b.W*0.32,b.v+(j-2)*b.L*0.2),0.5]);return P;};
const BINS=[[0,10,'early'],[10,12,'late AM'],[12,14,'midday'],[14,16,'mid PM'],[16,24,'late PM']];
const months=[3,4,5,6,7,8,9,10];
const out={};
for(const b of beds){const P=pts(b); out[b.id]={};
 for(const m of months){const doy=Math.round((Date.UTC(2026,m-1,15)-Date.UTC(2026,0,0))/864e5);
  const bins=BINS.map(()=>0); let sx=0,sy=0,tot=0,altw=0; const step=10/60;
  for(let t=4;t<21;t+=step){const s=S.solarPosition(S.localToUtcMs(2026,m,15,t+step/2),model.lat,model.lon); if(s.alt<=1)continue;
   let f=0; for(const p of P) f+=S.sunlit(model,p[0],p[1],p[2],s,doy); f/=P.length; if(f<=0)continue;
   const h=f*step; tot+=h; const bi=BINS.findIndex(x=>t>=x[0]&&t<x[1]); bins[bi]+=h;
   sx+=Math.sin(s.az*Math.PI/180)*h; sy+=Math.cos(s.az*Math.PI/180)*h; altw+=s.alt*h;}
  out[b.id][m]={tot:+tot.toFixed(2),bins:bins.map(x=>+x.toFixed(2)),az:+((Math.atan2(sx,sy)*180/Math.PI+360)%360).toFixed(0),alt:+(altw/tot||0).toFixed(0)};
 }}
fs.writeFileSync('direction.json',JSON.stringify(out));
const pr=(m)=>{console.log(`\n== ${['','','','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct'][m]} 15 == bed: total | early<10 10-12 12-14 14-16 >16 | light-from az, mean alt`);
 for(const b of beds){const r=out[b.id][m];console.log(b.id.padEnd(3),String(r.tot).padStart(5),'|',r.bins.map(x=>x.toFixed(1).padStart(4)).join(' '),'|',String(r.az).padStart(4)+'°',r.alt+'°');}};
[4,6,9].forEach(pr);
