const S=require('../../projects/site/sun.js'); const fs=require('fs');
const dsm=JSON.parse(fs.readFileSync('dsm.json')); const beds=JSON.parse(fs.readFileSync('beds.json'));
const th=133*Math.PI/180, ue=[Math.sin(th),Math.cos(th)], ve=[Math.sin(th-Math.PI/2),Math.cos(th-Math.PI/2)];
const en=(u,v)=>[u*ue[0]+v*ve[0],u*ue[1]+v*ve[1]];
const pts=b=>{const P=[];if(b.d){P.push([...en(b.u,b.v),0.5]);return P;}for(let i=0;i<3;i++)for(let j=0;j<5;j++)P.push([...en(b.u+(i-1)*b.W*0.32,b.v+(j-2)*b.L*0.2),0.5]);return P;};
// crop canopy: height above ground per bed; tall plants occupy the NW half (-u side) when 'half' is set
function model(layout){const m=S.makeModel(dsm); m.grp=Uint8Array.from(m.grp); m.norm=Uint8Array.from(m.norm);
  m.groups[13]={name:'crop',kind:'evergreen',top:2.3,base:0,on:true};
  for(const [id,top,half] of layout){const b=beds.find(x=>x.id===id); const W=b.W||b.d, L=b.L||b.d;
   for(let i=0;i<m.H;i++)for(let j=0;j<m.W;j++){const E=m.E0+(j+.5)*m.res,N=m.N1-(i+.5)*m.res; const u=E*ue[0]+N*ue[1], v=E*ve[0]+N*ve[1];
    if(Math.abs(v-b.v)<=L/2 && (half? (u<=b.u && u>=b.u-W/2) : Math.abs(u-b.u)<=W/2)){const c=i*m.W+j; const nv=Math.round(top/2.3*255); if(m.grp[c]===0||m.grp[c]===13){m.grp[c]=13;m.norm[c]=Math.max(m.norm[c],nv);}}}}
  return m;}
// effective light at each bed measured at the height its own crop's leaves sit (short crops ~0.6 m, tall crops' canopy ~1.4 m)
function score(layout,mo){let tot=0; const per={};
  for(const b of beds){const m=model(layout.filter(x=>x[0]!==b.id)); const own=layout.find(x=>x[0]===b.id); const z=own&&own[1]>1.6?1.4:0.6;
    const P=pts(b).map(p=>[p[0],p[1],z]); const r=S.dailyHours(m,P,2026,mo,15,10).hours; let s=0; for(const x of r)s+=x; per[b.id]=+(s/r.length).toFixed(1); tot+=s/r.length;}
  return {tot:+tot.toFixed(1),per};}
const T=2.3,M=1.35,Sh=0.75;
const plan=[['A1',T,1],['A2',T,1],['B1',T,1],['B2',T,1],['R',Sh],['A3',Sh],['A4',Sh],['A5',M],['A6',Sh],['B3',M],['B4',M],['B5',M],['B6',Sh]];
const naive=[['A3',T],['A4',T],['B3',T],['B4',T],['A1',Sh],['A2',Sh],['B1',M],['B2',M],['R',M],['A5',M],['A6',M],['B5',Sh],['B6',Sh]];
for(const mo of [6,8]){const a=score(plan,mo), b=score(naive,mo); console.log(mo===6?'Jun 15':'Aug 15','planned total',a.tot,'naive total',b.tot,'\n plan',JSON.stringify(a.per),'\n naive',JSON.stringify(b.per));}
