import {tr} from '../ui/locale.ts';
/**
 * Real Swash checkpoint stream. Physical sand sides are saved independently (tile skipping preserves history);
 * water writes the full opposite side, so its logical read is sufficient and restored to BOTH GPU allocations.
 * Blob/IPC chunks are canonical packed bytes, never GPU row-padding. One reusable <=4 MiB staging buffer.
 */
import type { QualityName } from '../app/quality.ts';
import type { PingPong } from '../gpu/textures.ts';
import type { World } from '../sim/World.ts';
import { CHUNK, makeLayout } from '../../studio-host/world-layout.mjs';
import { GpuPayloadValidator,validateGpuMeta,type GpuPart } from './WorldGpuValidation.ts';
import type { GpuSnapshotMeta } from './WorldGpuTypes.ts';
export {makeLayout as layoutGpu,validateGpuMeta};
export type {GpuSnapshotMeta};

export type GpuSend=(id:string,partOffset:number,bytes:Uint8Array<ArrayBuffer>)=>Promise<unknown>;
export type GpuPull=(id:string,partOffset:number,maxBytes:number)=>Promise<ArrayBuffer|Uint8Array>;
export type GpuProgress=(done:number,total:number,phase:'save'|'verify'|'upload')=>void;
const noop=()=>{};
const BPP:Record<string,number>={r32float:4,rg32float:8,rgba16float:8,rgba32float:16};
const align256=(n:number)=>Math.ceil(n/256)*256;
type Resource={buf:GPUBuffer}|{tex:GPUTexture;mip:number;pair?:PingPong};
function bindings(world:World,parts:readonly GpuPart[]):Map<string,Resource>{
  const s=world.sand.worldResources(),d=world.sand.detail.worldResources(),w=world.water.worldResources(),map=new Map<string,Resource>();
  const tex=(id:string,t:GPUTexture,mip=0,pair?:PingPong)=>map.set(id,{tex:t,mip,pair});
  const buf=(id:string,b:GPUBuffer)=>map.set(id,{buf:b});
  for(const k of ['height','state','ground'] as const){tex('sand.'+k+'.a',s[k].a);tex('sand.'+k+'.b',s[k].b);}
  for(const k of ['seepage','hidden'] as const)tex('sand.'+k,s[k]);
  for(const k of ['tileFlags','tileHidden'] as const)buf('sand.'+k,s[k]);
  for(let i=0;i<2;i++)buf('sand.excess.'+i,s.excess[i]);
  for(let i=0;i<4;i++)tex('detail.texture.m'+i,d.texture,i);
  for(const k of ['tileState','tileMarks','bank','bankPages','bankOwner','bankHead'] as const)buf('detail.'+k,d[k]);
  for(const k of ['state','foam','drift','damp','load','zones','rollers'] as const)tex('water.'+k,w[k].read,0,w[k]);
  for(let i=0;i<6;i++)tex('water.surface.m'+i,w.surface,i);
  for(const k of ['flow','slope','raft'] as const)tex('water.'+k,w[k]);
  buf('water.ledger',w.ledger);
  if(parts.length!==39||map.size!==39)throw Error('World GPU layout must contain 39 distinct state segments');
  for(const p of parts){
    const r=map.get(p.id);let ok=false;
    if(r&&'buf' in r){const b=r.buf;ok=p.format==='buffer'&&b.size===p.bytes&&!!(b.usage&GPUBufferUsage.COPY_SRC)&&!!(b.usage&GPUBufferUsage.COPY_DST);}
    else if(r){
      const targets=r.pair?[r.pair.a,r.pair.b]:[r.tex],m=r.mip;
      ok=p.mip===m&&p.bytes===p.width!*p.height!*BPP[p.format]&&targets.every(t=>t.format===p.format&&t.dimension==='2d'&&t.depthOrArrayLayers===1&&t.sampleCount===1&&
        m<t.mipLevelCount&&Math.max(1,t.width>>m)===p.width&&Math.max(1,t.height>>m)===p.height&&!!(t.usage&GPUTextureUsage.COPY_SRC)&&!!(t.usage&GPUTextureUsage.COPY_DST));
    }
    if(!ok)throw Error('World GPU grid/resource mismatch: '+p.id);
  }
  return map;
}

