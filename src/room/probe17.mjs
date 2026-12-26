import {Vector3} from 'three/webgpu';
import {Fn,If,float,vec3,uniform,positionWorld,pmremTexture,smoothstep,mix,step,select} from 'three/tsl';
import {CENTERS,BOX} from './spatial17.mjs';
// Same world-space slab exit and roughness/outside fade as 34's reflection26; use the PBR lighting
// context's actual (bent / clearcoat) reflected direction and roughness, not a second Fresnel/light term.
export function boxNode(dir,level,center,origin,amount){
 const lo=vec3(...BOX[0]),hi=vec3(...BOX[1]),local=positionWorld.sub(origin),p=local.clamp(lo.add(.0005),hi.sub(.0005));
 const pos=step(vec3(0),dir),signed=mix(vec3(-1),vec3(1),pos),wall=mix(lo,hi,pos);
 const dist=wall.sub(p).div(signed.mul(dir.abs().max(vec3(1e-5))));
 const hit=p.add(dir.mul(dist.x.min(dist.y).min(dist.z).clamp(.00001,12))).sub(vec3(...center));
 const sq=hit.dot(hit),safe=select(sq.greaterThan(1e-10).and(sq.lessThan(1e8)),hit.mul(sq.max(1e-10).sqrt().reciprocal()),dir);
 const w=smoothstep(.40,.85,level).oneMinus().mul(smoothstep(.015,.11,p.sub(local).length()).oneMinus()).mul(amount).mul(.98);
 const mixed=mix(dir,safe,w),q=mixed.dot(mixed);return select(q.greaterThan(1e-10),mixed.mul(q.max(1e-10).sqrt().reciprocal()),dir);
}
function authoredIndex(o,m,rootZ){
 // Original cinematic.js registration plus explicit desktop27/accessories27/cabinet32/livedin28/pile-chair34.
 for(let a=o;a;a=a.parent){if(/R18827_(?:FileBoxes|Plant)(?:$|[._])/.test(a.name))return 1;
   if(/R18827_(?:Lamp|DeskSmall|Cables)(?:$|[._])|^(?:Monitor27|MiniCompute27)(?:$|[._])/.test(a.name))return 0;}
 if(/^(?:CB32_|M28_|PC34_)/.test(m.name))return 0;
 return o.getWorldPosition(new Vector3()).z-rootZ< -3?1:0;
}
export function installProbe17(room,primary,secondary){
 if(!primary?.isPMREMTexture)throw Error('Needs an actual captured PMREM');
 const active=[primary,secondary?.isPMREMTexture?secondary:primary],second=active[1]!==active[0];
 const amount=uniform(1),useSecond=uniform(second?1:0),origin=uniform(room.root.getWorldPosition(new Vector3())),perMesh=new WeakMap(),byMat=new Map();
 room.model.updateWorldMatrix(true,true);
 room.model.traverse(o=>{if(!o.isMesh)return;for(const m of [].concat(o.material)){if(!room.materials.reflection.has(m))continue;
   const id=second?authoredIndex(o,m,origin.value.z):0;const map=perMesh.get(o)||new Map();map.set(m,id);perMesh.set(o,map);
   if(!byMat.has(m))byMat.set(m,new Set());byMat.get(m).add(id);
 }});
 const drawIndex=uniform(0).onObjectUpdate(({object,material})=>perMesh.get(object)?.get(material)??0);
 function environment(id){return Fn(builder=>{
   const dir=builder.context.getUV(),level=builder.context.getTextureLevel();
   // r188 EnvironmentNode passes float(1) for irradiance. Always preserve the baseline primary
   // irradiance, even for materials using the second room probe for local specular reflections.
   if(level.isConstNode&&level.value===1)return pmremTexture(primary,dir,level);
   const tap=i=>pmremTexture(active[i],boxNode(dir,level,CENTERS[i],origin,amount),level);
   if(id===0||!second)return tap(0);
   const value=vec3(0).toVar(),pick=id===1?useSecond:useSecond.mul(drawIndex);
   If(pick.greaterThan(.5),()=>{value.assign(tap(1));}).Else(()=>{value.assign(tap(0));});return value;
 })();}
 const nodes=[environment(0),environment(1),environment(2)],before=new Map(),groups=[0,0,0],receivers=[];
 for(const m of room.materials.reflection){const ids=byMat.get(m),id=ids?.size===2?2:ids?.has(1)?1:0;before.set(m,m.envNode);
  m.envNode=nodes[id];m.needsUpdate=true;groups[id]++;receivers.push([m.name,id]);}
 let mode='box';
 function setMode(v){if(!['native','raw','box'].includes(v))throw Error('Invalid local probe mode');mode=v;useSecond.value=second&&v!=='native'?1:0;amount.value=v==='box'?1:0;}
 return {setMode,snapshot:()=>({mode,secondCaptured:second,groups,centers:CENTERS,box:BOX,origin:origin.value.toArray(),receivers,unchangedDiffuse:'unchanged primary PMREM irradiation and existing lightMapNode'}),dispose(){for(const [m,n] of before){m.envNode=n;m.needsUpdate=true;}}};
}
