import {tr} from '../ui/locale.ts';
import { FISH,FISH_IDS,fishLengthCm } from './FishTable.js';
export function emptyJournal(){return {schema:'r188-fishing-journal-v1',species:{},last:null};}
const shape=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const inRange=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const cmOK=(id,kg,cm)=>Number.isFinite(cm)&&Math.abs(cm-fishLengthCm(id,kg))<=1e-5;
export function validateJournal(raw){
 const out=emptyJournal();
 if(!shape(raw,['schema','species','last'])||raw.schema!==out.schema||!raw.species||typeof raw.species!=='object'||Array.isArray(raw.species))throw Error('Invalid journal schema');
 for(const id of Object.keys(raw.species)){
  const v=raw.species[id],f=Object.hasOwn(FISH,id)&&FISH[id];
  if(!f||!shape(v,['count','bestKg','bestCm','firstHour'])||!Number.isSafeInteger(v.count)||v.count<1||v.count>1e9||!inRange(v.bestKg,f.kg[0],f.kg[1])||!cmOK(id,v.bestKg,v.bestCm)||!inRange(v.firstHour,0,24))throw Error('Invalid journal species record');
 }
 for(const id of FISH_IDS)if(Object.hasOwn(raw.species,id)){const v=raw.species[id];out.species[id]={count:v.count,bestKg:v.bestKg,bestCm:v.bestCm,firstHour:v.firstHour}}
 const l=raw.last;
 if(l!==null){
  const f=shape(l,['id','kg','cm','hour','record'])&&Object.hasOwn(FISH,l.id)&&FISH[l.id];
  if(!f||!Object.hasOwn(out.species,l.id)||!inRange(l.kg,f.kg[0],out.species[l.id].bestKg)||!cmOK(l.id,l.kg,l.cm)||!inRange(l.hour,0,24)||typeof l.record!=='boolean')throw Error('Invalid last catch');
  out.last={id:l.id,kg:l.kg,cm:l.cm,hour:l.hour,record:l.record};
 }
 return out;
}
const key=emptyJournal().schema;
const readBrowser=storage=>{try{const raw=storage.getItem(key);if(raw===null)return {status:'missing'};try{return {status:'ok',record:validateJournal(JSON.parse(raw))}}catch{return {status:'malformed'}}}catch{return {status:'read-error'}}};
function projected(res){
 if(res?.status==='missing')return {status:'missing',record:null};
 if(res?.status==='ok')return {status:'ok',record:validateJournal(res.record)};
 throw Error(res?.status==='malformed'?tr("图鉴记录损坏，未覆盖原文件","Field guide record is corrupt; the original file was not overwritten."):tr("图鉴读取失败，未覆盖原文件","Could not read field guide; the original file was not overwritten."));
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function apply(base,{id,kg,hour}){
 const out=validateJournal(base),prior=out.species[id],cm=fishLengthCm(id,kg),record=!prior||kg>prior.bestKg;
 out.species[id]={count:(prior?.count||0)+1,bestKg:Math.max(kg,prior?.bestKg||0),bestCm:Math.max(cm,prior?.bestCm||0),firstHour:prior?.firstHour??hour};
 out.last={id,kg,cm,hour,record};return validateJournal(out);
}
export class FishingJournal{
 constructor(bridge=globalThis.fishingJournal,storage=undefined){
  this.bridge=bridge;this.storage=storage;this.pending=Promise.resolve();
  this.data=emptyJournal();this.base=undefined;this.ready=false;this.saved=false;this.error=null;
  this.status='loading';this.outbox=[];this.transaction=null;this.listeners=new Set();this.busy=false;
  this.loaded=this.reload();
 }
 subscribe(fn){this.listeners.add(fn);return ()=>this.listeners.delete(fn);}
 notify(){for(const fn of [...this.listeners])try{fn()}catch(e){console.error(e)}}

 get error(){if(!this.errorRaw)return null;const prefix=this.errorRaw.startsWith('Error: ')?'Error: ':'';const text=this.errorRaw.slice(prefix.length);for(const [zh,en] of [ ['图鉴记录损坏，未覆盖原文件','Field guide record is corrupt; the original file was not overwritten.'],['图鉴读取失败，未覆盖原文件','Could not read field guide; the original file was not overwritten.'],['图鉴已被其他进程修改；待保存记录未重复累加','Another process modified the field guide; unsaved catches were not counted twice.'],['图鉴写入失败，请重试','Could not save field guide. Please retry.'] ])if(text===zh||text===en)return prefix+tr(zh,en);return this.errorRaw;}
 set error(value){this.errorRaw=value;}
 get canStart(){return this.ready&&!this.error&&!this.busy&&!this.outbox.length}
 get unsaved(){return this.outbox.length;}
 get hasConfirmed(){return this.base!==undefined}
 get browser(){return this.storage??globalThis.localStorage}
 async read(){return projected(this.bridge?await this.bridge.load():readBrowser(this.browser))}
 async reload(){
  try{const result=await this.read();this.base=result.record;this.data=result.record??emptyJournal();this.status=result.status==='missing'?'missing':'ready';this.error=null;return true}
  catch(e){this.status='error';this.error=String(e);return false}
  finally{this.ready=true;this.notify()}
 }
 flushed(){return this.pending;}
 enqueue(fn){const job=this.pending.then(()=>this.loaded).then(fn);this.pending=job.then(()=>{},()=>{});return job;}
 catch(id,kg,hour){
  const f=Object.hasOwn(FISH,id)&&FISH[id];if(!f||!inRange(kg,f.kg[0],f.kg[1])||!inRange(hour,0,24))return Promise.reject(Error('Invalid caught fish'));
  // This is a real catch event only; it never becomes canonical before commit.
  const event={id,kg,hour};this.outbox.push(event);this.saved=false;this.notify();return this.enqueue(async()=>{await this.commit();return this.outbox.includes(event)?null:this.data.last});
 }
 retry(){return this.enqueue(()=>this.commit())}
 async write(next,expected){
  if(this.bridge)return this.bridge.save(next,expected);
  const now=await this.read();
  if(same(now.record,next))return {status:'ok'};
  if(!same(now.record,expected))return {status:'conflict'};
  this.browser.setItem(key,JSON.stringify(next));const confirmed=await this.read();
  return {status:same(confirmed.record,next)?'ok':'conflict'};
 }
 async commit(){
  if(this.busy)return false;
  this.busy=true;this.notify();
  try{
   if(!this.transaction&&(this.base===undefined||this.error||!this.outbox.length)){
    // On retry with unchanged pending transaction do NOT rebase a catch.
    if(!await this.reload())return false;
   }
   while(this.outbox.length){
    if(!this.transaction){
     const event=this.outbox[0];this.transaction={event,base:this.base,next:apply(this.data,event)};
    }
    const tx=this.transaction;const result=await this.write(tx.next,tx.base);
    if(result?.status!=='ok')throw Error(result?.status==='conflict'?tr("图鉴已被其他进程修改；待保存记录未重复累加","Another process modified the field guide; unsaved catches were not counted twice."):tr("图鉴写入失败，请重试","Could not save field guide. Please retry."));
    this.base=tx.next;this.data=tx.next;this.status='ready';this.outbox.shift();this.transaction=null;this.saved=true;
   }
   this.error=null;return true;
  }catch(e){this.error=String(e);this.saved=false;return false}
  finally{this.busy=false;this.notify()}
 }
}

