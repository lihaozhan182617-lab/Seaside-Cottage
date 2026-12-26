/** Stage12 RESEARCH ONLY. Pure CPU authored Island flora adapter.
 * Inputs are existing Swash TreeGen manifest + decoded original blob + stage04 approved layout.
 * No GPU, no external assets, no scene mutation. Keep native Flora renderer, LOD, impostors, wind,
 * raw shadows and texture layers. Only edit copied metadata + copied packed normals for allowed
 * horizontal form adaptation; remap NO index/vertex count and NO original file.
 *
 * Swash MIT / TreeGen Studio MIT SamG-Coder; retain original project CREDITS and TreeGen-MIT.
 */
const sn16=x=>Math.max(-1,((x<<16)>>16)/32767);
const sn8=x=>Math.max(-1,((x<<24)>>24)/127);
const p8=x=>Math.round(Math.max(-1,Math.min(1,x))*127)&255;
const T=['palm_a','tamanu','palm_b','hibiscus'];
const S=['seagrape','pandanus','seagrape','seagrape','pandanus','seagrape','pandanus','seagrape'];
function seg(x,z,a,b){const dx=b[0]-a[0],dz=b[2]-a[2],s=dx*dx+dz*dz,t=s?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[2])*dz)/s)):0;return Math.hypot(x-a[0]-dx*t,z-a[2]-dz*t);}
function routeDist(layout,x,z){let d=Infinity;for(const route of Object.values(layout.routes))for(let i=1;i<route.length;i++)d=Math.min(d,seg(x,z,route[i-1],route[i]));return d;}
function readPos(words,i,s){const w=words[i*6],q=words[i*6+1];return [s.centre[0]+sn16(w&65535)*s.half[0],s.centre[1]+sn16(w>>>16)*s.half[1],s.centre[2]+sn16(q&65535)*s.half[2]]}
function vertices(indices,s){const set=new Set();for(const l of s.lods)for(const p of [l.bark,l.leaf])for(let i=p.first;i<p.first+p.count;i++)set.add(indices[i]);return set}
export function prepareAuthoredFlora(manifest,raw,layout){
 if(layout.vegetation?.trees.length!==4||layout.vegetation.shrubs.length!==8)throw Error('Stage04 approved 4/8 count required');
 if(manifest.species.some((s,i)=>s.layer!==i))throw Error('original Flora assumes ordered texture/atlas layers');
 const clone=structuredClone(manifest),bytes=Uint8Array.from(raw);
 const words=new Uint32Array(bytes.buffer,0,clone.vertices*6),index=new Uint32Array(bytes.buffer,clone.vertices*24,clone.indices);
 const refs=new Map(clone.species.map(s=>[s.id,vertices(index,s)]));
 // Every packed vertex belongs to a single source species. Ensure no accidental cross-species transform.
 const occupied=new Map();for(const [id,rr] of refs)for(const j of rr){if(occupied.has(j)&&occupied.get(j)!==id)throw Error('shared packed vertex');occupied.set(j,id);}
 const chosen=[...layout.vegetation.trees.map((p,i)=>({p,id:T[i],tag:'tree'+i,yaw:[.5,2.11,4.2,1.37][i]})),...layout.vegetation.shrubs.map((p,i)=>({p,id:S[i],tag:'shrub'+i,yaw:((i*2.3999632297)+.61)%(Math.PI*2)}))];
 const report={layout:layout.schema,planSHA256:layout.planSHA256,treeCount:4,shrubs:8,species:[],instances:[],checks:[]};
 const placements=[];
 for(const s of clone.species){
   const rawSpec=manifest.species.find(q=>q.id===s.id),used=chosen.filter(c=>c.id===s.id),rr=refs.get(s.id);
   let radial=0;for(const v of rr){const [x,_y,z]=readPos(words,v,rawSpec);radial=Math.max(radial,Math.hypot(x,z));}
   if(!used.length)continue;
   // Source sink is 0.12 * uniform instance scale. Preserve exact visible approved top and
   // prevent root-tip hanging (the rooted part extends slightly below approved ground).
   // Radius is the allowed reserve cap; shrink a few cm further near walkway. Wind is original.
   let f=1;
   for(const c of used){const scale=c.p.heightM/(s.height-.12),d=routeDist(layout,c.p.x,c.p.z),cap=Math.min(c.p.radiusM,Math.max(.08,d-.28-.06));f=Math.min(f,.95*cap/(radial*scale));}
   // Never inflate original crown in width; normal vector transformed by inverse transpose.
   let maxRadial=0,maxRadius=0,nMin=1,nMax=0;
   if(!(f>0&&f<=1))throw Error('nonphysical stretch');
   s.centre[0]*=f;s.centre[2]*=f;s.half[0]*=f;s.half[2]*=f;
   s.crown[0]*=f;s.crown[2]*=f;
   // Crown approximate reflection sphere includes y extent; unchanged radius is conservative
   // but excessive after squeeze; scale its horizontal proxy. It doesn't create new collision.
      // Recompute source crownOf() 90th percentile in the *transformed* 3-D shape.
   // Used for leaf sway and the existing optical reflection map, not any collider.
   const leaf=s.lods[0].leaf,leafIds=new Set(index.slice(leaf.first,leaf.first+leaf.count));
   const leafDistances=Array.from(leafIds,id=>{const p=readPos(words,id,s);return Math.hypot(p[0]-s.crown[0],p[1]-s.crown[1],p[2]-s.crown[2]);}).sort((a,b)=>a-b);
   s.crown[3]=leafDistances[Math.floor(leafDistances.length*.9)]??s.crown[3];
   for(const v of rr){
     const pos=readPos(words,v,s);maxRadial=Math.max(maxRadial,Math.hypot(pos[0],pos[2]));maxRadius=Math.max(maxRadius,Math.hypot(pos[0],pos[1]-s.height/2,pos[2]));
     if(f===1)continue;
     const w=words[v*6+2],n=[sn8(w&255)/f,sn8((w>>>8)&255),sn8((w>>>16)&255)/f],l=Math.hypot(...n)||1;
     const nn=(p8(n[0]/l)|(p8(n[1]/l)<<8)|(p8(n[2]/l)<<16)|(w&0xff000000))>>>0;
     words[v*6+2]=nn;const ll=Math.hypot(sn8(nn&255),sn8(nn>>>8&255),sn8(nn>>>16&255));nMin=Math.min(nMin,ll);nMax=Math.max(nMax,ll);
   }
   s.radius=Math.max(maxRadius,s.height*.5);
   report.species.push({id:s.id,sourceLayer:s.layer,sourceRadialM:radial,horizontalFactor:f,adaptedRadialM:maxRadial,curveNormalsQuantizedLength:f<1?[nMin,nMax]:null,triangles:s.lods.map(l=>l.triangles),used:used.length,crownRadius:s.crown[3]});
   for(const c of used){
    const scale=c.p.heightM/(s.height-.12),r=maxRadial*scale,route=routeDist(layout,c.p.x,c.p.z);
    const actualTop=(s.height-.12)*scale;
    placements.push({kind:s.id,x:c.p.x,y:c.p.baseY,z:c.p.z,scale,yaw:c.yaw});
    report.instances.push({name:c.tag,species:s.id,x:c.p.x,z:c.p.z,baseY:c.p.baseY,reserveR:c.p.radiusM,renderR:r,topH:actualTop,targetH:c.p.heightM,routeDistM:route,clearanceM:route-r-.28});
   }
 }
 const check=(name,ok)=>{report.checks.push({name,ok});if(!ok)throw Error(name)};
 check('4 tree + 8 shrub placements only',placements.length===12&&report.instances.filter(r=>r.name.startsWith('tree')).length===4);
 check('all root xy/z unshifted, approved height and radial capped',report.instances.every(r=>r.renderR<=r.reserveR+1e-5&&Math.abs(r.topH-r.targetH)<1e-7));
 check('all static crown envelopes clear approved route / visitor radius',report.instances.every(r=>r.clearanceM>=-.0001));
 check('all atlas indices and index ranges unchanged',clone.species.every((s,i)=>s.layer===manifest.species[i].layer&&JSON.stringify(s.lods)===JSON.stringify(manifest.species[i].lods)));
 let badWords=0;const src=new Uint32Array(raw.buffer,raw.byteOffset,raw.byteLength/4),dst=new Uint32Array(bytes.buffer);
 for(let i=0;i<dst.length;i++)if(src[i]!==dst[i]&&(i>=clone.vertices*6||(i%6)!==2))badWords++;
 check('only packed normal words differ; original indices/positions/UV/colors/wind exact',badWords===0);
 check('all prepared values finite',report.instances.every(o=>[o.x,o.z,o.baseY,o.renderR,o.topH,o.clearanceM].every(Number.isFinite)));
 report.passed=true;
 return {manifest:clone,blob:bytes,plantings:placements,report};
}



