/** Bottle Sea terrain-worker.js coastMap adapted to the approved Island04 water/bed.
 * Channels are exactly the original order: [bed metres, signed shore (positive sea),
 * rock fraction, exposure (1=open sea, <1=sheltered fine sediment)].
 * Only channels 1..3 are generated; channel 0 is an exact Float32 copy of the
 * frozen real bed. No procedural geology height, second wave driver, or new collider.
 * Original Prasenjit (StarKnightt) MIT, commit 3c0c4bbb6a7fe1c0a40ba4ded462f772a743f8a7.
 */
import { clamp, smoothstep, fbm2 } from './math.js';
import { distanceTo } from './distance.js';
export const COAST_N=320;
export const COAST_FIRST=-159.5;
type Pair=readonly [number,number];
export interface CoastLayout {zones:{main_beach:Pair;bay_observation:Pair;west_crag:Pair};rocks:readonly {x:number;z:number;radiusM:number}[];pier:{exitChannelXZ:readonly Pair[];boatCenterXZ:Pair}}
export interface CoastSample {bedY:number;shoreM:number;rock:number;exposure:number}
function read(a:Float32Array,n:number,cell:number,x0:number,z0:number,x:number,z:number,nc:number,c:number):number {
 const u=Math.max(0,Math.min(n-1,(x-x0)/cell-.5)), v=Math.max(0,Math.min(n-1,(z-z0)/cell-.5));
 const i=Math.floor(u), j=Math.floor(v), h=Math.min(i+1,n-1), k=Math.min(j+1,n-1), f=u-i,g=v-j;
 const r=(i:number,j:number)=>a[(j*n+i)*nc+c];
 return (r(i,j)*(1-f)+r(h,j)*f)*(1-g)+(r(i,k)*(1-f)+r(h,k)*f)*g;
}
function nearSdf(sdf:Float32Array,x:number,z:number){return -read(sdf,1024,72/1024,-36,-36,x,z,1,0)}
function distanceToSegment(x:number,z:number,a:Pair,b:Pair){
 const dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((x-a[0])*dx+(z-a[1])*dz)/Math.max(dx*dx+dz*dz,1e-8));
 return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz);
}
function anchor(x:number,z:number,a:Pair,r0:number,r1:number){return 1-smoothstep(r0,r1,Math.hypot(x-a[0],z-a[1]))}
export function buildCoastField(far:Float32Array,sdf:Float32Array,layout:CoastLayout):Float32Array{
 if(far.length!==COAST_N**2||sdf.length!==1024**2)throw Error('Frozen coast dimensions');
 const n=COAST_N,land=new Uint8Array(n*n);
 // EDT retained from Bottle Sea. Near shore use existing higher-resolution approved SDF,
 // including negative-sea versus positive-land sign conversion. Outside: exact EDT on far bed sign.
 for(let k=0;k<land.length;k++)land[k]=far[k]>=0?1:0;
 const toLand=distanceTo(land,n,n,1),toSea=distanceTo(land,n,n,0),out=new Float32Array(n*n*4);
 const zns=layout.zones, channel=layout.pier.exitChannelXZ;
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=j*n+i,x=COAST_FIRST+i,z=COAST_FIRST+j;
  const distance=land[k]?-(toSea[k]-.5):toLand[k]-.5;
  const blend=1-smoothstep(30,35,Math.max(Math.abs(x),Math.abs(z)));
  const shore=blend>0?distance*(1-blend)+nearSdf(sdf,x,z)*blend:distance;
  // Adapt original sandy banks, exposed rocky coast and cove attenuation to real
  // approved beach/cove/headland coordinates. No original village/lamphouse/lagoon.
  const beach=Math.max(anchor(x,z,zns.main_beach,3,10),anchor(x,z,zns.bay_observation,3,11));
  const cove=anchor(x,z,zns.bay_observation,4,14);
  const crag=Math.max(anchor(x,z,zns.west_crag,2.5,11),...layout.rocks.map(r=>anchor(x,z,[r.x,r.z],r.radiusM,3.5+r.radiusM)));
  let route=9999;
  for(let l=1;l<channel.length;l++)route=Math.min(route,distanceToSegment(x,z,channel[l-1],channel[l]));
  const berth=Math.max(anchor(x,z,layout.pier.boatCenterXZ,2,6),1-smoothstep(2.3,6,route));
  const away=Math.max(0,shore);
  const littoral=1-smoothstep(3,25,away);
  const noise=fbm2(x*.14,z*.14+90,3);
  const shelves=1-smoothstep(2,8,Math.max(0,-far[k]));
  const rock=clamp((littoral*.52+(noise-.56)*1.5)*(.40+.60*crag)*shelves + crag*.44)*
   (1-.90*beach)*(1-.75*berth);
  const exposure=1-.72*cove*(.35+.65*shelves);
  out[k*4]=far[k];out[k*4+1]=shore;out[k*4+2]=clamp(rock);out[k*4+3]=clamp(exposure);
 }
 return out;
}
/** Matches the texel-centre interpolation in the single GPU far map, not original nearest lookup. */
export function sampleCoast(field:Float32Array,x:number,z:number):CoastSample {
 if(field.length!==COAST_N**2*4||!Number.isFinite(x)||!Number.isFinite(z))throw Error('Invalid coast sample');
 const a=(c:number)=>read(field,COAST_N,1,-160,-160,x,z,4,c);
 const edge=Math.min(160-Math.abs(x),160-Math.abs(z));
 const fade=smoothstep(.4,2,edge);
 return {bedY:a(0),shoreM:a(1),rock:a(2)*fade,exposure:1-(1-a(3))*fade};
}
/** The geology stays fixed datum-relative; actual wet and dry remains query-time authority. */
export function activeCoast(field:Float32Array,x:number,z:number,bedY:number,depthM:number,foam:number){
 const c=sampleCoast(field,x,z);return{...c,referenceBedY:c.bedY,bedY,depthM,foam,wet:depthM>.004};
}