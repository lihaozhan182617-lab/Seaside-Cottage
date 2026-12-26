/**
 * Authored Island optics: the same packed LongWaves/sea_at and far bathymetry as the rendered
 * water and IslandWaterProbe. No separate water simulation. Only the tiny lens grid evaluates
 * exact sea_at at arbitrary points; the already-existing 26m caustic projector uses a local
 * 128x128 cache of that same phase for its millions of vertices (plus the original FFT slopes).
 */
import { WORLD_WGSL } from '../../app/contracts.ts';
import { SEA_WGSL } from '../../ocean/seaSample.ts';
import { Kernel, type Resource } from '../../gpu/kernel.ts';
import { UniformStruct } from '../../gpu/struct.ts';
import type { Profiler } from '../../gpu/profiler.ts';
import { makeTexture } from '../../gpu/textures.ts';
import type { World } from '../../sim/World.ts';
import common from '../common.wgsl?raw';
import { split } from '../wgsl.ts';
import type { LevelHook } from './types.ts';
import type { CausticField } from '../Caustics.ts';

const LOCAL = 128;
// Same domain weight and far-map blend as water / terrain / IslandWaterProbe.
const BASE = `
${split(common,'domain_uv').fn}
${split(common,'domain_mask').fn}
${split(common,'domain_gradient').fn}
${split(common,'sample_smooth').fn}
fn optics_farBed(f: texture_2d<f32>, sm: sampler, p: vec2f) -> f32 {
 let uv = p / 320.0 + 0.5;
 let edge = min(min(uv.x, uv.y), min(1.0-uv.x,1.0-uv.y))*320.0;
 let analytic = scene_farSplit(p).x;
 if(edge<=0.4){return analytic;}
 return mix(analytic,textureSampleLevel(f,sm,uv,0.0).x,smoothstep(0.4,2.0,edge));
}
fn optics_bed(heights: texture_2d<f32>, farGround: texture_2d<f32>, sm: sampler, p: vec2f)->f32 {
 let k=domain_mask(p);
 if(k>=1.0){return textureSampleLevel(heights,sm,domain_uv(p),0.0).x;}
 let far=optics_farBed(farGround,sm,p);
 if(k<=0.0){return far;}
 return mix(far,textureSampleLevel(heights,sm,domain_uv(p),0.0).x,k);
}
`;

