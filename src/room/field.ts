// @ts-nocheck
/** Stage34 source data; r188 TSL migration, no renderer, no scene clock. */
import * as T from 'three/webgpu';
import {vec3, vec4, texture3D, texture, uv, positionWorld, normalWorld, uniform, select, smoothstep} from 'three/tsl';
export const ROOM_TRANSLATION=[-4.770313169806236,1.48,10.288160659982975];
export const BLIND_DEFAULT=Math.atan(1.75), BLIND_CLOSED=1.54;
const GROUPS=['window','ceiling','bed','desk'];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), scalar=(x,d=0)=>Number.isFinite(x)?x:d;
const fromHalf=T.DataUtils.fromHalfFloat, half=T.DataUtils.toHalfFloat;
export function readHalf(buf,count,max) {
 if(buf.byteLength!==count*2)throw Error('34 light field shape invalid');
 const raw=new Float32Array(count),dv=new DataView(buf);
 for(let i=0;i<count;i++){let x=fromHalf(dv.getUint16(i*2,true));if(!Number.isFinite(x)||x<0||x>max)throw Error('34 light data invalid');raw[i]=x}return raw;
}
export function lobeField(meta,rawRGB){
 const g=meta.grid,N=g.reduce((a,b)=>a*b,1);
 if(g.length!==3||g.some(v=>!Number.isInteger(v)||v<2||v>64))throw Error('Invalid directional light grid');
 const b=new Uint16Array(N*6*4);for(let i=3;i<b.length;i+=4)b[i]=half(1);
 const t=new T.Data3DTexture(b,g[0],g[1],g[2]*6);
 Object.assign(t,{name:'R188 34 six-direction irradiance',format:T.RGBAFormat,type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,wrapS:T.ClampToEdgeWrapping,wrapT:T.ClampToEdgeWrapping,wrapR:T.ClampToEdgeWrapping,generateMipmaps:false,unpackAlignment:1,colorSpace:T.NoColorSpace});
 t.needsUpdate=true; let peak=0,updates=0;
 function upload(fn=rawRGB){peak=0;for(let i=0;i<N;i++)for(let f=0;f<6;f++)for(let c=0;c<3;c++){
  const v=clamp(scalar(fn(i,f,c)),0,32);b[(f*N+i)*4+c]=half(v);peak=Math.max(peak,v);
 }t.needsUpdate=true;updates++}
 function node(local){
  const grid=vec3(...g),q=local.sub(vec3(...meta.min)).div(vec3(...meta.max).sub(vec3(...meta.min))).clamp(0,1).mul(grid.sub(1)).add(.5).div(grid),n=normalWorld.normalize(),w=n.mul(n);
  const l=(c,p,m)=>texture3D(t,vec3(q.xy,q.z.add(select(c.greaterThanEqual(0),p,m)).div(6))).rgb;
  return l(n.x,0,1).mul(w.x).add(l(n.y,2,3).mul(w.y)).add(l(n.z,4,5).mul(w.z));
 }
 return {tex:t,upload,node,stats:()=>({grid:g.slice(),peak,updates,textureBytes:b.byteLength})};
}
const rgb=(v,def=[1,1,1])=>Array.isArray(v)?v.map(x=>scalar(x)):v&&typeof v.x==='number'?[v.x,v.y,v.z]:v&&typeof v.r==='number'?[v.r,v.g,v.b]:def;
export async function loadRoomField({base,translation=ROOM_TRANSLATION,textureLoader=new T.TextureLoader(),get=async(name,kind)=>{const r=await fetch(base+name);if(!r.ok)throw Error('Room34 '+name+' '+r.status);return r[kind]()}}) {
 const [m26,m31,solarMeta,b26,bSky,bSolar,lm1,lm2]=await Promise.all([
  get('lighting26/manifest.json','json'),get('lighting31/manifest.json','json'),get('lighting31/solar-manifest.json','json'),
  get('lighting26/indirect-f16.bin','arrayBuffer'),get('lighting31/sky-direct-f16.bin','arrayBuffer'),get('lighting31/solar-indirect-f16.bin','arrayBuffer'),get('lightmaps/manifest-1.json','json'),get('lightmaps/manifest-2.json','json')
 ]);
 const count=m=>m.grid.reduce((a,b)=>a*b,1),N26=count(m26),N31=count(m31);
 if(m26.version!==1||m31.version!==1||solarMeta.version!==1||JSON.stringify(m31.grid)!==JSON.stringify(solarMeta.grid)||m26.groups.join(',')!==GROUPS.join(','))throw Error('Room34 light manifests incompatible');
 for(const metas of [lm1,lm2])if(GROUPS.some(k=>!metas.maps[k]||!Number.isFinite(metas.maps[k].range)))throw Error('Room34 RGBM weights invalid');
 const data26=readHalf(b26,2*4*N26*6*3,256),sky=readHalf(bSky,3*N31*6,3.2),solar=readHalf(bSolar,2*N31*6*3,2);
 const local=positionWorld.sub(vec3(...translation));
 const a=lobeField(m26),b=lobeField(m31),outside=vec3(0,0,-4.2).sub(local).max(local.sub(vec3(3.2,2.6,0))).max(vec3(0)),occupancy=smoothstep(0,.14,outside.length()).oneMinus();
 const gnode=a.node(local),skyNode=b.node(local),enabled=uniform(1);
 // The original bakes describe the north-window room. Opening the actual south
 // door adds only sky diffuse, not another sun, lamp, or second baked room.
 // Integrate four deterministic area quadrature points over the visible projected
 // aperture. Radiance approximated by the existing outdoor sky irradiance/pi.
 const doorOpen=uniform(0),doorSky=uniform(new T.Vector3());
 const doorWidth=doorOpen.mul(.9),doorArea=doorWidth.mul(2.1),doorLeft=doorWidth.negate().add(1.385);
 const qn=normalWorld.normalize();
 let doorIrr=doorOpen.mul(0);
 for(const fx of [.2113248654,.7886751346])for(const fy of [.2113248654,.7886751346]){
  const q=vec3(doorLeft.add(doorWidth.mul(fx)),2.1*fy,0).sub(local),d2=q.dot(q).max(.0125),dir=q.div(d2.sqrt());
  const w=doorArea.mul(.25).div(d2.add(doorArea.mul(.16))).mul(dir.z.max(0)).mul(dir.dot(qn).max(0));
  doorIrr=doorIrr.add(w);
 }
 const doorDiffuse=doorSky.mul(doorIrr.mul(1/Math.PI).min(1));
 const totals=[0,0,0];for(let k=0;k<3;k++)for(let i=0;i<N31*6;i++)totals[k]+=sky[k*N31*6+i];
 // Original eight independent RGBM maps; only static receiver charts use them, never add the 26 indirect cube there.
 const packs=await Promise.all([lm1,lm2].map(lm=>Promise.all(GROUPS.map(async k=>{
  const tx=await textureLoader.loadAsync(base+'lightmaps/'+lm.maps[k].file);
  Object.assign(tx,{channel:1,colorSpace:T.NoColorSpace,flipY:false,generateMipmaps:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter,anisotropy:2});tx.needsUpdate=true;return tx
 }))));
 const maps=packs[0].map(tx=>texture(tx,uv(1))),weights=GROUPS.map(()=>uniform(new T.Vector3()));
 const mapped=maps.map((map,i)=>map.rgb.mul(map.a).mul(weights[i])).reduce((s,x)=>s.add(x));
 let variant=1,last=[],lastTransmission=0,statsState={};
 function update({variant:frame=variant,blindLift=0,slatAngle=BLIND_DEFAULT,lampWeights={ceiling:1,bed:1,desk:0},sunDirection=[-.113,.863,-.493],sunIlluminance=[5,4,3],windowStrength,weather=0,cloudDirect=1,doorAngle=0,skyIlluminance=[0,0,0],lightMix=null}={}){
  frame=frame===2?2:1;const vi=frame-1,lift=clamp(scalar(blindLift),0,1),slat=clamp(scalar(slatAngle,BLIND_DEFAULT),0,1.5707963),close=clamp((slat-BLIND_DEFAULT)/(BLIND_CLOSED-BLIND_DEFAULT),0,1),clear=clamp(lift+.18*(1-lift)*(1-clamp(slat/BLIND_DEFAULT,0,1)),0,1);
  const blend=[(1-clear)*(1-close),(1-clear)*close,clear];
  const vis=clamp(blend.reduce((s,v,k)=>s+v*totals[k],0)/Math.max(totals[2],1e-8),0,1);
  const sd=rgb(sunDirection,[0,1,-1]),sun=rgb(sunIlluminance,[5,4,3]).map(v=>Math.max(0,v));
  // The original 34 day/dusk/night window groups are 1.38/.59/.07 and tint e4efff/ffbd91/93bbff.
  // A bright low-angle sun is NOT noon: use the shared sun altitude and physical energy to interpolate.
  const solarPeak=Math.max(...sun),lit=clamp(solarPeak/.8,0,1);
  let day=clamp((sd[1]-.19)/(.8626-.19),0,1)*lit;day=day*day*(3-2*day);
  const skyWindow=.07+.52*lit+.79*day,win=clamp(scalar(windowStrength,skyWindow),0,3),rain=clamp(scalar(weather),0,1),scatter=.78*(.62*(1-close)+.075*close),daylightFit=1+.8*day;
  const colorBlend=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
  const windowRGB=colorBlend(colorBlend(rgb(new T.Color(0x93bbff)),rgb(new T.Color(0xffbd91)),lit),rgb(new T.Color(0xe4efff)),day);
  const controls=lightMix?.weights??[1,1,1,1],ratios=lightMix?.rgbMultipliers??[[1,1,1],[1,1,1],[1,1,1],[1,1,1]];
  const colors=[windowRGB,rgb(new T.Color(0xffb779)),rgb(new T.Color(0xffa35d)),rgb(new T.Color(0xffd7af))].map((c,i)=>c.map((v,k)=>clamp(v*scalar(ratios[i]?.[k],1),0,1)));
  // Original mood lamp group ratios, not a screen-space grade. All use current live lamp switches.
  const kCeiling=(.13+(.34-.13)*lit+(.29-.34)*day)/.29;
  const kBed=(.86+(.82-.86)*lit+(.32-.82)*day)/.32;
  const kDesk=(1.1+(1.0-1.1)*lit+(.70-1.0)*day)/.70;
  const groupIntensity=[win*(vis+(1-vis)*scatter)*(1-.52*rain)*daylightFit,scalar(lampWeights.ceiling)*.29*kCeiling,scalar(lampWeights.bed)*.18*kBed,scalar(lampWeights.desk)*.70*kDesk].map((v,i)=>v*clamp(scalar(controls[i],1),0,1.6));
  const gains=[1.26,1,1.16,1.12],mix=colors.map((c,i)=>c.map(v=>clamp(v*groupIntensity[i]*gains[i],0,16)));
  const skyColor=colors[0].map(v=>v*win*3.25*daylightFit*(1-.52*rain)*clamp(scalar(controls[0],1),0,1.6));
  const slope=sd[1]/Math.max(.001,-sd[2]),gap=clamp(1-(.053*Math.abs(Math.sin(slat)-slope*Math.cos(slat))+.005*Math.abs(Math.cos(slat)+slope*Math.sin(slat)))/.052,0,1);
  const solarColor=sun.map((v,c)=>sd[2]<-.001?v*clamp(scalar(cloudDirect,1),0,1)*clamp((gap*(1-lift)+lift)/.806,0,1.3)*(1-.88*rain)*clamp(scalar(controls[0],1),0,1.6)*scalar(ratios[0]?.[c],1):0);
  const theta=clamp(Math.abs(scalar(doorAngle,0)),0,Math.PI/2),opening=1-Math.cos(theta);
  const ds=rgb(skyIlluminance,[0,0,0]).map(v=>Math.max(0,v));
  doorOpen.value=opening;doorSky.value.fromArray(ds);
  const doorState={doorAngle:theta,doorOpening:opening,doorAreaM2:opening*.9*2.1,doorSkyRGB:ds,diffuseDoorOnly:true};
  // Door motion changes uniforms, not the original baked GI texture upload.
  statsState={...statsState,...doorState};
  const key=[frame,...blend,...mix.flat(),...skyColor,...solarColor];if(last.length&&key.every((v,i)=>Math.abs(v-last[i])<.0004))return false;
  if(frame!==variant){maps.forEach((n,i)=>{n.value=packs[vi][i]});variant=frame}
  weights.forEach((w,i)=>w.value.fromArray(mix[i].map(v=>v*(vi?lm2:lm1).maps[GROUPS[i]].range)));
  a.upload((i,f,c)=>mix.reduce((s,v,k)=>s+v[c]*data26[((vi*4+k)*N26+i)*18+f*3+c],0));
  b.upload((i,f,c)=>blend.reduce((s,v,k)=>s+v*sky[(k*N31+i)*6+f],0)*skyColor[c]+solar[(vi*N31+i)*18+f*3+c]*solarColor[c]);
  last=key;lastTransmission=vis;statsState={variant,lightMix:lightMix??null,groupIntensity,colors,mix,skyColor,solarColor,lift,slat,day,transmission:vis,...doorState,source:'original 26/31 GI and 34 moment-specific window/lamp groups interpolated from shared sun altitude/energy (not WebGL parity)'};
  return true
 }
 function irradiance(kind='dynamic',localAO=null){
  // Static receivers already have original indirect chart; substitute rather than double-count.
  let inner=kind==='static'?mapped:kind==='top'?gnode.mul(smoothstep(.04,.9,normalWorld.y).mul(.7).oneMinus()).add(mapped.mul(smoothstep(.04,.9,normalWorld.y).mul(.7))):gnode;
  let v=inner.add(skyNode).add(doorDiffuse);
  if(localAO)v=v.mul(localAO.clamp(.34,1).mul(.78).add(.22));
  return v.mul(occupancy).mul(enabled);
 }
 update({});
 return {irradiance,update,enabled,manifest:lm1,local,metrics:()=>({gi26:a.stats(),sky31:b.stats(),lobeCount:6,paletteCount:2,staticRGBMTextures:8,...statsState}),dispose(){a.tex.dispose();b.tex.dispose();packs.flat().forEach(t=>t.dispose())}}
}
