// Browser only. IndexedDB and Web Locks are both scoped to the exact origin (scheme/host/port).
// No network/OPFS/path/native bridge. Never stash a whole world in JS memory.
import {CHUNK,SCHEMA,WORLD_KEY,MAX_MANIFEST,HEX,validateSlot,validateMeta,makeLayout,range,validId} from '../../studio-host/world-layout.mjs';
const dbDefault='r188-island-world-v1';
const waitReq=req=>new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error||Error('IndexedDB 操作失败'))});
const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async v=>hex(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v));
const token=()=>crypto.randomUUID().replaceAll('-','');
const stamp=m=>JSON.stringify([m.schema,m.worldKey,m.slot,m.bank,m.tag,m.generation,m.committedAt,m.bytes,m.metaSha256,m.parts]);
const blockRange=(slot,tag)=>IDBKeyRange.bound([slot,tag],[slot,tag,[]]);
function tx(db,names,mode,fn){
 return new Promise((ok,no)=>{let t;
  try{t=db.transaction(names,mode,mode==='readwrite'?{durability:'strict'}:undefined);t.oncomplete=ok;t.onabort=()=>no(t.error||Error('存档事务已取消'));t.onerror=()=>{};fn(t)}catch(e){try{t?.abort()}catch{}no(e)}
 });
}
async function get(db,store,key){return waitReq(db.transaction(store).objectStore(store).get(key))}
async function put(db,store,key,value){await tx(db,store,'readwrite',t=>t.objectStore(store).put(value,key))}
export class BrowserWorldStore{
 // Injectable layout is used solely by direct CPU fixtures. The application always constructs the default.
 constructor({layout=makeLayout,name=dbDefault}={}){this.layout=layout;this.name=name;this.q=Promise.resolve();this.w=null;this.r=null;this.dbP=null;this.unlock=null}
 serial(fn){const p=this.q.then(fn);this.q=p.catch(()=>{});return p}
 db(){
  if(!globalThis.isSecureContext||!globalThis.indexedDB||!globalThis.navigator?.locks||!globalThis.crypto?.subtle||globalThis.top!==globalThis)throw Error('浏览器存档仅支持安全的独立页面（推荐本机固定地址）');
  if(!this.dbP)this.dbP=new Promise((ok,no)=>{const req=indexedDB.open(this.name,1);
   req.onupgradeneeded=()=>{for(const s of ['banks','blocks','staging'])req.result.createObjectStore(s)};
   req.onsuccess=()=>{const d=req.result;d.onversionchange=()=>{d.close();this.dbP=null};ok(d)};
   req.onerror=()=>{this.dbP=null;no(req.error||Error('无法打开浏览器存档库'))};
   req.onblocked=()=>{this.dbP=null;no(Error('请先关闭其他正在使用此存档的页面'))};
  });return this.dbP;
 }
 async lock(){
  if(this.unlock)throw Error('已有存档或读取操作正在进行');
  let entered,failed,release;const ready=new Promise((ok,no)=>{entered=ok;failed=no}),hold=new Promise(ok=>{release=ok});
  const done=navigator.locks.request('r188-world-v1:'+this.name,{mode:'exclusive',ifAvailable:true},async l=>{if(!l){failed(Error('另一个页面正在操作该世界存档'));return}entered();await hold});
  done.catch(failed);await ready;this.unlock=async()=>{this.unlock=null;release();await done};
 }
 async orphan(db,slot){
  const p=await get(db,'staging',slot);if(!p)return;
  const banks=await Promise.all(['A','B'].map(b=>get(db,'banks',[slot,b])));
  await tx(db,['staging','blocks'],'readwrite',t=>{if(validId(p.tag)&&!banks.some(b=>b?.tag===p.tag))t.objectStore('blocks').delete(blockRange(slot,p.tag));t.objectStore('staging').delete(slot)});
 }
 async inspect(db,slot,g,m){
  if(!m||m.schema!==SCHEMA||m.worldKey!==WORLD_KEY||m.slot!==slot||m.bank!==g||!validId(m.tag)||!Number.isSafeInteger(m.generation)||m.generation<1||typeof m.committedAt!=='string'||!Number.isFinite(Date.parse(m.committedAt))||!Array.isArray(m.parts)||!HEX.test(m.manifestSha256)||!HEX.test(m.metaSha256)||new TextEncoder().encode(JSON.stringify(m)).byteLength>MAX_MANIFEST)throw Error('浏览器存档清单无效');
  const meta=validateMeta(m.meta),l=this.layout(meta.quality);
  if(m.bytes!==l.bytes||m.parts.length!==l.parts.length||await digest(JSON.stringify(m.meta))!==m.metaSha256||await digest(stamp(m))!==m.manifestSha256)throw Error('浏览器存档摘要不匹配');
  for(let i=0;i<l.parts.length;i++){
   const p=l.parts[i],a=m.parts[i];if(!a||p.id!==a.id||p.offset!==a.offset||p.bytes!==a.bytes||!Array.isArray(a.hashes)||a.hashes.length!==Math.ceil(p.bytes/CHUNK))throw Error('浏览器存档段无效');
   for(let j=0;j<a.hashes.length;j++){
    const b=await get(db,'blocks',[slot,m.tag,i,j]);if(!(b instanceof ArrayBuffer)||b.byteLength!==Math.min(CHUNK,p.bytes-j*CHUNK)||!HEX.test(a.hashes[j])||await digest(b)!==a.hashes[j])throw Error('浏览器存档数据校验失败: '+p.id);
   }
  }
  return {g,m};
 }
 async status(db,slot){
  const good=[],banks={};let invalid=0;
  for(const g of ['A','B']){const m=await get(db,'banks',[slot,g]);banks[g]=m;if(m===undefined)continue;try{good.push(await this.inspect(db,slot,g,m))}catch{invalid++}}
  return {good:good.sort((a,b)=>b.m.generation-a.m.generation),invalid,banks};
 }
 list(slot){return this.serial(async()=>{
  validateSlot(slot);const db=await this.db(),own=!this.unlock;if(own)await this.lock();
  try{const {good,invalid}=await this.status(db,slot),m=good[0]?.m;return {available:!!m,invalid,generation:m?.generation??0,quality:m?.meta.quality??null,time:m?.meta.time??null,committedAt:m?.committedAt??null}}
  finally{if(own)await this.unlock()}
 })}
 begin(slot,raw){return this.serial(async()=>{
  validateSlot(slot);const meta=validateMeta(raw),l=this.layout(meta.quality),db=await this.db();await this.lock();
  try{
   await this.orphan(db,slot);const {good,invalid,banks}=await this.status(db,slot);
   if(!good.length&&invalid)throw Error('该槽位没有可验证的存档；损坏数据未改动');
   if(navigator.storage?.estimate){const {quota,usage}=await navigator.storage.estimate();if(typeof quota==='number'&&typeof usage==='number'&&quota-usage<l.bytes+MAX_MANIFEST)throw Error('浏览器可用空间不足，已有存档未改动')}
   const g=good[0]?.g==='A'?'B':'A',generation=(good[0]?.m.generation??0)+1;if(!Number.isSafeInteger(generation))throw Error('存档代数超限');
   const tag=token(),previous=banks[g]?.tag??null,current=good[0]?.m.tag??null;await put(db,'staging',slot,{tag});
   this.w={id:token(),tag,slot,g,generation,previous,current,db,l,meta,parts:[],i:0,off:0,buf:null,fill:0,block:0,hashes:[]};
   return {id:this.w.id,layout:l,warning:invalid?'提交后替换损坏的一代':null};
  }catch(e){await this.unlock();throw e}
 })}
 push(id,part,off,data){return this.serial(async()=>{
  const s=this.w;if(!s||s.id!==id||!(data instanceof Uint8Array||data instanceof ArrayBuffer))throw Error('写入令牌或类型无效');
  const b=data instanceof Uint8Array?data:new Uint8Array(data),p=s.l.parts[s.i];
  if(!p||p.id!==part||off!==s.off||b.byteLength<1||b.byteLength>CHUNK||b.byteLength>s.l.parts[s.i].bytes-s.off)throw Error('存档分块次序或大小无效');
  for(let n=0;n<b.length;){
   s.buf??=new Uint8Array(Math.min(CHUNK,p.bytes-s.block*CHUNK));const take=Math.min(b.length-n,s.buf.length-s.fill);s.buf.set(b.subarray(n,n+take),s.fill);s.fill+=take;s.off+=take;n+=take;
   if(s.fill===s.buf.length){const h=await digest(s.buf);await put(s.db,'blocks',[s.slot,s.tag,s.i,s.block],s.buf.buffer);s.hashes.push(h);s.block++;s.buf=null;s.fill=0}
  }
  if(s.off===p.bytes){s.parts.push({id:p.id,offset:p.offset,bytes:p.bytes,hashes:s.hashes});s.i++;s.off=0;s.block=0;s.hashes=[]}
  return true;
 })}
 async discard(s){
  try{await tx(s.db,['blocks','staging'],'readwrite',t=>{t.objectStore('blocks').delete(blockRange(s.slot,s.tag));t.objectStore('staging').delete(s.slot)})}
  finally{this.w=null;await this.unlock()}
 }
 commit(id){return this.serial(async()=>{
  const s=this.w;if(!s||s.id!==id||s.i!==s.l.parts.length||s.off)throw Error('存档尚不完整');
  try{
   const m={schema:SCHEMA,worldKey:WORLD_KEY,slot:s.slot,bank:s.g,tag:s.tag,generation:s.generation,committedAt:new Date().toISOString(),bytes:s.l.bytes,meta:s.meta,parts:s.parts,metaSha256:await digest(JSON.stringify(s.meta))};
   m.manifestSha256=await digest(stamp(m));await this.inspect(s.db,s.slot,s.g,m);
   // New bytes were staged separately. This is the only transaction that makes them visible.
   await tx(s.db,['banks','blocks','staging'],'readwrite',t=>{
    t.objectStore('banks').put(m,[s.slot,s.g]);if(validId(s.previous)&&s.previous!==s.current&&s.previous!==s.tag)t.objectStore('blocks').delete(blockRange(s.slot,s.previous));t.objectStore('staging').delete(s.slot);
   });this.w=null;await this.unlock();return {generation:m.generation,bytes:m.bytes,committedAt:m.committedAt};
  }catch(e){if(this.w===s)await this.discard(s);throw e}
 })}
 abort(id){return this.serial(async()=>{if(!this.w||this.w.id!==id)return false;await this.discard(this.w);return true})}
 open(slot){return this.serial(async()=>{
  validateSlot(slot);const db=await this.db();await this.lock();
  try{
   const {good,invalid}=await this.status(db,slot);if(!good.length)throw Error(invalid?'没有通过校验的存档；旧数据已保留':'空存档槽');
   const m=good[0].m,layout=this.layout(m.meta.quality);
   this.r={id:token(),db,m,layout,indices:new Map(layout.parts.map((p,i)=>[p.id,i]))};
   return {id:this.r.id,meta:m.meta,layout,generation:m.generation,warning:invalid?'另一代损坏，已恢复有效的一代':null};
  }catch(e){await this.unlock();throw e}
 })}
 pull(id,part,off,size){return this.serial(async()=>{
  const s=this.r;if(!s||s.id!==id)throw Error('读取令牌无效');const i=s.indices.get(part),p=s.layout.parts[i],n=range(p,off,size),out=new Uint8Array(n);
  for(let copied=0;copied<n;){const pos=off+copied,j=Math.floor(pos/CHUNK),inner=pos%CHUNK,b=await get(s.db,'blocks',[s.m.slot,s.m.tag,i,j]);
   if(!(b instanceof ArrayBuffer)||b.byteLength!==Math.min(CHUNK,p.bytes-j*CHUNK))throw Error('快照分块缺失');
   const take=Math.min(n-copied,b.byteLength-inner);out.set(new Uint8Array(b,inner,take),copied);copied+=take;
  }return out;
 })}
 close(id){return this.serial(async()=>{if(!this.r||this.r.id!==id)return false;this.r=null;await this.unlock();return true})}
 dispose(){return this.serial(async()=>{try{if(this.w)await this.discard(this.w);if(this.r){this.r=null;await this.unlock()}}finally{if(this.dbP)(await this.dbP).close();this.dbP=null}})}
}