export class IslandOptics {
 readonly farCarrier: GPUTexture;
 readonly level: LevelHook;
 readonly caustic: CausticField;
 private readonly cacheParams;
 private readonly cacheKernel;
 private readonly swell;
 private readonly sampler;
 constructor(private readonly world: World, farGround: GPUTexture) {
  if(!world.scene.authored)throw Error('IslandOptics requires Stage04 authored terrain');
  const g=world.device;
  this.swell=world.swell.stage(33,world.time,world.water.swellGain);
  this.sampler=g.createSampler({magFilter:'linear',minFilter:'linear'});
  this.cacheParams=new UniformStruct(g,'OpticsCache',{centre:'vec2f',extent:'f32',seaLevel:'f32'});
  this.farCarrier=makeTexture(g,{label:'island.optics.carrier',width:LOCAL,format:'rgba16float'});
  const scene=world.scene.terrain+world.scene.shelter;
  const wave=world.swell.wgsl+SEA_WGSL;
  this.cacheKernel=new Kernel(g,{label:'island.optics.carrier',code:WORLD_WGSL+scene+wave+BASE+this.cacheParams.wgsl+`
@group(0) @binding(0) var<uniform> U: SwellParams;
@group(0) @binding(1) var<uniform> C: OpticsCache;
@group(0) @binding(2) var farGround: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var output: texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let q=(vec2f(id.xy)+0.5)/vec2f(textureDimensions(output));
 let p=C.centre+(q-0.5)*C.extent;
 // Within the near domain the cache is unused. Generate a 0.6m guard for filter neighbours.
 if(max(abs(p.x),abs(p.y))<0.5*DOMAIN_SIZE-3.6){
   textureStore(output,id.xy,vec4f(C.seaLevel,0.0,0.0,2.2));return;
 }
 let a=sea_at(p,C.extent/${LOCAL}.0);
 let eta=C.seaLevel+a.height;
 textureStore(output,id.xy,vec4f(eta,a.slope,max(eta-optics_farBed(farGround,smp,p),0.0)));
}
`});
  this.caustic={
    code:scene+BASE+`
@group(0) @binding(10) var farGround: texture_2d<f32>;
@group(0) @binding(11) var farCarrier: texture_2d<f32>;
fn caustic_field(p:vec2f)->vec4f {
 let k=domain_mask(p);
 let uv=domain_uv(p);
 let near=textureSampleLevel(surf,smp,uv,0.0).xy;
 let slope=textureSampleLevel(slopeTex,smp,uv,0.0).xy;
 if(k>=1.0){return vec4f(near.x,slope,near.y);}
 let far=textureSampleLevel(farCarrier,smp,(p-P.centre)/P.extent+0.5,0.0);
 return vec4f(mix(far.x,near.x,k),mix(far.yz,slope,k)+(near.x-far.x)*domain_gradient(p),mix(far.w,near.y,k));
}
fn caustic_bed(p:vec2f)->f32{return optics_bed(sandTex,farGround,smp,p);}
`,
    bindings:{farGround,farCarrier:this.farCarrier},
    prepare:(encoder,centre,extent,seaLevel,profiler)=>this.prepare(encoder,centre,extent,seaLevel,farGround,profiler)
  };
  this.level={
    worldField:true,
    code:scene+wave+BASE+`
@group(0) @binding(24) var oceanMove: texture_2d_array<f32>;
@group(0) @binding(25) var oceanSmp: sampler;
@group(0) @binding(26) var farGround: texture_2d<f32>;
@group(0) @binding(27) var<uniform> U: SwellParams;
@group(0) @binding(28) var farCarrier: texture_2d<f32>;
`+world.waves.wgsl+`
fn under_nearWeight(p:vec2f)->f32{return domain_mask(p);}
fn under_worldBed(p:vec2f)->f32{return optics_bed(heights,farGround,smp,p);}
fn under_column(p:vec2f,water:vec2f)->vec2f{
 let k=domain_mask(p);
 if(k>=1.0){return sample_smooth(surf,smp,domain_uv(p)).xy;}
 let farEta=F.seaLevel+sea_at(p,0.004).height;
 let far=vec2f(farEta,farEta-optics_farBed(farGround,smp,p));
 if(k<=0.0){return far;}
 return mix(far,sample_smooth(surf,smp,domain_uv(p)).xy,k);
}
fn under_level(p:vec2f,water:vec2f)->f32{
 // Invert the SAME sideways FFT shift as water_vertex; evaluate the macro height at the
 // inverse position too, not the clamped edge of the SWE square.
 let w=under_column(p,water);
 let keep=ocean_attenuation(w.y,0.0,1.0);
 let k=smoothstep(0.35,1.0,w.y);
 var q=p;
 for(var i=0;i<2;i++){q=p-ocean_displace(oceanMove,oceanSmp,q,0.004,keep).xz*k;}
 let a=under_column(q,water);
 let level=a.x+ocean_displace(oceanMove,oceanSmp,q,0.004,keep).y;
 return level;
}
fn under_lightColumn(p:vec2f,water:vec2f)->vec2f{
 let k=domain_mask(p);
 if(k>=1.0){return water;}
 let far=textureSampleLevel(farCarrier,smp,(p-F.caustic.xy)/F.causticExtent+0.5,0.0);
 return mix(vec2f(far.x,far.w),water,k);
}
// Motes are optical particles in a small camera-local box, not an additional fluid model.
// Coarse cached wave phase within its footprint, the measured true local water height outside.
fn under_particleColumn(p:vec2f,water:vec2f,fallback:vec2f)->vec2f{
 let k=domain_mask(p);
 if(k>=1.0){return water;}
 let uv=(p-F.caustic.xy)/F.causticExtent+0.5;
 let c=textureSampleLevel(farCarrier,smp,uv,0.0);
 let edge=1.0-smoothstep(0.42,0.49,max(abs(uv.x-0.5),abs(uv.y-0.5)));
 let eta=mix(fallback.x,c.x,edge);
 let depth=eta-optics_farBed(farGround,smp,p);
 return mix(vec2f(eta,depth),water,k);
}
`,
    bindings:{oceanMove:world.waves.displacement.createView({dimension:'2d-array'}),oceanSmp:world.waves.sampler,farGround,U:this.swell,farCarrier:this.farCarrier}
  };
 }
 update():void{this.world.swell.stage(33,this.world.time,this.world.water.swellGain);}
 private prepare(encoder:GPUCommandEncoder,centre:readonly[number,number],extent:number,seaLevel:number,farGround:GPUTexture,profiler?:Profiler):void{
  if(Math.max(Math.abs(centre[0]),Math.abs(centre[1]))+extent*0.5<33.0)return;
  this.cacheParams.set({centre:[...centre],extent,seaLevel}).flush();
  const p=encoder.beginComputePass({label:'island.optics.carrier',...profiler?.pass('island.optics.carrier')});
  this.cacheKernel.dispatch(p,this.cacheKernel.group({U:this.swell,C:this.cacheParams,farGround,smp:this.sampler,output:this.farCarrier}),LOCAL,LOCAL);
  p.end();
 }
}
