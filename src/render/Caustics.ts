/**
 * Caustics by projecting the water surface onto the bed. A grid over the water
 * is refracted along the sun and rasterised additively; the brightness is the
 * ratio of surface area to lit area, so light energy is conserved and crossing
 * sheets add up.
 *
 * The map is stored in the plane y = 0, sheared along the mean refracted sun
 * direction: a receiver at P looks up  P.xz - shear * P.y  (see `wgsl`).
 */
import { DOMAIN, WORLD_WGSL } from '../app/contracts.ts';
import { compileModule, toBinding, type Resource } from '../gpu/kernel.ts';
import type { Profiler } from '../gpu/profiler.ts';
import { UniformStruct } from '../gpu/struct.ts';
import { makeTexture, type PingPong } from '../gpu/textures.ts';

export interface CausticField {
  /** Functions caustic_field(p)->level,slopeX,slopeZ,depth and caustic_bed(p)->actual Y. */
  code:string; bindings:Record<string,Resource>;
  prepare(encoder:GPUCommandEncoder,centre:readonly[number,number],extent:number,seaLevel:number,profiler?:Profiler):void;
}
export interface CausticInputs {
  surface: GPUTexture;
  /** Mean slope of the simulated water. */
  slope: GPUTexture;
  sandHeight: GPUTexture | PingPong;
  field?: CausticField;
  /** WGSL defining  fn caustic_ripple(xz: vec2f, depth: f32) -> vec2f  plus its bindings from @binding(8) on. */
  rippleCode: string;
  rippleBindings: Record<string, Resource>;
}

export class Caustics {
  readonly texture: GPUTexture;
  /** Window in metres around the camera that receives caustics. */
  extent = 26;
  readonly centre: [number, number] = [0, 0];
  /** Horizontal offset per metre of depth along the mean refracted sun ray. */
  readonly shear: [number, number] = [0, 0];
  private readonly params: UniformStruct<any>;
  private readonly pipeline: GPURenderPipeline;
  private readonly indexRow: GPUBuffer;
  private readonly indexFormat: GPUIndexFormat;
  private readonly groups = new Map<GPUTexture,GPUBindGroup>();
  private readonly shaderCode: string;
  private readonly sampler: GPUSampler;

