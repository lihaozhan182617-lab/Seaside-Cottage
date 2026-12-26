'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {trustedWorldFrame}=require('./world-ipc.cjs');
const MAX=128;
const good=lang=>lang==='zh'||lang==='en';
const fallback='zh';
const denied=()=>new Error('Language preference access rejected');
const missing=e=>e?.code==='ENOENT';
/** The caller supplies only a host-derived profile root; no renderer path, naming or arbitrary file operations. */
function languageStore(root){
 if(typeof root!=='string'||!path.isAbsolute(root))throw denied();
 const base=path.resolve(root),file=path.join(base,'language.json');
 async function folder(create){
  if(create)await fs.mkdir(base,{recursive:true,mode:0o700});
  const st=await fs.lstat(base);
  if(!st.isDirectory()||st.isSymbolicLink())throw denied();
 }
 async function checkedFile(){
  const st=await fs.lstat(file);
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>MAX)throw denied();
  return st;
 }
 async function get(){
  let handle;
  try{
   await folder(false);
   const st=await checkedFile();
   handle=await fs.open(file,'r');
   const opened=await handle.stat();
   if(!opened.isFile()||opened.nlink!==1||opened.dev!==st.dev||opened.ino!==st.ino||opened.size>MAX)throw denied();
   const bytes=Buffer.alloc(MAX+1);
   const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
   if(bytesRead>MAX||bytesRead!==opened.size)throw denied();
   const value=JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));
   return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&good(value.language)?value.language:fallback;
  }catch{return fallback}finally{if(handle)await handle.close().catch(()=>{})}
 }
 async function set(lang){
  if(!good(lang))return false;
  let temporary=null,handle=null,created=false;
  try{
   await folder(true);
   try{await checkedFile()}catch(e){if(!missing(e))throw e}
   temporary=path.join(base,'.language-'+crypto.randomUUID()+'.tmp');
   handle=await fs.open(temporary,'wx',0o600);created=true;
   await handle.writeFile(JSON.stringify({language:lang})+'\n',{encoding:'utf8'});
   await handle.sync();await handle.close();handle=null;
   await folder(false);try{await checkedFile()}catch(e){if(!missing(e))throw e}
   // Same-directory rename is atomic. Never unlink the old preference before replacement.
   await fs.rename(temporary,file);created=false;
   return true;
  }catch{return false}finally{
   if(handle)await handle.close().catch(()=>{});
   if(created&&temporary)await fs.unlink(temporary).catch(()=>{});
  }
 }
 return {get,set};
}
function installLanguageIPC({ipcMain,wc,origin,root}){
 const store=languageStore(root);let chain=Promise.resolve(),queued=0,closed=false,active='zh';
 let epoch=0;
 const trusted=e=>!closed&&trustedWorldFrame(e,wc,origin);
 const op=(isSet,e,args)=>{
  if(!trusted(e)||args.length!==(isSet?1:0)||(isSet&&!good(args[0]))||queued>=8)return Promise.reject(denied());
  const generation=epoch;queued++;
  const p=chain.then(async()=>{
   if(!trusted(e)||epoch!==generation)throw denied();
   if(isSet)active=args[0]; // Same actual user choice even if durable persistence fails.
   const result=isSet?await store.set(args[0]):await store.get();
   if(!trusted(e)||epoch!==generation)throw denied();
   if(!isSet)active=good(result)?result:fallback;
   return result;
  });
  chain=p.catch(()=>{});
  return p.finally(()=>{queued--});
 };
 ipcMain.handle('language:get',(e,...args)=>op(false,e,args));
 ipcMain.handle('language:set',(e,...args)=>op(true,e,args));
 wc.on('did-start-navigation',(ev,_url,same,main)=>{if((ev.isMainFrame??main)&&!(ev.isSameDocument??same))epoch++});
 wc.on('render-process-gone',()=>{epoch++});
 wc.once('destroyed',()=>{closed=true;epoch++;ipcMain.removeHandler('language:get');ipcMain.removeHandler('language:set')});
 return {store,current:()=>active}; // host-only; no extra IPC or renderer bridge method.
}
module.exports={languageStore,installLanguageIPC};
