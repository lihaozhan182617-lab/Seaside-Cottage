const path=require('node:path'),crypto=require('node:crypto');
const ids=['silverside','mullet','needlefish','sergeant','grunt','yellowtail','chromis','tang','wrasse','parrot','angel','jack','barracuda','grouper','redSnapper','tuna','mahi','tarpon'];
const number=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
const shape=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function checkedJournal(raw){
 if(!shape(raw,['schema','species','last'])||raw.schema!=='r188-fishing-journal-v1'||!raw.species||typeof raw.species!=='object'||Array.isArray(raw.species))return null;
 for(const [id,v] of Object.entries(raw.species)){
  if(!ids.includes(id)||!shape(v,['count','bestKg','bestCm','firstHour'])||!Number.isSafeInteger(v.count)||v.count<1||v.count>1e9||!number(v.bestKg,.001,50)||!number(v.bestCm,1,300)||!number(v.firstHour,0,24))return null;
 }
 const species={};
 for(const id of ids)if(Object.hasOwn(raw.species,id)){const v=raw.species[id];species[id]={count:v.count,bestKg:v.bestKg,bestCm:v.bestCm,firstHour:v.firstHour}}
 let last=null,l=raw.last;
 if(l!==null){if(!shape(l,['id','kg','cm','hour','record'])||!Object.hasOwn(species,l.id)||!number(l.kg,.001,species[l.id].bestKg)||!number(l.cm,1,300)||!number(l.hour,0,24)||typeof l.record!=='boolean')return null;last={id:l.id,kg:l.kg,cm:l.cm,hour:l.hour,record:l.record}}
 return {schema:'r188-fishing-journal-v1',species,last};
}
function makeJournalStore(fs,file,randomUUID=crypto.randomUUID){
 const unavailable=status=>({status});
 function load(){
  let st;try{st=fs.lstatSync(file)}catch(e){return unavailable(e?.code==='ENOENT'?'missing':'read-error')}
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>32768)return unavailable('malformed');
  let raw;try{raw=fs.readFileSync(file,'utf8')}catch{return unavailable('read-error')}
  try{const record=checkedJournal(JSON.parse(raw));return record?{status:'ok',record}:unavailable('malformed')}catch{return unavailable('malformed')}
 }
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function priorOf(res){return res.status==='missing'?null:res.status==='ok'?res.record:undefined}
 function save(raw,expected){
  const next=checkedJournal(raw),base=expected===null?null:checkedJournal(expected);
  if(!next||(expected!==null&&!base))return unavailable('write-error');
  try{
   const prior=priorOf(load());
   if(prior===undefined)return unavailable('write-error');
   if(same(prior,next))return unavailable('ok'); // lost acknowledgement retry, do not write again
   if(!same(prior,base))return unavailable('conflict');
   // Preserve old monotonic constraints and require one exact real catch increment.
   if(!next.last)return unavailable('write-error');
   const id=next.last.id;
   for(const [oldId,old] of Object.entries(prior?.species||{})){
    const n=next.species[oldId];if(!n||n.count!==old.count+(oldId===id?1:0)||n.firstHour!==old.firstHour||n.bestKg!==Math.max(old.bestKg,oldId===id?next.last.kg:0)||n.bestCm+1e-5<old.bestCm)return unavailable('write-error');
    if(oldId!==id&&!same(n,old))return unavailable('write-error');
   }
   for(const [newId,n] of Object.entries(next.species))if(!prior?.species[newId]&&(newId!==id||n.count!==1||n.bestKg!==next.last.kg||n.firstHour!==next.last.hour))return unavailable('write-error');
   const dir=path.dirname(file);fs.mkdirSync(dir,{recursive:true,mode:0o700});const d=fs.lstatSync(dir);if(!d.isDirectory()||d.isSymbolicLink())return unavailable('write-error');
   const tmp=file+'.'+randomUUID()+'.tmp';let fd,owns=false;
   try{
    fd=fs.openSync(tmp,'wx',0o600);owns=true;fs.writeFileSync(fd,JSON.stringify(next,null,2));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    if(!same(priorOf(load()),base))return unavailable('conflict');
    fs.renameSync(tmp,file);
    return unavailable('ok');
   }finally{if(fd!==undefined)fs.closeSync(fd);if(owns)try{fs.unlinkSync(tmp)}catch{}}
  }catch{return unavailable('write-error')}
 }
 return {load,save};
}
module.exports={makeJournalStore,checkedJournal};

