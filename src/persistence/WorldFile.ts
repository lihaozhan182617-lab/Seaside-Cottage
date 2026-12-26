import {tr} from '../ui/locale.ts';
import { worldStorage as store, CHUNK } from './worldStorage.ts';
import { layoutGpu, verifyGpu } from '../world/WorldGpu.ts';
type Slot='1'|'2'|'3';
type P=(done:number,total:number,phase?:string)=>void;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),signature=enc.encode('R188.ISLAND.SAVE');
const prefix=16+4+32,MAX_META=2*1024*1024;
const owned=(v:Uint8Array)=>new Uint8Array(v);
async function digest(v:Uint8Array){return new Uint8Array(await crypto.subtle.digest('SHA-256',owned(v).buffer))}
const same=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const read=(f:Blob,off:number,n:number)=>f.slice(off,off+n).arrayBuffer().then(b=>new Uint8Array(b));
function directory(parts:ReadonlyArray<{id:string,bytes:number}>,start:number){
 const entries=parts.map(p=>{const offset=start;start+=p.bytes+32*Math.ceil(p.bytes/CHUNK);return {...p,offset}});
 return {entries,end:start};
}
export async function exportWorldFile(slot:Slot,handle:any,progress:P,check:()=>void){
 const rd=await store.open(slot);let stream:any=null,objectURL:string|undefined,dir:FileSystemDirectoryHandle|undefined,tmp:string|undefined,spool:FileSystemFileHandle|undefined;
 try{
  if(!handle){
    if(typeof navigator.storage?.getDirectory!=='function')throw Error(tr("此浏览器不支持大型存档的流式导出。请在支持本地文件保存的桌面浏览器使用同一来源；不会把整个存档塞进内存。","This browser cannot stream large save files. Use a desktop browser with local file saving on the same origin; the full save will not be loaded into memory."));
    dir=await navigator.storage.getDirectory();tmp='r188-export-'+crypto.randomUUID()+'.tmp';spool=await dir.getFileHandle(tmp,{create:true});handle=spool;
  }
  stream=await handle.createWritable();const write=async(v:Uint8Array)=>{check();await stream.write(v)};
  const meta=enc.encode(JSON.stringify(rd.meta));if(meta.length>MAX_META)throw Error(tr("存档目录过大","Save manifest is too large."));
  const pre=new Uint8Array(prefix);pre.set(signature);new DataView(pre.buffer).setUint32(16,meta.length,true);pre.set(await digest(meta),20);await write(pre);await write(meta);
  const {parts,bytes}=layoutGpu(rd.meta.quality);let n=0;
  for(const p of parts)for(let i=0;i<p.bytes;i+=CHUNK){
   const b=await store.pull(rd.id,p.id,i,Math.min(CHUNK,p.bytes-i));if(b.length!==Math.min(CHUNK,p.bytes-i))throw Error(tr("存档段不完整","Save segment is incomplete."));
   await write(await digest(b));await write(b);progress(n+=b.length,bytes,'export');
  }
  check();await stream.close();stream=null;if(spool){
   objectURL=URL.createObjectURL(await spool.getFile());const a=document.createElement('a');
   a.download=tr("R188-世界-","R188-world-")+slot+'.r188world';a.href=objectURL;a.click();
  }
  return {generation:rd.generation,bytes,fileBytes:directory(parts,prefix+meta.length).end};
 }catch(e){if(stream)await stream.abort().catch(()=>{});throw e}finally{if(objectURL){const u=objectURL,d=dir,n=tmp;setTimeout(()=>{URL.revokeObjectURL(u);if(d&&n)void d.removeEntry(n).catch(()=>{})},300000)}else if(dir&&tmp){await dir.removeEntry(tmp).catch(()=>{})}await store.close(rd.id).catch(()=>{})}
}
export async function importWorldFile(slot:Slot,file:Blob,validate:(m:any)=>void,progress:P,check:()=>void,seal:()=>void){
 if(file.size<prefix||file.size>650*1024*1024)throw Error(tr("请选择大小有效的 .r188world 文件","Choose a .r188world file of a valid size."));
 const pre=await read(file,0,prefix);if(!same(pre.subarray(0,16),signature))throw Error(tr("文件不是 R188 世界档","This file is not an R188 world save."));
 const len=new DataView(pre.buffer).getUint32(16,true);if(len<2||len>MAX_META||prefix+len>file.size)throw Error(tr("文件头长度损坏","File header length is corrupt."));
 const raw=await read(file,prefix,len);if(!same(await digest(raw),pre.subarray(20)))throw Error(tr("世界档目录摘要不一致","World-save manifest checksum mismatch."));
 const m=JSON.parse(dec.decode(raw));validate(m);const layout=layoutGpu(m.quality),map=directory(layout.parts,prefix+len);
 if(map.end!==file.size)throw Error(tr("文件不完整或有多余数据","File is incomplete or contains extra data."));
 const parts=new Map(map.entries.map(p=>[p.id,p]));
 const pull=async(id:string,offset:number,size:number)=>{
  check();const p=parts.get(id);if(!p||offset<0||size<=0||size>CHUNK||offset+size>p.bytes)throw Error(tr("世界段边界无效","Invalid world segment boundaries."));
  let at=offset,out=0;const ret=new Uint8Array(size);
  while(out<size){const block=Math.floor(at/CHUNK),pos=at%CHUNK,n=Math.min(size-out,CHUNK-pos);
   ret.set(await read(file,p.offset+block*(CHUNK+32)+32+pos,n),out);out+=n;at+=n;
  }return ret;
 };
 let done=0;for(const p of map.entries)for(let i=0;i<p.bytes;i+=CHUNK){
  check();const disk=p.offset+Math.floor(i/CHUNK)*(CHUNK+32),n=Math.min(CHUNK,p.bytes-i);
  const b=await read(file,disk+32,n);if(!same(await digest(b),await read(file,disk,32)))throw Error(tr("世界数据损坏：","Corrupt world data:")+p.id);
  progress(done+=n,layout.bytes,'verify-file');
 }
 check();await verifyGpu(m.quality,m.gpu,pull,progress);
 const tx=await store.begin(slot,m);try{
  done=0;for(const p of map.entries)for(let i=0;i<p.bytes;i+=CHUNK){check();const b=await pull(p.id,i,Math.min(CHUNK,p.bytes-i));await store.push(tx.id,p.id,i,b);progress(done+=b.length,layout.bytes,'import')}
  check();seal();return await store.commit(tx.id);
 }catch(e){await store.abort(tx.id).catch(()=>{});throw e}
}
