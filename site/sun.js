// Garden sun engine — shared by the page and the Node checks.
(function(root){
const RAD=Math.PI/180, DEG=180/Math.PI;
// NOAA solar position (General Solar Position Calculations, NOAA GML) — accurate to ~0.01° here.
function solarPosition(utcMs, lat, lon){
  const jd = utcMs/86400000 + 2440587.5, T=(jd-2451545)/36525;
  const L0=(280.46646+T*(36000.76983+T*0.0003032))%360;
  const M=357.52911+T*(35999.05029-0.0001537*T);
  const e=0.016708634-T*(0.000042037+0.0000001267*T);
  const C=Math.sin(M*RAD)*(1.914602-T*(0.004817+0.000014*T))+Math.sin(2*M*RAD)*(0.019993-0.000101*T)+Math.sin(3*M*RAD)*0.000289;
  const trueLong=L0+C, omega=125.04-1934.136*T, lambda=trueLong-0.00569-0.00478*Math.sin(omega*RAD);
  const eps0=23+(26+((21.448-T*(46.815+T*(0.00059-T*0.001813))))/60)/60, eps=eps0+0.00256*Math.cos(omega*RAD);
  const decl=Math.asin(Math.sin(eps*RAD)*Math.sin(lambda*RAD));
  const y=Math.tan(eps*RAD/2)**2;
  const eqt=4*DEG*(y*Math.sin(2*L0*RAD)-2*e*Math.sin(M*RAD)+4*e*y*Math.sin(M*RAD)*Math.cos(2*L0*RAD)-0.5*y*y*Math.sin(4*L0*RAD)-1.25*e*e*Math.sin(2*M*RAD));
  const minutesUTC=((utcMs/60000)%1440+1440)%1440;
  let tst=(minutesUTC+eqt+4*lon)%1440; if(tst<0)tst+=1440;
  let ha=tst/4-180; if(ha<-180)ha+=360;
  const cz=Math.sin(lat*RAD)*Math.sin(decl)+Math.cos(lat*RAD)*Math.cos(decl)*Math.cos(ha*RAD);
  const zen=Math.acos(Math.max(-1,Math.min(1,cz)));
  let alt=90-zen*DEG;
  // atmospheric refraction (NOAA)
  const te=Math.tan(alt*RAD); let r=0;
  if(alt>85)r=0; else if(alt>5)r=58.1/te-0.07/te**3+0.000086/te**5; else if(alt>-0.575)r=1735+alt*(-518.2+alt*(103.4+alt*(-12.79+alt*0.711))); else r=-20.772/te;
  alt+=r/3600;
  let az=Math.acos(Math.max(-1,Math.min(1,(Math.sin(lat*RAD)*Math.cos(zen)-Math.sin(decl))/(Math.cos(lat*RAD)*Math.sin(zen)))))*DEG;
  az = ha>0 ? (az+180)%360 : (540-az)%360;
  return {alt, az, decl:decl*DEG, eqt};
}
// US Eastern time: DST from 2nd Sunday of March 2:00 to 1st Sunday of November 2:00
function easternOffsetHours(y,m,d){ // m 1-12, local date
  const nthSunday=(mo,n)=>{const f=new Date(Date.UTC(y,mo-1,1)).getUTCDay();return 1+((7-f)%7)+7*(n-1);};
  const start=nthSunday(3,2), end=nthSunday(11,1);
  const md=m*100+d, s=300+start, e=1100+end;
  return (md>=s && md<e) ? -4 : -5; // change happens at 2 am, so daytime follows the new offset
}
function localToUtcMs(y,m,d,hours){const off=easternOffsetHours(y,m,d);return Date.UTC(y,m-1,d)+ (hours-off)*3600000;}
// ---------- obstacle model ----------
function decodeB64(b64){ if(typeof Buffer!=='undefined') return new Uint8Array(Buffer.from(b64,'base64')); const s=atob(b64),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;}
function makeModel(dsm){
  const norm=decodeB64(dsm.norm), grp=decodeB64(dsm.grp);
  const groups={}; for(const k in dsm.groups) groups[k]={...dsm.groups[k], on:true};
  return {E0:dsm.E0,N1:dsm.N1,res:dsm.res,W:dsm.W,H:dsm.H,norm,grp,groups,lat:dsm.lat,lon:dsm.lon};
}
// deciduous transmittance through the season (oaks leaf out ~early May, drop by late Nov in Lancaster Co.)
function leafT(doy){const off=0.55,on=0.08;
  if(doy<105||doy>=335)return off; if(doy<135)return off+(on-off)*(doy-105)/30; if(doy<288)return on; return on+(off-on)*(doy-288)/47;}
const KIND_T={solid:0,evergreen:0,glass:0.6};
// fraction of direct sun reaching point (E,N,z). sun {alt,az} in degrees.
function sunlit(model,E,N,z,sun,doy){
  if(sun.alt<=1)return 0;
  const ta=Math.tan(sun.alt*RAD), sx=Math.sin(sun.az*RAD), sy=Math.cos(sun.az*RAD);
  const {E0,N1,res,W,H,norm,grp,groups}=model; const step=0.35; let T=1;
  const lt=leafT(doy); let maxTop=0; for(const k in groups) if(groups[k].on) maxTop=Math.max(maxTop,groups[k].top);
  const dmax=Math.min(160,(maxTop-z)/ta);
  for(let d=step; d<=dmax; d+=step){
    const x=E+sx*d, y=N+sy*d; const i=Math.floor((N1-y)/res), j=Math.floor((x-E0)/res);
    if(i<0||j<0||i>=H||j>=W) break;
    const c=i*W+j, g=grp[c]; if(!g) continue;
    const G=groups[g]; if(!G.on) continue;
    const rz=z+d*ta, top=norm[c]/255*G.top;
    if(rz<top && rz>=G.base){
      const t = G.kind==='deciduous'? lt : KIND_T[G.kind];
      if(t===0) return 0; if(t<T) T=t;
    }
  }
  return T;
}
// direct-sun hours for a list of points on a local date; step in minutes
function dailyHours(model,points,y,m,d,stepMin=10){
  const doy=Math.round((Date.UTC(y,m-1,d)-Date.UTC(y,0,0))/86400000);
  const acc=new Float32Array(points.length); let daylight=0;
  for(let t=4; t<21; t+=stepMin/60){
    const sun=solarPosition(localToUtcMs(y,m,d,t+stepMin/120),model.lat,model.lon);
    if(sun.alt<=1)continue; daylight+=stepMin/60;
    for(let p=0;p<points.length;p++){const P=points[p]; acc[p]+=sunlit(model,P[0],P[1],P[2],sun,doy)*stepMin/60;}
  }
  return {hours:acc, daylight};
}
const api={solarPosition,easternOffsetHours,localToUtcMs,makeModel,sunlit,dailyHours,leafT};
if(typeof module!=='undefined')module.exports=api; else root.GardenSun=api;
})(this);
