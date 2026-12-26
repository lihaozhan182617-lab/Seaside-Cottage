/** Stage08 locomotion readback of the SAME IslandWaterProbe GPU water/bed authority.
 * No analytic water/wave synthesis is performed here. A small asynchronous grid is
 * bilinearly sampled; at most one grid is in flight, and stale/unknown samples are not allowed
 * to drive a swimmer into unverified space. Original near GPU GroundMap stays authoritative
 * in the central solver. Boat/rod/remote sand physics are not added.
 */
import type {GroundSample} from '../app/contracts.ts';

export const SWIM_SOFT=148, SWIM_HARD=156; // inside authoritative 320m (= ±160) authored bathymetric raster.
export const SWIM_WARM=28, SWIM_BLEND_IN=31.5, SWIM_CACHE_ONLY=33.0;
export const SWIM_MAX_AGE=.12;
export const SWIM_GRID=7, SWIM_CELL=.5, SWIM_REQUEST_INTERVAL=.045;
type XZ=readonly [number,number];
export interface WaterProbePoint{
 x:number;z:number;etaY:number|null;macroSurfaceY:number;bedY:number;depthM:number;
 wet:boolean;normalYUp:readonly [number,number,number]|number[]|null;hydraulicDepthM:number;effectiveBedY:number;
 flowXZ:readonly [number,number]|number[];foam:number;blendWeight:number;source:'near'|'blend'|'far';valid:boolean;fresh:boolean;
}
export interface WaterProbePacket{
 schema:string;epoch:number;simTick:number;tSimSec:number;receiveWallSec:number;ageSec:number;readbackMs:number;scene:string;
 points:WaterProbePoint[];
}
interface Grid{
 center:[number,number];step:number;n:number;packet:WaterProbePacket;points:WaterProbePoint[];
}
export interface SwimmerSample extends GroundSample{
 measuredEtaY:number;etaY:number|null;bedY:number;wet:boolean;normalYUp:number[]|null;measuredDepthM:number;
 source:'near'|'blend'|'far';blendWeight:number;epoch:number;simTick:number;tSimSec:number;ageSec:number;readbackMs:number;
 fresh:boolean;predicted:boolean;held:boolean;valid:boolean;
}
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const bil=(a:number,b:number,c:number,d:number,u:number,v:number)=>lerp(lerp(a,b,u),lerp(c,d,u),v);
export function swimMixWeight(x:number,z:number){
 const v=clamp((Math.max(Math.abs(x),Math.abs(z))-SWIM_BLEND_IN)/(SWIM_CACHE_ONLY-SWIM_BLEND_IN),0,1);return v*v*(3-2*v)
}
export function validateSwimPacket(points:readonly XZ[],packet:WaterProbePacket,epoch:number):boolean{
 if(packet.schema!=='r188-island-water-v1'||packet.scene!=='island'||packet.epoch!==epoch||packet.points.length!==points.length||
  ![packet.tSimSec,packet.simTick,packet.ageSec,packet.readbackMs,packet.receiveWallSec].every(Number.isFinite)||!Number.isSafeInteger(packet.simTick)||!Number.isSafeInteger(epoch)||packet.ageSec<-.0001||packet.simTick<0||packet.readbackMs<0)return false;
 return packet.points.every((p,i)=>p.valid&&Math.abs(p.x-points[i][0])<1e-6&&Math.abs(p.z-points[i][1])<1e-6&&
  [p.macroSurfaceY,p.bedY,p.depthM,p.effectiveBedY,p.hydraulicDepthM,p.foam,p.blendWeight,...p.flowXZ].every(Number.isFinite)&&p.depthM>=0&&p.hydraulicDepthM>=0&&p.wet===(p.depthM>.004)&&p.blendWeight>=0&&p.blendWeight<=1&&p.flowXZ.length===2&&
  (p.source===(p.blendWeight>=1?'near':p.blendWeight>0?'blend':'far'))&&
  (p.wet?(p.etaY!==null&&Number.isFinite(p.etaY)&&p.normalYUp?.length===3&&p.normalYUp.every(Number.isFinite)&&p.normalYUp[1]>0&&Math.abs(Math.hypot(...p.normalYUp)-1)<.001):(p.etaY===null&&p.normalYUp===null)))
}
function gridPoints(center:[number,number],step:number,n:number):XZ[]{
 const out:XZ[]=[],half=(n-1)/2;
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)out.push([center[0]+(i-half)*step,center[1]+(j-half)*step]);return out
}
interface RawSample{
 eta:number;bed:number;depth:number;foam:number;flowX:number;flowZ:number;k:number;sx:number;sz:number;normal:number[]|null;
}
function raw(grid:Grid,x:number,z:number):RawSample|null{
 const {center,n,step,points}=grid,half=(n-1)/2,u=(x-center[0])/step+half,v=(z-center[1])/step+half;
 if(u<0||v<0||u>n-1||v>n-1)return null;
 const i=Math.min(n-2,Math.floor(u)),j=Math.min(n-2,Math.floor(v)),fu=u-i,fv=v-j;
 const a=points[j*n+i],b=points[j*n+i+1],c=points[(j+1)*n+i],d=points[(j+1)*n+i+1],four=[a,b,c,d];
 const f=(fn:(p:WaterProbePoint)=>number)=>bil(fn(a),fn(b),fn(c),fn(d),fu,fv);
 const eta=f(p=>p.macroSurfaceY),bed=f(p=>p.bedY),depth=f(p=>p.depthM),k=f(p=>p.blendWeight);
 let normal:number[]|null=null;
 if(depth>.004&&four.every(p=>p.normalYUp&&p.wet)){
  const q=[f(p=>p.normalYUp![0]),f(p=>p.normalYUp![1]),f(p=>p.normalYUp![2])],l=Math.hypot(...q);
  if(l>1e-6)normal=q.map(v=>v/l)
 }
 return {eta,bed,depth,k,normal,foam:f(p=>p.foam),flowX:f(p=>p.flowXZ[0]),flowZ:f(p=>p.flowXZ[1]),
  sx:lerp(b.bedY-a.bedY,d.bedY-c.bedY,fv)/step,sz:lerp(c.bedY-a.bedY,d.bedY-b.bedY,fu)/step};
}
export class SwimmerWaterCache {
 private newer:Grid|null=null;
 private previous:Grid|null=null;
 private pending:Promise<void>|null=null;
 private clock=0;
 private epoch=-1;
 private requestedAt=-Infinity;
 private lastX=0;private lastZ=0;
 private lastError:string|null=null;
 private requested=0;private accepted=0;private rejected=0;
 private missed=0;
 private lastHeld:SwimmerSample|null=null;
 constructor(private readonly sampleGPU:(points:readonly XZ[])=>Promise<WaterProbePacket>){}
 private generation(epoch:number,time:number){
  if(epoch!==this.epoch){this.epoch=epoch;this.newer=this.previous=null;this.lastHeld=null;this.requestedAt=-Infinity;this.lastError=null}
  this.clock=time;
 }
 /** Called independently of rendering; never awaits GPU inside a render/physics frame. */
 update(x:number,z:number,time:number,epoch:number,velocity?:{x:number;z:number},force=false){
  this.generation(epoch,time);this.lastX=x;this.lastZ=z;
  if(![x,z,time,epoch].every(Number.isFinite)||this.pending)return;
  if(!force&&Math.max(Math.abs(x),Math.abs(z))<SWIM_WARM)return;
  const fast=Math.hypot(velocity?.x??0,velocity?.z??0)>5; // drone still uses same real sampler, broader local cache.
  const step=fast?1:SWIM_CELL,n=SWIM_GRID,center:[number,number]=[Math.round(x/step)*step,Math.round(z/step)*step];
  const arrived=this.newer;
  const moved=!arrived||Math.hypot(center[0]-arrived.center[0],center[1]-arrived.center[1])>step*.75||arrived.step!==step;
  if(!force&&!moved&&time-this.requestedAt<SWIM_REQUEST_INTERVAL)return;
  const points=gridPoints(center,step,n),requestEpoch=epoch;
  this.requested++;this.requestedAt=time;
  this.pending=(async()=>{
    try{
      const packet=await this.sampleGPU(points);
      if(this.epoch!==requestEpoch||!validateSwimPacket(points,packet,requestEpoch)||this.newer&&(packet.tSimSec<this.newer.packet.tSimSec-1e-7||packet.simTick<this.newer.packet.simTick||(packet.simTick===this.newer.packet.simTick&&Math.abs(packet.tSimSec-this.newer.packet.tSimSec)>1e-7))){this.rejected++;return}
      const grid:Grid={center,step,n,packet,points:packet.points};
      if(this.newer&&packet.tSimSec>this.newer.packet.tSimSec+1e-5)this.previous=this.newer;
      this.newer=grid;this.lastError=null;this.accepted++;
    }catch(e){this.lastError=String(e);this.rejected++}
  })().finally(()=>{this.pending=null});
 }
 /** Debug / explicit loading-fixture entry only. Do not call from normal rAF. */
 async prime(x:number,z:number,time:number,epoch:number,velocity?:{x:number;z:number}){
  this.generation(epoch,time);
  if(this.pending)await this.pending;
  this.update(x,z,time,epoch,velocity,true);
  if(this.pending)await this.pending;
  return this.sample(x,z)
 }
 sample(x:number,z:number,recordHeld=false):SwimmerSample|null{
  const a=this.newer;if(!a)return null;
  const r=raw(a,x,z);if(!r)return null;
  const packet=a.packet,age=Math.max(0,packet.ageSec,this.clock-packet.tSimSec),fresh=age<=SWIM_MAX_AGE&&packet.epoch===this.epoch;
  let extra=0,predicted=false;
  const prev=this.previous,wet=r.depth>.004;
  if(fresh&&wet&&prev&&prev.packet.epoch===packet.epoch){
    const b=raw(prev,x,z),dt=packet.tSimSec-prev.packet.tSimSec;
    // Predict only from two actual temporal samples with overlapping spatial support; never
    // invent a wave when no prior sample exists or wet/dry flips. No prediction after .12s.
    if(b&&b.depth>.004&&dt>.005&&dt<.30&&age>0){
      extra=clamp((r.eta-b.eta)/dt,-3,3)*Math.min(SWIM_MAX_AGE,age);
      predicted=true;
    }
  }
  const eta=r.eta+extra,depth=Math.max(0,r.depth+extra),isWet=depth>.004;
  const source=r.k>=.999999?'near':r.k>.000001?'blend':'far';
  const s:SwimmerSample={level:isWet?eta:r.bed,depth:isWet?depth:0,sand:r.bed,slopeX:r.sx,slopeZ:r.sz,
    flowX:isWet?r.flowX:0,flowZ:isWet?r.flowZ:0,moisture:isWet?1:0,foam:r.foam,breaking:0,
    measuredEtaY:r.eta,etaY:isWet?eta:null,bedY:r.bed,wet:isWet,normalYUp:isWet?r.normal:null,
    measuredDepthM:r.depth,source,blendWeight:r.k,epoch:packet.epoch,simTick:packet.simTick,
    tSimSec:packet.tSimSec,ageSec:age,readbackMs:packet.readbackMs,fresh,predicted,held:!fresh,valid:packet.epoch===this.epoch};
  if(recordHeld&&fresh&&Math.hypot(x-this.lastX,z-this.lastZ)<.016)this.lastHeld=s;
  return s;
 }
 /** The last *measured* batch near the actual visitor. Not a claim of validity at an arbitrary new location.
  * Used only for a stopped viewer, not for further physical motion. */
 hold():SwimmerSample|null{
  this.missed++;const s=this.lastHeld;if(!s||s.epoch!==this.epoch)return null;
  // Remove prediction in a stale hold. Report unambiguously that current position was not sampled.
  return {...s,level:s.wet?s.measuredEtaY:s.bedY,etaY:s.wet?s.measuredEtaY:null,depth:s.measuredDepthM,
    ageSec:Math.max(s.ageSec,this.clock-s.tSimSec),fresh:false,predicted:false,held:true,valid:false};
 }
 /** Entire real body footprint must remain within the actual fresh grid before movement. */
 permits(x:number,z:number,pad=.32):boolean{
  if(Math.max(Math.abs(x),Math.abs(z))+pad<SWIM_CACHE_ONLY)return true;
  return [[x,z],[x-pad,z-pad],[x+pad,z-pad],[x-pad,z+pad],[x+pad,z+pad]].every(([a,b])=>!!this.sample(a,b)?.fresh)
 }
 snapshot(x=this.lastX,z=this.lastZ){
  const s=this.sample(x,z),grid=this.newer;
  return {schema:'r188-swimmer-cache-v1',scene:'island',bounds:{soft:SWIM_SOFT,hard:SWIM_HARD,warm:SWIM_WARM,blendIn:SWIM_BLEND_IN,cacheOnly:SWIM_CACHE_ONLY},epoch:this.epoch,time:this.clock,
    requested:this.requested,accepted:this.accepted,rejected:this.rejected,missed:this.missed,inFlight:!!this.pending,lastError:this.lastError,
    grid:grid?{center:grid.center,step:grid.step,n:grid.n,tSimSec:grid.packet.tSimSec,simTick:grid.packet.simTick,readbackMs:grid.packet.readbackMs,ageSec:Math.max(grid.packet.ageSec,this.clock-grid.packet.tSimSec)}:null,
    sample:s,holding:!s?.fresh&&Math.max(Math.abs(x),Math.abs(z))>=SWIM_CACHE_ONLY,permitsFootprint:this.permits(x,z)}
 }
}
