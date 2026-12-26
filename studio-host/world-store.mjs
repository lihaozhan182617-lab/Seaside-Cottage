// Main-process-only durable store. A and B commit independently, manifest renamed last.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {CHUNK,MAX,MAX_MANIFEST,SCHEMA,WORLD_KEY,HEX,makeLayout,validateMeta,validateSlot,range,validId} from './world-layout.mjs';
const hash=()=>createHash('sha256'), digest=x=>hash().update(x).digest('hex');
const token=()=>randomUUID().replaceAll('-','');
const exists=async p=>{try{await fs.lstat(p);return true}catch(e){if(e.code==='ENOENT')return false;throw e}};
async function regular(p,size){
 const st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||size!==undefined&&st.size!==size)throw Error('档案不是预期普通文件或大小不符');return st;
}
async function dir(p){
 try{await fs.mkdir(p,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
 const st=await fs.lstat(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error('存档目录不是普通目录');
}
async function writeAll(f,b,pos){for(let n=0;n<b.byteLength;){const {bytesWritten}=await f.write(b,n,b.byteLength-n,pos+n);if(!bytesWritten)throw Error('存档写入未完成');n+=bytesWritten}}
async function readAll(f,n,pos){const b=Buffer.allocUnsafe(n);for(let i=0;i<n;){const {bytesRead}=await f.read(b,i,n-i,pos+i);if(!bytesRead)throw Error('存档内容不完整');i+=bytesRead}return b}
async function syncDir(d){let f;try{f=await fs.open(d,'r');await f.sync()}catch(e){if(process.platform!=='win32'||!['EPERM','EISDIR','EACCES','EINVAL','EBADF'].includes(e.code))throw e}finally{await f?.close()}}
async function writeJson(p,m){const f=await fs.open(p,'wx',0o600);try{await writeAll(f,Buffer.from(JSON.stringify(m)),0);await f.sync()}finally{await f.close()}}
const manifestDigest=m=>digest(JSON.stringify([m.schema,m.worldKey,m.slot,m.bank,m.generation,m.committedAt,m.bytes,m.metaSha256,m.parts]));
async function verifyFile(f,parts){for(const p of parts){const h=hash();for(let n=0;n<p.bytes;n+=CHUNK)h.update(await readAll(f,Math.min(CHUNK,p.bytes-n),p.offset+n));if(h.digest('hex')!==p.sha256)throw Error('存档数据校验失败: '+p.id)}}
export class WorldStore{
 // Non-default layout is only used by isolated CPU fixtures, never by IPC.
 constructor(root,{layout=makeLayout,key=WORLD_KEY,checkMeta=validateMeta}={}){
  if(!path.isAbsolute(root))throw Error('Host storage root must be absolute');
  this.root=path.resolve(root);this.layout=layout;this.key=key;this.checkMeta=checkMeta;this.queue=Promise.resolve();this.w=null;this.r=null;this.ready=this.init();
 }
 async init(){const parent=path.dirname(this.root);await dir(parent);await dir(this.root);this.real=await fs.realpath(this.root);this.base=await fs.realpath(parent);if(path.dirname(this.real)!==this.base)throw Error('存档根目录异常')}
 task(fn){const p=this.queue.then(fn);this.queue=p.catch(()=>{});return p}
 async slot(slot){
  validateSlot(slot);await this.ready;if(await fs.realpath(this.root)!==this.real)throw Error('存档目录已变化');
  const d=path.join(this.root,'slot-'+slot);await dir(d);if(path.dirname(await fs.realpath(d))!==this.real)throw Error('槽位目录异常');return d;
 }
 async inspect(d,slot,g){
  const j=path.join(d,g+'.json'),b=path.join(d,g+'.bin');const st=await regular(j);if(st.size>MAX_MANIFEST)throw Error('存档清单过大');
  const m=JSON.parse(await fs.readFile(j,'utf8'));
  if(!m||m.schema!==SCHEMA||m.worldKey!==this.key||m.slot!==slot||m.bank!==g||!Number.isSafeInteger(m.generation)||m.generation<1||typeof m.committedAt!=='string'||!Number.isFinite(Date.parse(m.committedAt))||!Array.isArray(m.parts)||!HEX.test(m.metaSha256)||!HEX.test(m.manifestSha256)||digest(JSON.stringify(m.meta))!==m.metaSha256||manifestDigest(m)!==m.manifestSha256)throw Error('世界或清单摘要不匹配');
  const meta=this.checkMeta(m.meta,this.key),l=this.layout(meta.quality);
  if(m.bytes!==l.bytes||m.bytes>MAX||m.parts.length!==l.parts.length)throw Error('GPU 存档布局不匹配');
  for(let i=0;i<l.parts.length;i++){const p=m.parts[i],a=l.parts[i];if(!p||p.id!==a.id||p.offset!==a.offset||p.bytes!==a.bytes||!HEX.test(p.sha256))throw Error('存档段清单无效')}
  await regular(b,l.bytes);const f=await fs.open(b,'r');try{await verifyFile(f,m.parts)}finally{await f.close()}return {g,m,b};
 }
 async status(d,slot){
  let invalid=0;const good=[];for(const g of ['A','B']){
   if(!await exists(path.join(d,g+'.json'))&&!await exists(path.join(d,g+'.bin')))continue;
   try{good.push(await this.inspect(d,slot,g))}catch{invalid++}
  }
  return {invalid,good:good.sort((a,b)=>b.m.generation-a.m.generation)};
 }
 assertIdle(){if(this.w||this.r)throw Error('已有存档或读取操作正在进行')}
 async begin(slot,raw){return this.task(async()=>{
  this.assertIdle();const meta=this.checkMeta(raw,this.key),l=this.layout(meta.quality),d=await this.slot(slot),{invalid,good}=await this.status(d,slot);
  if(!good.length&&invalid)throw Error('该槽位没有可验证的存档；损坏资料已保留，请改用其他槽位');
  // Clean only our unfinished staging files; never remove a committed or damaged bank.
  for(const f of await fs.readdir(d))if(/^[AB]\.[a-f0-9]{32}\.(?:bin|json)\.tmp$/.test(f)){const tmp=path.join(d,f);await regular(tmp);await fs.unlink(tmp)}
  if(typeof fs.statfs==='function'){const v=await fs.statfs(d);if(v.bavail*v.bsize<l.bytes+MAX_MANIFEST)throw Error('磁盘空间不足，现有存档未修改')}
  const g=good[0]?.g==='A'?'B':'A',generation=(good[0]?.m.generation??0)+1;if(!Number.isSafeInteger(generation))throw Error('存档代数超限');
  const id=token(),tmp=path.join(d,g+'.'+id+'.bin.tmp'),jtmp=path.join(d,g+'.'+id+'.json.tmp'),file=await fs.open(tmp,'wx',0o600);
  this.w={id,slot,d,g,generation,meta,l,tmp,jtmp,file,i:0,off:0,h:hash(),parts:[]};return {id,layout:l,warning:invalid?'已恢复可用的一代，提交后替换损坏的一代':null};
 })}
 async push(id,part,off,data){return this.task(async()=>{
  const s=this.w;if(!validId(id)||!s||s.id!==id||!(data instanceof Uint8Array||data instanceof ArrayBuffer))throw Error('写入令牌或数据无效');
  const b=data instanceof ArrayBuffer?Buffer.from(data):Buffer.from(data.buffer,data.byteOffset,data.byteLength),p=s.l.parts[s.i];
  if(!p||p.id!==part||off!==s.off||b.length<1||b.length>CHUNK||s.off+b.length>p.bytes)throw Error('存档分块次序或长度无效');
  await writeAll(s.file,b,p.offset+off);s.h.update(b);s.off+=b.length;
  if(s.off===p.bytes){s.parts.push({id:p.id,offset:p.offset,bytes:p.bytes,sha256:s.h.digest('hex')});s.h=hash();s.i++;s.off=0}
  return true;
 })}
 async commit(id){return this.task(async()=>{
  const s=this.w;if(!s||s.id!==id||s.i!==s.l.parts.length||s.off)throw Error('存档尚不完整');
  try{
   await s.file.sync();await s.file.close();s.file=null;
   await regular(s.tmp,s.l.bytes);const f=await fs.open(s.tmp,'r');try{await verifyFile(f,s.parts)}finally{await f.close()}
   const m={schema:SCHEMA,worldKey:this.key,slot:s.slot,bank:s.g,generation:s.generation,committedAt:new Date().toISOString(),bytes:s.l.bytes,meta:s.meta,metaSha256:digest(JSON.stringify(s.meta)),parts:s.parts};
   m.manifestSha256=manifestDigest(m);await writeJson(s.jtmp,m);
   const b=path.join(s.d,s.g+'.bin'),j=path.join(s.d,s.g+'.json');for(const dst of [b,j])if(await exists(dst))await regular(dst);
   await fs.rename(s.tmp,b);await syncDir(s.d);await fs.rename(s.jtmp,j);await syncDir(s.d);
   const checked=await this.inspect(s.d,s.slot,s.g);return {generation:checked.m.generation,bytes:checked.m.bytes,committedAt:checked.m.committedAt};
  }finally{await this.endWrite(s)}
 })}
 async endWrite(s){this.w=null;if(s.file)await s.file.close().catch(()=>{});for(const f of [s.tmp,s.jtmp])await fs.unlink(f).catch(()=>{})}
 async abort(id){return this.task(async()=>{if(!this.w||this.w.id!==id)return false;await this.endWrite(this.w);return true})}
 async list(slot){return this.task(async()=>{const {good,invalid}=await this.status(await this.slot(slot),slot),m=good[0]?.m;return {available:!!m,invalid,generation:m?.generation??0,quality:m?.meta.quality??null,time:m?.meta.time??null,committedAt:m?.committedAt??null}})}
 async open(slot){return this.task(async()=>{
  this.assertIdle();const {good,invalid}=await this.status(await this.slot(slot),slot);if(!good.length)throw Error(invalid?'该槽位没有通过校验的存档；原文件未改动':'空存档槽');
  const {m,b}=good[0],id=token(),file=await fs.open(b,'r'),layout=this.layout(m.meta.quality);
  this.r={id,m,file,parts:new Map(layout.parts.map(p=>[p.id,p]))};
  return {id,layout,meta:m.meta,generation:m.generation,warning:invalid?'另一个存档代损坏，已恢复有效的一代':null};
 })}
 async pull(id,part,off,size){return this.task(async()=>{
  const s=this.r;if(!validId(id)||!s||s.id!==id)throw Error('读取令牌无效');
  const p=s.parts.get(part),n=range(p,off,size),data=await readAll(s.file,n,p.offset+off);
  return new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice();
 })}
 async close(id){return this.task(async()=>{if(!this.r||this.r.id!==id)return false;const r=this.r;this.r=null;await r.file.close();return true})}
 async dispose(){return this.task(async()=>{if(this.w)await this.endWrite(this.w);if(this.r){const r=this.r;this.r=null;await r.file.close()}})}
}

