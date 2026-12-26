/** Read-only test hook: uses the unchanged real WorldGpu canonical checkpoint stream.
 * No storage.begin/push/commit, no profile/user save, no GPU simulation step.
 * Every canonical <=4MiB block is SHA-256 hashed, then discarded. */
import type { App } from '../app/App.ts';
import { gpuBoundary, layoutGpu, prepareGpu, saveGpu } from '../world/WorldGpu.ts';

const hex=(v:ArrayBuffer)=>Array.from(new Uint8Array(v),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async(v:Uint8Array<ArrayBuffer>)=>hex(await crypto.subtle.digest('SHA-256',v));
const textHash=(v:unknown)=>hash(new TextEncoder().encode(JSON.stringify(v)));
export function installMatsynthTrialQa(app:App){
 if(!import.meta.env.DEV||location.protocol!=='http:'||location.hostname!=='127.0.0.1'||new URLSearchParams(location.search).get('matsynthQa')!=='1')return;
 let busy=false;
 const frozen=()=>Boolean((app as unknown as {frozen:boolean}).frozen);
 const gate=()=>{if(!frozen()||app.quality!=='high'||app.world.scene.id!=='island'||app.deviceLost||app.worldSaves?.busy)throw Error('Matsynth checkpoint needs frozen High isolated world');const boundary=gpuBoundary(app.world);if(boundary)throw Error(boundary)};
 async function checkpoint(){
  gate();if(busy)throw Error('One QA stream at a time');busy=true;
  try{
   const clock=app.world.time,started=performance.now(),layout=layoutGpu('high');
   if(layout.parts.length!==39||layout.bytes!==432760868)throw Error('Unexpected real checkpoint layout');
   // The original save preflight seals the final real water ledger, not a solver advance.
   const meta=await prepareGpu(app.world),metaSHA=await textHash(meta);
   const parts=layout.parts.map(p=>({id:p.id,bytes:p.bytes,offset:0,blocks:[] as {offset:number;bytes:number;sha256:string}[]}));
   const byId=new Map(parts.map(x=>[x.id,x]));let peakBlockBytes=0;
   const bytes=await saveGpu(app.world,'high',async(id,offset,chunk)=>{
    gate();if(app.world.time!==clock)throw Error('World clock changed during QA readback');
    const part=byId.get(id);if(!part||offset!==part.offset||chunk.byteLength>4*1024*1024||part.offset+chunk.length>part.bytes)throw Error('Unexpected canonical stream');
    part.blocks.push({offset,bytes:chunk.byteLength,sha256:await hash(chunk)});
    part.offset+=chunk.byteLength;peakBlockBytes=Math.max(peakBlockBytes,chunk.byteLength);
   });
   if(bytes!==layout.bytes||parts.some(p=>p.offset!==p.bytes)||app.world.time!==clock)throw Error('Incomplete real checkpoint');
   const receipt=await Promise.all(parts.map(async ({id,bytes,blocks})=>({id,bytes,blocks,receiptSHA256:await textHash(blocks)})));
   return {clock,bytes,parts:receipt,metaSHA,peakBlockBytes,ms:performance.now()-started,method:'Actual saveGpu canonical stream and GPU payload validator; SHA256 for each ordered <=4MiB block (not raw full-part SHA). No persistent storage, readback only.'};
  }finally{busy=false;}
 }
 Object.defineProperty(window,'__matsynthTrialQa',{value:Object.freeze({boundary:()=>gpuBoundary(app.world),checkpoint}),configurable:false,writable:false});
}
