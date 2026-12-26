/** Stage12 RESEARCH ONLY: conservative CPU fitting of locally licensed Swash scan rocks
 * to stage04 frozen original proxy AABBs. No new rigid bodies, water or source assets.
 * New visual body should be fixed, hydraulic=false, prints=false, castShadow=false if old
 * hydraulic proxy remains owner of the shadow; or swap shadow proxy only if visually tested.
 */
const diam=(b)=>b.max.map((v,i)=>v-b.min[i]);
function boundsForPoints(points,angle){
 const cs=Math.cos(angle),sn=Math.sin(angle),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const v of points){const p=[cs*v[0]+sn*v[2],v[1],-sn*v[0]+cs*v[2]];for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}}
 return{min,max};
}
function boxCorners(b){let out=[];for(const x of [b.min[0],b.max[0]])for(const y of [b.min[1],b.max[1]])for(const z of [b.min[2],b.max[2]])out.push([x,y,z]);return out;}
function fit(target,b,id,angle,range=[.4,1.8]){
 const d=diam(b),want=diam(target),scale=.995*Math.min(...want.map((v,i)=>v/d[i]));
 const dims=d.map(v=>v*scale),fraction=dims.map((v,i)=>v/want[i]);
 const gap=want.map((v,i)=>(v-dims[i])*(i===1?1:.5));
 const centre=target.min.map((v,i)=>(v+target.max[i])*.5),mid=b.min.map((v,i)=>(v+b.max[i])*.5);
 // Ground contact: align same min Y. X/Z centre align approved proxy; no arbitrary displacement.
 const translation=[centre[0]-mid[0]*scale,target.min[1]-b.min[1]*scale,centre[2]-mid[2]*scale];
 const penalty=scale<range[0]?Math.log(range[0]/scale):scale>range[1]?Math.log(scale/range[1]):0;
 const score=fraction.reduce((s,v,i)=>s-Math.log(Math.max(.01,v))*(i===1?1.4:1),0)+.3*penalty;
 return{id,yawDeg:angle*180/Math.PI,scale,translation,dimensions:dims,fitFractions:fraction,largestConservativeGapM:Math.max(...gap),maxFaceGapM:gap,score};
}
function angles(){return Array.from({length:24},(_,i)=>i*Math.PI/12)}
export function manifestProposals(manifest,proxyBounds){
 return proxyBounds.map(target=>{
   let best=[]; for(const a of manifest.rocks.filter(x=>x.id.startsWith('boulder_')||x.sizeClass==='medium')){
    for(const angle of angles()) best.push(fit(target,boundsForPoints(boxCorners(a),angle),a.id,angle,a.scale));
   }
   best.sort((a,b)=>a.score-b.score);
   // choose up to 3 actual kinds, avoid 3 yaw aliases.
   const seen=new Set(),picks=[];
   for(const q of best){if(!seen.has(q.id)){seen.add(q.id);picks.push(q);if(picks.length===3)break}}
   return{name:target.name,proxy:target,candidates:picks};
 });
}
/** Exact reused Three BufferGeometry CPU bounds after assets are loaded in original App.
 * Cache precomputed rotated extents across every rock placement. The source asset material expects
 * uniform scale; all 3 axes use same s. Check every rendered LOD plus low/hull fit if desired.
 */
export function makeActualFitPlanner(assets){
 const entries=[];
 for(const a of assets.filter(x=>x.id.startsWith('boulder_')||x.kinds?.includes('rock'))){
  const points=[];
  for(const geom of a.lods){
   const p=geom.getAttribute('position');
   for(let i=0;i<p.count;i++)points.push([p.getX(i),p.getY(i),p.getZ(i)]);
  }
  for(let i=0;i<a.hull.length;i+=3)points.push([a.hull[i],a.hull[i+1],a.hull[i+2]]);
  for(const angle of angles())entries.push({id:a.id,angle,bounds:boundsForPoints(points,angle),range:a.scales});
 }
 return target=>entries.map(a=>fit(target,a.bounds,a.id,a.angle,a.range)).sort((a,b)=>a.score-b.score);
}