export function gpuBoundary(world:World):string|null{
  if(world.scene.id!=='island')return tr("只支持海岛世界","Only island worlds are supported.");
  const state=world.water.worldBoundary;
  if(state==='initializing')return tr("水体尚未完成初始化","Water initialization is incomplete.");
  if(state==='sources')return tr("取水或倒水尚待求解器结算","Water scooping or pouring is still pending in the solver.");
  if(state==='impulses')return tr("水面冲量尚未提交","Water-surface impulses are not yet committed.");
  if(world.sand.pendingWorldOperations)return tr("沙地工具或脚印尚未提交","Sand tool actions or footprints are not yet committed.");
  return null;
}
async function guarded<T>(device:GPUDevice,work:()=>Promise<T>):Promise<T>{
  const kinds:GPUErrorFilter[]=['out-of-memory','internal','validation'];for(const k of kinds)device.pushErrorScope(k);
  let value!:T,failed=false,detail:unknown;
  try{value=await work();}catch(e){failed=true;detail=e;}
  for(let i=0;i<kinds.length;i++){
    try{const e=await device.popErrorScope();if(e&&!failed){failed=true;detail=Error('GPU checkpoint: '+e.message);}}
    catch(e){if(!failed){failed=true;detail=e;}}
  }
  if(failed)throw detail;return value;
}
const metadata=(w:World):GpuSnapshotMeta=>validateGpuMeta({schema:'r188-gpu-v1',ramp:w.ramp,sand:w.sand.captureWorld(),detail:w.sand.detail.captureWorld(),water:w.water.captureWorld()});
const staging=(d:GPUDevice,size:number)=>d.createBuffer({label:'checkpoint.read',size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
/** Caller has stopped input and simulation and holds that boundary through commit/abort. Settle pail/orb from this
 * final ledger BEFORE capturing their CPU state. Never call App.reset or do an artificial simulation step here. */
export async function prepareGpu(world:World):Promise<GpuSnapshotMeta>{
  const issue=gpuBoundary(world);if(issue)throw Error(issue);
  const device=world.device,raw=await guarded(device,async()=>{
    await device.queue.onSubmittedWorkDone();const dst=staging(device,32);
    try{const e=device.createCommandEncoder({label:'checkpoint.seal-ledger'});e.copyBufferToBuffer(world.water.worldResources().ledger,0,dst,0,32);device.queue.submit([e.finish()]);
      await dst.mapAsync(GPUMapMode.READ);return dst.getMappedRange().slice(0);
    }finally{if(dst.mapState==='mapped')dst.unmap();dst.destroy();}
  });
  world.water.sealWorldLedger(raw);return metadata(world);
}
/** Reads a tight stream from arbitrary square textures including short last mips whose GPU row pitch needs padding. */
async function *readPart(device:GPUDevice,stage:GPUBuffer,p:GpuPart,r:Resource){
  if('buf' in r){
    for(let at=0;at<p.bytes;at+=CHUNK){const n=Math.min(CHUNK,p.bytes-at),e=device.createCommandEncoder();
      e.copyBufferToBuffer(r.buf,at,stage,0,n);device.queue.submit([e.finish()]);await stage.mapAsync(GPUMapMode.READ,0,n);
      let out:Uint8Array<ArrayBuffer>;try{out=new Uint8Array(stage.getMappedRange(0,n)).slice();}finally{stage.unmap();}yield out;
    }
    return;
  }
  const row=p.width!*BPP[p.format],pad=align256(row),maxRows=Math.floor(CHUNK/pad);
  if(maxRows<=0)throw Error('A texture row exceeds checkpoint budget');
  for(let y=0;y<p.height!;y+=maxRows){
    const count=Math.min(maxRows,p.height!-y),n=count*pad,e=device.createCommandEncoder();
    e.copyTextureToBuffer({texture:r.tex,mipLevel:r.mip,origin:[0,y,0]},{buffer:stage,bytesPerRow:pad,rowsPerImage:count},[p.width!,count,1]);
    device.queue.submit([e.finish()]);await stage.mapAsync(GPUMapMode.READ,0,n);
    let out:Uint8Array<ArrayBuffer>;
    try{const raw=new Uint8Array(stage.getMappedRange(0,n));
      if(row===pad)out=raw.slice();else{out=new Uint8Array(row*count);for(let i=0;i<count;i++)out.set(raw.subarray(i*pad,i*pad+row),i*row);}
    }finally{stage.unmap();}
    yield out;
  }
}
/** IPC/IDB use fixed 4MiB blocks even where a staged texture row ends earlier. */
async function *canonical(parts:AsyncIterable<Uint8Array<ArrayBuffer>>,length:number){
  let total=0,used=0,block:Uint8Array<ArrayBuffer>|null=null;
  for await(const bytes of parts){
    let k=0;
    while(k<bytes.length){
      const want=Math.min(CHUNK,length-total);if(want<=0)throw Error('GPU part overflow');
      if(used===0&&k===0&&bytes.length===want){total+=want;k+=want;yield bytes;continue;}
      block??=new Uint8Array(want);const n=Math.min(want-used,bytes.length-k);
      block.set(bytes.subarray(k,k+n),used);used+=n;k+=n;
      if(used===want){const full=block;used=0;block=null;total+=want;yield full;}
    }
  }
  if(total!==length||used)throw Error('Truncated GPU checkpoint');
}
export async function saveGpu(world:World,quality:QualityName,send:GpuSend,progress:GpuProgress=noop):Promise<number>{
  const issue=gpuBoundary(world);if(issue)throw Error(issue);
  const layout=makeLayout(quality),resources=bindings(world,layout.parts),validator=new GpuPayloadValidator(metadata(world));
  const device=world.device;let total=0;
  await guarded(device,async()=>{
    await device.queue.onSubmittedWorkDone();const stage=staging(device,CHUNK);
    try{for(const p of layout.parts){
      let pos=0;for await(const bytes of canonical(readPart(device,stage,p,resources.get(p.id)!),p.bytes)){
        validator.feed(p,pos,bytes);await send(p.id,pos,bytes);pos+=bytes.length;total+=bytes.length;progress(total,layout.bytes,'save');
      }
    }validator.finish();}finally{if(stage.mapState==='mapped')stage.unmap();stage.destroy();}
  });
  return total;
}

const owned=(raw:ArrayBuffer|Uint8Array):Uint8Array<ArrayBuffer>=>{
  if(raw instanceof ArrayBuffer)return new Uint8Array(raw);
  if(ArrayBuffer.isView(raw)&&raw.BYTES_PER_ELEMENT===1){
    if(raw.buffer instanceof ArrayBuffer&&!(raw.byteOffset&3))return new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);
    return new Uint8Array(raw);
  }throw Error('Non-binary GPU checkpoint chunk');
};
async function getBlock(pull:GpuPull,p:GpuPart,at:number,size:number):Promise<Uint8Array<ArrayBuffer>>{
  let got=0,whole:Uint8Array<ArrayBuffer>|null=null;
  do{const part=owned(await pull(p.id,at+got,size-got));
    if(!part.length||part.length>size-got)throw Error('Short or out-of-bounds snapshot segment '+p.id);
    if(!got&&part.length===size)return part;
    whole??=new Uint8Array(size);whole.set(part,got);got+=part.length;
  }while(got<size);return whole!;
}
const sha=(b:Uint8Array<ArrayBuffer>)=>crypto.subtle.digest('SHA-256',b).then(d=>new Uint8Array(d));
const equal=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
async function scan(quality:QualityName,meta:unknown,pull:GpuPull,progress:GpuProgress,receipts?:Uint8Array[]){
  const layout=makeLayout(quality),validator=new GpuPayloadValidator(validateGpuMeta(meta));let total=0;
  for(const p of layout.parts)for(let at=0;at<p.bytes;at+=CHUNK){
    const block=await getBlock(pull,p,at,Math.min(CHUNK,p.bytes-at));validator.feed(p,at,block);if(receipts)receipts.push(await sha(block));
    total+=block.length;progress(total,layout.bytes,'verify');
  }
  validator.finish();return total;
}
/** Standalone validation does not need a device, including import from a different browser origin. */
export function verifyGpu(quality:QualityName,meta:unknown,pull:GpuPull,progress:GpuProgress=noop):Promise<number>{
  return scan(quality,meta,pull,progress);
}
function writer(device:GPUDevice,p:GpuPart,r:Resource){
  let written=0,tail=new Uint8Array(0);const row=p.width?BPP[p.format]*p.width:0;
  return {push(bytes:Uint8Array<ArrayBuffer>){
    if('buf' in r){device.queue.writeBuffer(r.buf,written,bytes);written+=bytes.length;return;}
    let payload=bytes;
    if(tail.length){payload=new Uint8Array(tail.length+bytes.length);payload.set(tail);payload.set(bytes,tail.length);}
    const rows=Math.floor(payload.length/row),n=rows*row;
    if(rows){
      const targets=r.pair?[r.pair.a,r.pair.b]:[r.tex],pixels=payload.subarray(0,n);
      for(const texture of targets)device.queue.writeTexture({texture,mipLevel:r.mip,origin:[0,written/row,0]},pixels,{bytesPerRow:row,rowsPerImage:rows},[p.width!,rows,1]);
      written+=n;
    }tail=payload.slice(n);
  },end(){if(written!==p.bytes||tail.length)throw Error('Incomplete texture upload '+p.id);}};
}
export async function restoreGpu(world:World,quality:QualityName,meta:unknown,pull:GpuPull,progress:GpuProgress=noop,onMutate:()=>void=noop):Promise<number>{
  const safe=validateGpuMeta(meta),layout=makeLayout(quality),resources=bindings(world,layout.parts),receipts:Uint8Array[]=[];
  await scan(quality,safe,pull,progress,receipts);const device=world.device;let total=0,index=0,started=false;
  await guarded(device,async()=>{
    await device.queue.onSubmittedWorkDone();
    for(const p of layout.parts){
      const write=writer(device,p,resources.get(p.id)!);
      for(let at=0;at<p.bytes;at+=CHUNK){
        const b=await getBlock(pull,p,at,Math.min(CHUNK,p.bytes-at));
        // Detect changed generation/bytes between the value-validation pass and upload. Do not resume a partial load.
        if(!equal(receipts[index++],await sha(b)))throw Error('Checkpoint changed while restoring '+p.id);
        if(!started){onMutate();started=true;}
        write.push(b);total+=b.length;progress(total,layout.bytes,'upload');
      }write.end();
      // Limit the upload staging retained by Dawn to one segment; never queue a second full world in memory.
      await device.queue.onSubmittedWorkDone();
    }
    world.water.restoreWorld(safe.water);world.sand.restoreWorld(safe.sand);world.sand.detail.restoreWorld(safe.detail);world.solids.invalidateWorld();world.ramp=safe.ramp;
    await device.queue.onSubmittedWorkDone();
  });
  return total;
}
