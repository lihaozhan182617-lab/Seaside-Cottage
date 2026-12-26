/** Batched read-only GPU macro water/bed query. It samples the same simulation textures AND sea_at
 * used by the one water renderer, including the rim blend. Rendering's short FFT and foam height
 * are optics (not an extra boat buoyancy term). No readback inside the frame loop.
 */
import { WORLD_WGSL } from '../app/contracts.ts';
import { SEA_WGSL } from '../ocean/seaSample.ts';
import { Kernel } from '../gpu/kernel.ts';
import { UniformStruct } from '../gpu/struct.ts';
import { split } from '../render/wgsl.ts';
import common from '../render/common.wgsl?raw';
import type { View } from '../render/View.ts';
import type { World } from '../sim/World.ts';
import {activeCoast} from './bottleSea/coast.ts';
import { ProbeSlotPool } from './probeSlotPool.mjs';

const code= /* wgsl */ `
@group(0) @binding(0) var<uniform> U: SwellParams;
@group(0) @binding(1) var<uniform> P: ProbeTime;
@group(0) @binding(2) var surf: texture_2d<f32>;
@group(0) @binding(3) var hydro: texture_2d<f32>;
@group(0) @binding(4) var heights: texture_2d<f32>;
@group(0) @binding(5) var farBed: texture_2d<f32>;
@group(0) @binding(6) var flow: texture_2d<f32>;
@group(0) @binding(7) var foam: texture_2d<f32>;
@group(0) @binding(8) var origin: texture_2d<f32>;
@group(0) @binding(9) var smp: sampler;
@group(0) @binding(10) var<storage,read> Q: array<vec2f>;
@group(0) @binding(11) var<storage,read_write> A: array<vec4f>;
fn farGround(p:vec2f)->f32{
 let uv=p/320.0+0.5;
 let edge=min(min(uv.x,uv.y),min(1.0-uv.x,1.0-uv.y))*320.0;
 let analytic=island_far04(p);
 if(edge<=0.4){return analytic;}
 return mix(analytic,textureSampleLevel(farBed,smp,uv,0.0).x,smoothstep(0.4,2.0,edge));
}
struct WaterQ{eta:f32,depth:f32,bed:f32,k:f32,nearEta:f32,farEta:f32,state:vec4f,flowXY:vec2f,foam:f32,sdf:f32}
fn value(p:vec2f)->WaterQ{
 let uv=domain_uv(p);let k=domain_mask(p);
 var q:WaterQ;
 q.k=k;
 q.state=vec4f(0.0);q.foam=0.0;q.sdf=-1e5;q.nearEta=0.0;q.farEta=0.0;
 if(k>0.0){
  let s=sample_smooth(surf,smp,uv).xy;
  q.nearEta=s.x;q.eta=s.x;q.depth=s.y;
  q.bed=textureSampleLevel(heights,smp,uv,0.0).x;
  q.state=textureSampleLevel(hydro,smp,uv,0.0);
  q.flowXY=textureSampleLevel(flow,smp,uv,0.0).xy;
  q.foam=textureSampleLevel(foam,smp,uv,0.0).x;
  q.sdf=textureSampleLevel(origin,smp,uv,0.0).y;
 }
 if(k<1.0){
  let far=sea_at(p,0.0);
  let y=farGround(p);
  q.farEta=P.seaLevel+far.height;
  if(k<=0.0){
   q.eta=q.farEta;q.bed=y;q.depth=q.eta-y;
   q.state=vec4f(q.depth,far.velocity,y);q.flowXY=far.velocity;
  }else{
   q.eta=mix(q.farEta,q.eta,k);q.depth=mix(q.farEta-y,q.depth,k);q.bed=mix(y,q.bed,k);
   q.flowXY=mix(far.velocity,q.flowXY,k);q.foam*=k;
  }
 }
 return q;
}
@compute @workgroup_size(32)
fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=arrayLength(&Q)){return;}
 let p=Q[i];let v=value(p);let e=0.025;
 let gx=(value(p+vec2f(e,0.0)).eta-value(p-vec2f(e,0.0)).eta)/(2.0*e);
 let gz=(value(p+vec2f(0.0,e)).eta-value(p-vec2f(0.0,e)).eta)/(2.0*e);
 let n=normalize(vec3f(-gx,1.0,-gz));
 A[i*5]=vec4f(v.eta,max(0.0,v.depth),v.bed,v.k);
 A[i*5+1]=vec4f(n,v.state.x);
 A[i*5+2]=vec4f(v.flowXY,v.state.w,v.foam);
 A[i*5+3]=vec4f(v.sdf,v.nearEta,v.farEta,v.depth);
 A[i*5+4]=vec4f(gx,gz,v.state.y,v.state.z);
}
`;
export class IslandWaterProbe {
 private readonly kernel:Kernel;
 private readonly params:UniformStruct<{seaLevel:'f32'}>;
 private readonly sampler:GPUSampler;
 readonly slotPool:ProbeSlotPool;
 constructor(private readonly world:World,private readonly view:View,private readonly epoch:()=>number) {
  const g=world.device;this.slotPool=new ProbeSlotPool(g);
  this.params=new UniformStruct(g,'ProbeTime',{seaLevel:'f32'});
  this.sampler=g.createSampler({magFilter:'linear',minFilter:'linear'});
  this.kernel=new Kernel(g,{label:'island-water-authority-readback',code:WORLD_WGSL+this.params.wgsl+world.swell.wgsl+world.scene.terrain+world.scene.shelter+SEA_WGSL+split(common,'sample_smooth').fn+split(common,'domain_uv').fn+split(common,'domain_mask').fn+code,entry:'main'});
 }
 async sample(points:readonly (readonly [number,number])[]){
  if(!points.length||points.length>256||points.some(p=>p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>4096)))throw Error('1–256 finite world xz metre pairs required');
  await this.kernel.ready;
  const w=this.world,g=w.device,t=w.time,tick=w.water.stepsRun,epoch=this.epoch(),start=performance.now();
  const U=w.swell.stage(32,t,w.water.swellGain);
  this.params.set({seaLevel:w.water.seaLevel}).flush();
  const q=new Float32Array(points.flatMap(p=>[p[0],p[1]])),n=points.length;
  const slot=this.slotPool.take(n);const {Q,A,target}=slot;
  try{
   g.queue.writeBuffer(Q,0,q);
   const enc=g.createCommandEncoder(),pass=enc.beginComputePass();
   const inputs={U,P:this.params,surf:w.water.surface,hydro:w.water.state.read,heights:w.sand.height.read,farBed:this.view.farMap.ground,flow:w.water.flow,foam:w.water.foam.read,origin:w.sand.origin,smp:this.sampler,Q,A};
   const bind=this.slotPool.group(slot,Object.values(inputs),()=>this.kernel.group(inputs));
   this.kernel.dispatch(pass,bind,n);pass.end();enc.copyBufferToBuffer(A,0,target,0,n*80);g.queue.submit([enc.finish()]);
   await target.mapAsync(GPUMapMode.READ);
   const a=new Float32Array(target.getMappedRange()).slice(),age=w.time-t,stillCurrent=this.epoch()===epoch;
   target.unmap();
   return {schema:'r188-island-water-v1',epoch,simTick:tick,tSimSec:t,receiveWallSec:performance.now()/1000,ageSec:age,readbackMs:performance.now()-start,scene:w.scene.id,points:points.map(([x,z],i)=>{
    const o=i*20,k=a[o+3],depth=a[o+1],wet=depth>0.004,finite=[...a.slice(o,o+20)].every(Number.isFinite);
    return {x,z,coast:w.scene.authored?activeCoast(w.scene.authored.farRGBA,x,z,a[o+2],depth,a[o+11]):null,etaY:wet?a[o]:null,macroSurfaceY:a[o],depthM:depth,bedY:a[o+2],wet,normalYUp:wet?[a[o+4],a[o+5],a[o+6]]:null,
      hydraulicDepthM:k>=1?a[o+7]:depth,effectiveBedY:k>=1?a[o+10]:a[o+2],flowXZ:[a[o+8],a[o+9]],foam:a[o+11],signedDistanceM:k>0?a[o+12]:null,nearEtaY:k>0?a[o+13]:null,farEtaY:k<1?a[o+14]:null,source:k>=1?'near':k>0?'blend':'far',blendWeight:k,valid:finite&&stillCurrent,fresh:finite&&stillCurrent&&age<=0.12}
   })};
  }finally{this.slotPool.release(slot)}
 }
}
