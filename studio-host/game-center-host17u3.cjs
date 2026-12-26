'use strict';
const policy=require('./game-policy17u3.cjs');
const patterns={
 'slow-roads':'slow\\s*roads','minecraft-classic':'minecraft','townscaper':'townscaper',
 'quarantine':'quarantine','dustwake':'dustwake|vesper mesa','rimefall':'rimefall|veyra open','rolling-start':'rolling\\s*start'
};
function waitDestroyed(w,ms=2500){
 if(!w||w.isDestroyed())return Promise.resolve(true);
 return new Promise(resolve=>{let settled=false;const done=ok=>{if(settled)return;settled=true;clearTimeout(timer);w.removeListener('destroyed',on);resolve(ok)},on=()=>done(true),timer=setTimeout(()=>done(w.isDestroyed()),ms);w.once('destroyed',on)})
}
function createCenter({store,getView,disposeGuest,loadGuest,showGuest,shown,focusHost,openExternal,emit,qa=false,probeReady}){
 let active=null,pending=null,serial=0;
 const answer=(status,id,mode='guest',reason,lease)=>({status,gameId:id,mode,...(Number.isSafeInteger(lease)?{lease}:{}),...(reason?{reason}:{})});
 const publish=(status,a,reason)=>{const r=answer(status,a.id,a.mode,reason,a.lease);emit(r);return r};
 const isCurrent=(a,v,gen)=>active===a&&a.v===v&&a.gen===gen&&getView()===v&&!v.webContents.isDestroyed();
 const defaultReady=async(w,id)=>w.executeJavaScript('('+function(p){
  const title=document.title||'',body=(document.body?.innerText||'').slice(0,4000),gate=/captcha|verify you are human|security verification|access denied|unsupported browser|浏览器版本过低|安全验证|访问受限|请完成验证|环境异常/i;
  const visible=[...document.querySelectorAll('canvas')].some(c=>{const r=c.getBoundingClientRect(),s=getComputedStyle(c);return r.width>10&&r.height>10&&s.visibility!=='hidden'&&s.display!=='none'});
  return !!(document.readyState!=='loading'&&new RegExp(p,'i').test(title+' '+body)&&!gate.test(title+' '+body)&&!document.querySelector('input[type=password]')&&(visible||body.length>30));
 }.toString()+')('+JSON.stringify(patterns[id])+')',true);
 async function ready(v,gen){
  const a=active;if(!a||!isCurrent(a,v,gen)||a.phase!=='loading'||a.verifying||!a.http||!shown())return false;
  const w=v.webContents,proof=a.http;
  if(w.isLoadingMainFrame()||w.getURL()!==proof.url||proof.status<200||proof.status>=300||!policy.gameURL(a.id,proof.url))return false;
  a.verifying=true;let result=false;const deadline=Date.now()+5000;try{while(Date.now()<deadline&&isCurrent(a,v,gen)&&a.phase==='loading'&&a.http===proof&&shown()){result=await Promise.race([(probeReady||defaultReady)(w,a.id),new Promise(resolve=>setTimeout(()=>resolve(false),750))]);if(result)break;await new Promise(resolve=>setTimeout(resolve,250))}}catch{}finally{a.verifying=false}
  if(!isCurrent(a,v,gen)||a.phase!=='loading'||a.http!==proof||!shown()||w.getURL()!==proof.url||w.isLoadingMainFrame())return false;
  if(!result){a.phase='error';publish('error',a,'entry-not-ready');return false}
  a.phase='ready';let saved=true;if(!a.recorded){saved=store.mark(a.id,'entry-opened').status==='ok';a.recorded=saved};publish('entry-opened',a,saved?null:'record-unavailable');return true
 }
 function disposed(v,closed){
  const a=active;if(!a||a.v&&a.v!==v)return;
  a.phase='closing';Promise.resolve(closed).then(ok=>{if(active!==a)return;if(ok){active=null;publish('closed',a);focusHost()}else{a.phase='error';publish('error',a,'guest-close-timeout')}})
 }
 async function request(id,mode){
  const g=policy.approved(id);if(!g||mode!==g.openMode)return answer('rejected',id,mode,'not-verified');
  if(qa&&mode==='external')return answer('rejected',id,mode,'external-disabled-in-qa');
  if(active||pending){
   if(active?.id===id&&active.phase!=='closing'&&active.v&&getView()===active.v&&!active.v.webContents.isDestroyed()){active.v.webContents.focus();return answer('focused',id,mode,null,active.lease)}
   return answer('rejected',id,mode,'close-current-first')
  }
  if(mode==='external'){
   // Only the fixed official URL. A fulfilled OS request is not a page-opening result.
   const t=++serial;let finish;const done=new Promise(r=>finish=r);const token={id,t,mode,done,cancelled:false};pending=token;try{await openExternal(g.url);if(pending!==token||token.cancelled)return answer('rejected',id,mode,'cancelled');const saved=store.mark(id,'external-requested').status==='ok';return publish('external-requested',{id,mode,lease:t},saved?null:'record-unavailable')}
   catch{return answer('error',id,mode,'external-request-failed')}finally{if(pending===token)pending=null;finish()}
  }
  const t=++serial;let finish;const done=new Promise(r=>finish=r);const token={id,t,mode,done,cancelled:false};pending=token;
  try{
   if(!await disposeGuest())return answer('error',id,mode,'prior-guest-close-timeout');
   if(pending!==token||token.cancelled)return answer('rejected',id,mode,'cancelled');
   active={id,mode,lease:t,phase:'loading',v:null,gen:null,http:null,recorded:false,verifying:false};
   pending=null;loadGuest(g.url);
   if(!active?.v){await disposeGuest();return answer('error',id,mode,'guest-not-created')};
   return publish('loading',active)
  }catch{if(active?.id===id){await disposeGuest()}return answer('error',id,mode,'guest-open-failed')}
  finally{if(pending===token)pending=null;finish()}
 }
 return {catalog:policy.cards,record:store.record,favorite:store.favorite,clear:store.clear,
  activeId:()=>active?.id||null,locked:()=>!!active||!!pending,
  request,close:async id=>{
   if(pending?.id===id){const t=pending;t.cancelled=true;await t.done;return answer('closed',id,t.mode,null,t.t)}
   if(!active||active.id!==id)return answer('rejected',id,'guest','not-current-game');
   const a=active;a.phase='closing';const ok=await disposeGuest();return answer(ok?'closed':'error',id,'guest',ok?null:'guest-close-timeout',a.lease)
  },cancelPending:()=>{if(pending)pending.cancelled=true},
  focus:id=>{const a=active;if(!a||a.id!==id||a.phase==='closing'||!a.v||!isCurrent(a,a.v,a.gen)||!shown())return answer('rejected',id,'guest','not-current-visible-game');a.v.webContents.focus();return answer('focused',id,'guest',null,a.lease)},
  bounds:(id,b)=>{const a=active;if(!a||a.id!==id||a.phase==='closing'||!a.v||!isCurrent(a,a.v,a.gen))return answer('rejected',id,'guest','not-current-game');showGuest(b);if(shown())void ready(a.v,a.gen);return answer(shown()?'shown':b===null?'hidden':'rejected',id,'guest',shown()||b===null?null:'invalid-bounds',a.lease)},
  attach:(v,gen)=>{if(active&&active.phase==='loading'&&!active.v){active.v=v;active.gen=gen}},
  began:(v,gen)=>{const a=active;if(a&&isCurrent(a,v,gen)&&a.phase!=='closing'){a.http=null;a.phase='loading'}},
  navigation:(v,gen,url,status)=>{const a=active;if(a&&isCurrent(a,v,gen)&&a.phase==='loading'&&policy.gameURL(a.id,url)&&Number.isInteger(status)){a.http={url,status};if(status<200||status>=300){a.phase='error';publish('error',a,'non-2xx-main-frame')}}},
  ready,failed:(v,gen)=>{const a=active;if(a&&isCurrent(a,v,gen)&&a.phase!=='closing'){a.phase='error';publish('error',a,'guest-load-failed')}},
  disposed
 };
}
module.exports={createCenter,waitDestroyed};