  constructor(private readonly device: GPUDevice, readonly size: number, readonly grid: number, private readonly inputs: CausticInputs) {
    // One identical two-row lattice strip, instanced once per lattice row.
    // Primitive/overlap order, f32 vertex coordinates, exact optical path and R16F blend are unchanged.
    const pitch = grid + 1, wide = pitch * 2 > 65536;
    const index = wide ? new Uint32Array(grid * 6) : new Uint16Array(grid * 6);
    for (let x=0, i=0; x<grid; x++, i+=6) {
      index[i]=x; index[i+1]=pitch+x; index[i+2]=x+1;
      index[i+3]=x+1; index[i+4]=pitch+x; index[i+5]=pitch+x+1;
    }
    this.indexFormat=wide?'uint32':'uint16';
    this.indexRow=device.createBuffer({label:'caustics.indexed-row16',size:index.byteLength,usage:GPUBufferUsage.INDEX,mappedAtCreation:true});
    new Uint8Array(this.indexRow.getMappedRange()).set(new Uint8Array(index.buffer));this.indexRow.unmap();
    this.texture = makeTexture(device, { label: 'caustics', width: size, format: 'r16float', renderable: true, storage: false });
    this.params = new UniformStruct(device, 'CausticParams', {
      sun: 'vec3f', extent: 'f32', centre: 'vec2f', shear: 'vec2f', grid: 'u32', size: 'f32', seaLevel: 'f32', time: 'f32',
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const code = /* wgsl */ `${WORLD_WGSL}${this.params.wgsl}
@group(0) @binding(0) var<uniform> P: CausticParams;
@group(0) @binding(1) var surf: texture_2d<f32>;
@group(0) @binding(2) var slopeTex: texture_2d<f32>;
@group(0) @binding(3) var sandTex: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;
${inputs.rippleCode}
${inputs.field?.code ?? `fn caustic_field(p:vec2f)->vec4f{
 let uv=p/${DOMAIN}.0+0.5;
 let s=textureSampleLevel(surf,smp,uv,0.0).xy;
 return vec4f(s.x,textureSampleLevel(slopeTex,smp,uv,0.0).xy,s.y);
}
fn caustic_bed(p:vec2f)->f32{return textureSampleLevel(sandTex,smp,p/${DOMAIN}.0+0.5,0.0).x;}
`}
struct V { @builtin(position) pos: vec4f, @location(0) src: vec2f, @location(1) keep: f32 }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) row: u32) -> V {
  let pitch = P.grid + 1u;
  let coord = vec2u(vi % pitch, row + vi / pitch);
  let g = vec2f(coord) / f32(P.grid) - 0.5;
  let xz = P.centre + g * P.extent;
  let column=caustic_field(xz);
  let s=vec2f(column.x,column.w);
  let slope = column.yz + caustic_ripple(xz, s.y);
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let t = refract(-P.sun, n, 1.0 / 1.333);
  // Two fixed-point steps find the bed under the refracted ray.
  var depth = max(s.y, 0.0);
  var hit = xz;
  for (var i = 0; i < 2; i++) {
    hit = xz + t.xz / max(-t.y, 0.2) * depth;
    depth = max(s.x - caustic_bed(hit), 0.0);
  }
  hit = xz + t.xz / max(-t.y, 0.2) * depth;
  let c = hit - P.shear * (s.x - depth);
  let q = (c - P.centre) / P.extent * 2.0;
  return V(vec4f(q.x, -q.y, 0.5, 1.0), xz, smoothstep(0.0, 0.004, s.y));
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let a = dpdx(v.src);
  let b = dpdy(v.src);
  let texel = P.extent / P.size;
  let gain = abs(a.x * b.y - a.y * b.x) / (texel * texel);
  return vec4f(min(gain, 24.0) * clamp(v.keep,0.0,1.0), 0.0, 0.0, 1.0);
}`;
    const module = compileModule(device, 'caustics', code);
    this.pipeline = device.createRenderPipeline({
      label: 'caustics', layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'r16float', blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
    this.shaderCode=code;
  }

  /** The dynamic sand ping-pong may swap every frame: reuse whichever of the two actual beds is latest. */
  private group():GPUBindGroup {
    const inputs=this.inputs;
    const sand=inputs.sandHeight instanceof GPUTexture ? inputs.sandHeight : inputs.sandHeight.read;
    let group=this.groups.get(sand);
    if(!group){
      const res:Record<string,Resource>={P:this.params,surf:inputs.surface,slopeTex:inputs.slope,sandTex:sand,smp:this.sampler,...inputs.rippleBindings,...inputs.field?.bindings};
      const entries=[...this.shaderCode.matchAll(/@group\(0\)\s*@binding\((\d+)\)\s*var(?:<[^>]+>)?\s+(\w+)/g)].map(m=>({binding:+m[1],resource:toBinding(res[m[2]])}));
      group=this.device.createBindGroup({label:'caustics',layout:this.pipeline.getBindGroupLayout(0),entries});
      this.groups.set(sand,group);
    }
    return group;
  }

  encode(encoder: GPUCommandEncoder, sun: { x: number; y: number; z: number }, eye: { x: number; z: number }, time: number, seaLevel: number, profiler?: Profiler): void {
    // Snap to texels so the pattern does not crawl when the camera moves.
    const texel = this.extent / this.size;
    const half = this.inputs.field ? 320.0 : Math.max(0, DOMAIN / 2 - this.extent / 2);
    this.centre[0] = Math.round(Math.min(half, Math.max(-half, eye.x)) / texel) * texel;
    this.centre[1] = Math.round(Math.min(half, Math.max(-half, eye.z)) / texel) * texel;
    const eta = 1 / 1.333;
    const sinT = eta * Math.hypot(sun.x, sun.z);
    const cosT = Math.sqrt(1 - sinT * sinT);
    const h = Math.hypot(sun.x, sun.z) || 1;
    // Refracted ray travels away from the sun and down.
    this.shear[0] = (-sun.x / h) * (sinT / -cosT);
    this.shear[1] = (-sun.z / h) * (sinT / -cosT);
    this.params.set({ sun, extent: this.extent, centre: this.centre, shear: this.shear, grid: this.grid, size: this.size, seaLevel, time } as never).flush();
    this.inputs.field?.prepare(encoder,this.centre,this.extent,seaLevel,profiler);
    const pass = encoder.beginRenderPass({
      label: 'caustics', ...(profiler?.pass('caustics') as object),
      colorAttachments: [{ view: this.texture.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
    });
    pass.setPipeline(this.pipeline);
    if(sun.y>0.002){pass.setBindGroup(0, this.group());pass.setIndexBuffer(this.indexRow,this.indexFormat);pass.drawIndexed(this.grid * 6,this.grid);}
    pass.end();
  }

  /** WGSL: caustic_uv(position, shear, centre, extent) -> vec3f(uv, edge fade 0..1). */
  static readonly wgsl = /* wgsl */ `
fn caustic_uv(p: vec3f, shear: vec2f, centre: vec2f, extent: f32) -> vec3f {
  let q = (p.xz - shear * p.y - centre) / extent;
  let e = max(abs(q.x), abs(q.y));
  return vec3f(q + 0.5, 1.0 - smoothstep(0.40, 0.49, e));
}`;
}

