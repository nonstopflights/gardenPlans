const S=require('../../projects/site/sun.js');
const lat=39.93198, lon=-76.28046;
for(const [y,m,d,h] of [[2026,6,21,13.0],[2026,12,21,12.0],[2026,3,20,13.0],[2026,9,22,13.0],[2026,6,21,6.0],[2026,12,21,8.0]]){
  const p=S.solarPosition(S.localToUtcMs(y,m,d,h),lat,lon); console.log(y,m,d,h,'alt',p.alt.toFixed(3),'az',p.az.toFixed(3));}
