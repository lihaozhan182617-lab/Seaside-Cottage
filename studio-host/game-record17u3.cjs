'use strict';
// A fixed, small anonymous record. No scan, no saved URLs, no other user data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {catalog}=require('./game-policy17u3.cjs');
const empty=()=>({schema:'r188-game-center-v1',favorites:[],recent:[]});
const MAX=16384,kindSet=new Set(['entry-opened','external-requested']);
function valid(raw){
 if(!raw||Object.keys(raw).length!==3||raw.schema!=='r188-game-center-v1'||!Array.isArray(raw.favorites)||!Array.isArray(raw.recent)||raw.favorites.length>7||raw.recent.length>7)throw Error('Invalid game record');
 if(new Set(raw.favorites).size!==raw.favorites.length||!raw.favorites.every(id=>typeof id==='string'&&catalog.has(id)))throw Error('Invalid favorites');
 const seen=new Set();
 for(const x of raw.recent){
  if(!x||Object.keys(x).length!==3||!Object.hasOwn(x,'id')||!Object.hasOwn(x,'kind')||!Object.hasOwn(x,'time')||!catalog.has(x.id)||!kindSet.has(x.kind)||!Number.isSafeInteger(x.time)||x.time<0||seen.has(x.id))throw Error('Invalid game recent');seen.add(x.id)
 }
 return {schema:raw.schema,favorites:[...raw.favorites],recent:raw.recent.map(({id,kind,time})=>({id,kind,time}))};
}
function createStore(profile,{fileSystem=fs,clock=Date.now}={}){
 const root=path.resolve(profile.root),name=path.join(root,'game-center-v1.json');
 const read=()=>{try{
  let base;try{base=fileSystem.lstatSync(root)}catch(e){if(e.code==='ENOENT')return {ok:true,record:empty(),missingRoot:true};throw e}
  if(!base.isDirectory()||base.isSymbolicLink()||fileSystem.realpathSync(root)!==root)throw Error('Untrusted profile root');
  let stat;try{stat=fileSystem.lstatSync(name)}catch(e){if(e.code==='ENOENT')return {ok:true,record:empty()};throw e}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX||fileSystem.realpathSync(name)!==name)throw Error('Unsafe record');
  return {ok:true,record:valid(JSON.parse(fileSystem.readFileSync(name,'utf8')))}
 }catch{return {ok:false}}};
 const publicRead=()=>{const r=read();return r.ok?{status:'ok',...r.record}:{status:'unavailable',schema:'r188-game-center-v1',favorites:[],recent:[]}};
 function change(mutator){
  const before=read();if(!before.ok)return {status:'unavailable',schema:'r188-game-center-v1',favorites:[],recent:[]};
  let tmp,fd;try{
   if(before.missingRoot){const parent=path.dirname(root);const s=fileSystem.lstatSync(parent);if(!s.isDirectory()||s.isSymbolicLink()||fileSystem.realpathSync(parent)!==parent)throw Error('Unsafe profile parent');fileSystem.mkdirSync(root,{mode:0o700});if(!read().ok)throw Error('Invalid new profile root')}
   const record=valid(mutator(before.record)),bytes=JSON.stringify(record);if(Buffer.byteLength(bytes)>MAX)throw Error('Too large');
   tmp=path.join(root,'.game-center-'+crypto.randomBytes(12).toString('hex')+'.tmp');
   fd=fileSystem.openSync(tmp,'wx',0o600);fileSystem.writeFileSync(fd,bytes);fileSystem.fsyncSync(fd);fileSystem.closeSync(fd);fd=null;
   const check=read();if(!check.ok||JSON.stringify(check.record)!==JSON.stringify(before.record))throw Error('Game record changed');
   fileSystem.renameSync(tmp,name);tmp=null;
   return publicRead()
  }catch{return {status:'unavailable',schema:'r188-game-center-v1',favorites:[],recent:[]}}
  finally{if(fd!=null)try{fileSystem.closeSync(fd)}catch{}if(tmp)try{fileSystem.unlinkSync(tmp)}catch{}}
 }
 return {record:publicRead,
  favorite:(id,on)=>catalog.has(id)&&typeof on==='boolean'?change(r=>({...r,favorites:on?[...new Set([...r.favorites,id])]:r.favorites.filter(x=>x!==id)})):publicRead(),
  clear:which=>which==='recent'?change(r=>({...r,recent:[]})):which==='all'?change(()=>empty()):publicRead(),
  mark:(id,kind)=>catalog.has(id)&&kindSet.has(kind)?change(r=>{const time=clock();if(!Number.isSafeInteger(time)||time<0)throw Error('Invalid clock');return {...r,recent:[{id,kind,time},...r.recent.filter(x=>x.id!==id)].slice(0,7)}}):publicRead()
 }
}
module.exports={createStore,empty,valid};
