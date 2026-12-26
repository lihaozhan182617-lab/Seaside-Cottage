const {app,BrowserWindow,WebContentsView,ipcMain,session}=require('electron')
const path=require('node:path')
const {createPolicy}=require('./site-policy.cjs')
const {requestOrigin}=require('./site-typed-resources17u3.cjs')
const gamePolicy=require('./game-policy17u3.cjs')
const {createCenter,waitDestroyed}=require('./game-center-host17u3.cjs')
const {createStore}=require('./game-record17u3.cjs')
const flight=require('./pc-values.cjs');
let keyboardPulse=0
require('electron').protocol.registerSchemesAsPrivileged([{scheme:'roommusic',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}])
if(process.argv.slice(2).some(x=>x.startsWith('--')))throw Error('Release startup accepts no application test flags');
const normalSitePolicy=createPolicy(),sitePolicy=normalSitePolicy;
const sites=normalSitePolicy.catalog();
let gameCenter=null,lastGuestClose=Promise.resolve(true);
function allowed(url){const id=gameCenter?.activeId();return id?gamePolicy.gameURL(id,url):sitePolicy.allowed(url)}
function requestAllowed(url,type,origin){const id=gameCenter?.activeId();return id?gamePolicy.gameResource(id,url,type):sitePolicy.requestAllowed(url,type,origin)}
const profile=require('./world-profile.cjs').resolveProfile();
app.setPath('userData',profile.userData);app.setPath('sessionData',profile.userData);app.setName('Seaside Cottage');
if(!app.requestSingleInstanceLock()){app.exit(0);process.exit(0)}
let win,view,origin,guest,shown=false
const suspended=new Map()
let tabId=0,generation=0,restoration=null,activating=null,closingGuest=null,requestedBounds=null,queuedLoad=null
const currentGuest=(v,gen,tid)=>view===v&&generation===gen&&tabId===tid&&!v.webContents.isDestroyed()
async function activate({id,url,drop}){
 if(view&&!view.webContents.isDestroyed()&&tabId!==drop){
  const h=view.webContents.navigationHistory
  const entries=h.getAllEntries().map(({url,title})=>({url,title}))
  if(entries.length&&entries.every(e=>allowed(e.url)))suspended.set(tabId,{entries,index:h.getActiveIndex()})
 }
 const closed=dispose();suspended.delete(drop);tabId=id
 const saved=suspended.get(id);suspended.delete(id)
 if(!allowed(url))return
 const a={gen:generation,tid:id,pending:null};activating=a
 const ok=await closed
 if(activating!==a||generation!==a.gen||tabId!==id||gameCenter?.locked())return
 activating=null
 if(!ok||closingGuest&&!closingGuest.isDestroyed()){send({loading:false,error:'Previous browser page is still closing',url},id);return}
 const pending=a.pending
 if(pending?.kind==='stop'){send({loading:false,error:'Navigation cancelled',url},id);return}
 if(pending?.kind==='open')return load(pending.value)
 if(!saved||saved.entries[saved.index]?.url!==url)return load(url)
 if(!create())return
 const v=view,gen=generation,tid=tabId,r={v,gen,tid,url,pending:pending||null,timer:null}
 restoration=r
 const finish=ok=>{
  if(restoration!==r||!currentGuest(v,gen,tid))return
  clearTimeout(r.timer);restoration=null
  const pending=r.pending
  if(pending?.kind==='open')return load(pending.value)
  if(pending?.kind==='stop'){if(ok){v.webContents.stop();send({loading:false},tid)}else{dispose();send({loading:false,error:'网页恢复已取消',url},tid)}return}
  if(!ok||v.webContents.getURL()!==url)return load(url)
  if(pending)performNavigation(pending.kind)
 }
 // If Chromium history restore stalls, a new explicit navigation should never be trapped behind it.
 r.timer=setTimeout(()=>{
  if(restoration!==r||!currentGuest(v,gen,tid))return
  const pending=r.pending,bounds=requestedBounds
  dispose();requestedBounds=bounds
  if(pending?.kind==='stop')return send({loading:false,error:'网页恢复已取消',url},tid)
  load(pending?.kind==='open'?pending.value:url)
 },10000)
 Promise.resolve().then(()=>v.webContents.navigationHistory.restore(saved)).then(()=>finish(true),()=>finish(false))
}
function send(data,id=tabId){if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('state',{...data,tabId:id})}
function dispose(){
 const r=restoration;restoration=null;if(r)clearTimeout(r.timer)
 activating=null;requestedBounds=null;queuedLoad=null
 generation++;if(!view){shown=false;if(!closingGuest||closingGuest.isDestroyed()){closingGuest=null;lastGuestClose=Promise.resolve(true)}const closed=lastGuestClose;gameCenter?.disposed(null,closed);return closed}
 const old=view;view=null;shown=false
 const w=old.webContents;closingGuest=w
 const closed=waitDestroyed(w);lastGuestClose=closed;
 if(w.isDestroyed()){closingGuest=null}else w.once('destroyed',()=>{if(closingGuest===w)closingGuest=null});
 if(win&&!win.isDestroyed())win.contentView.removeChildView(old)
 if(!old.webContents.isDestroyed())old.webContents.close({waitForBeforeUnload:false})
 gameCenter?.disposed(old,closed);return closed
}
function show(bounds){
 requestedBounds=bounds
 if(!view||view.webContents.isDestroyed())return
 const safe=flight.rect(bounds,...win.getContentSize())
 if(!safe){view.setVisible(false);shown=false;return}
 try{view.setBounds(safe);view.setVisible(true);shown=true}catch{view.setVisible(false);shown=false}
}
function create(){
 if(view||closingGuest&&!closingGuest.isDestroyed()||!win||win.isDestroyed())return false
 view=new WebContentsView({webPreferences:{session:guest,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:true,webSecurity:true,disableHtmlFullscreenWindowResize:true}})
 generation++;view.setVisible(false);win.contentView.addChildView(view)
 const v=view,w=v.webContents,gen=generation,tid=tabId
 gameCenter?.attach(v,gen)
 const active=()=>currentGuest(v,gen,tid),emit=data=>{if(active()&&!gameCenter?.activeId())send(data,tid)}
 const update=(info={})=>{
  if(!active())return
  const history=w.navigationHistory
  emit({url:w.getURL(),title:w.getTitle(),back:history.canGoBack(),next:history.canGoForward(),loading:w.isLoadingMainFrame(),...info})
 }
 w.setWindowOpenHandler(({url})=>{
  if(active()&&!gameCenter?.activeId()&&flight.url(url,allowed))setImmediate(()=>{if(active())load(url)})
  else emit({blocked:true})
  return {action:'deny'}
 })
 for(const event of ['will-navigate','will-redirect'])w.on(event,(e,url)=>{
  if(!flight.url(url,allowed)){e.preventDefault();emit({blocked:true})}
 })
 for(const event of ['did-stop-loading','did-navigate-in-page','page-title-updated'])w.on(event,()=>update())
 w.on('did-navigate',(_e,url,httpResponseCode)=>{update({httpStatus:httpResponseCode});if(active())gameCenter?.navigation(v,gen,url,httpResponseCode)})
 w.on('did-start-navigation',(_e,_url,same,main)=>{if(active()&&main&&!same)gameCenter?.began(v,gen)})
 w.on('did-finish-load',()=>{if(active())void gameCenter?.ready(v,gen)})
 w.on('did-stop-loading',()=>{if(active())void gameCenter?.ready(v,gen)})
 w.on('did-start-loading',()=>update({loading:true,error:''}))
 w.on('did-fail-load',(_,code,reason,url,main)=>{if(main&&code!==-3){update({error:reason,url,loading:false});if(active())gameCenter?.failed(v,gen)}})
 w.on('render-process-gone',()=>{update({error:'网页进程已停止'});if(active())gameCenter?.failed(v,gen)})
 w.on('before-input-event',(e,i)=>{
  if(!active())return
  if(!gameCenter?.activeId()&&i.control&&i.type==='keyDown'&&['KeyL','KeyT','KeyW','KeyR','Tab'].includes(i.code)){
   e.preventDefault();emit({key:i.code});return
  }
  if(!gameCenter?.activeId()&&i.key==='Escape'&&i.type==='keyDown'){e.preventDefault();emit({exit:true});return}
  // Emit a generic click pulse only; never forward, log, or retain character, keycode or text.
  if(shown && i.type==='keyDown' && !i.isAutoRepeat && !i.control && !i.alt && !i.meta && (i.key?.length===1||['Backspace','Enter','Delete'].includes(i.key)) && Date.now()-keyboardPulse>=65){keyboardPulse=Date.now();emit({keyboardTap:true})}})
 w.on('will-prevent-unload',e=>e.preventDefault())
 if(requestedBounds)show(requestedBounds)
 return true
}
function load(url){
 if(!flight.url(url,allowed))return send({blocked:true})
 if(activating){activating.pending={kind:'open',value:url};return}
 if(restoration&&restoration.v===view){restoration.pending={kind:'open',value:url};return}
 if(view&&view.webContents.isDestroyed())dispose()
 if(!view&&closingGuest&&!closingGuest.isDestroyed()){
  const token={gen:generation,tid:tabId,url};queuedLoad=token
  void lastGuestClose.then(ok=>{if(queuedLoad!==token||generation!==token.gen||tabId!==token.tid||view||activating)return;queuedLoad=null;if(ok&&(!closingGuest||closingGuest.isDestroyed()))load(token.url);else send({loading:false,error:'Previous browser page is still closing',url:token.url},token.tid)})
  return
 }
 if(!view&&!create())return
 const current=view,gen=generation,tid=tabId
 current.webContents.loadURL(url).catch(e=>{if(currentGuest(current,gen,tid)&&e.code!=='ERR_ABORTED'){if(gameCenter?.activeId())gameCenter.failed(current,gen);else if(current.webContents.getURL()===url)send({error:e.code||'加载失败',url,loading:false},tid)}})
}
function performNavigation(action){
 if(activating){activating.pending={kind:action};return}
 if(queuedLoad&&action==='stop'){queuedLoad=null;send({loading:false});return}
 if(!view||view.webContents.isDestroyed())return
 if(restoration&&restoration.v===view){restoration.pending={kind:action};return}
 const w=view.webContents,h=w.navigationHistory
 if(action==='back'&&h.canGoBack())h.goBack()
 if(action==='next'&&h.canGoForward())h.goForward()
 if(action==='reload')w.reload()
 if(action==='stop')w.stop()
}
function trusted(e){return !!win&&require('./world-ipc.cjs').trustedWorldFrame(e,win.webContents,origin)}
ipcMain.handle('sites',e=>trusted(e)?sites:[])
async function trustedActivation(e){try{if(!trusted(e)||!e.senderFrame)return false;const frame=e.senderFrame,active=await frame.executeJavaScript('Boolean(navigator.userActivation && navigator.userActivation.isActive)',false);return active===true&&trusted(e)&&e.senderFrame===frame}catch{return false}}
const gameReply=(status='rejected')=>({status});
const gameId=id=>typeof id==='string'&&gamePolicy.catalog.has(id);
for(const op of ['catalog','record','favorite','clear','request','close','focus','bounds'])ipcMain.handle('game-center:'+op,async(e,...args)=>{
 if(!trusted(e)||!gameCenter)return op==='catalog'?[]:gameReply();
 const [id,val]=args;
 if(op==='catalog'&&args.length===0)return gameCenter.catalog();
 if(op==='record'&&args.length===0)return gameCenter.record();
 if(op==='clear'&&args.length===1&&['recent','all'].includes(id))return gameCenter.clear(id);
 if(op==='favorite'&&args.length===2&&gameId(id)&&gamePolicy.approved(id)&&typeof val==='boolean')return gameCenter.favorite(id,val);
 if(op==='request'&&args.length===2&&gameId(id)&&['guest','external'].includes(val)){if(val==='external'&&!await trustedActivation(e))return gameReply();return gameCenter.request(id,val);}
 if((op==='close'||op==='focus')&&args.length===1&&gameId(id))return gameCenter[op](id);
 if(op==='bounds'&&args.length===2&&gameId(id)&&(val===null||flight.rect(val,...win.getContentSize())))return gameCenter.bounds(id,val);
 if(op==='bounds'&&gameId(id))return gameCenter.bounds(id,null);
 return gameReply()
})
// Single canonical profile journal, explicit missing/error and compare-and-swap acknowledgement.
const {makeJournalStore}=require('./journal-store.cjs');
const journalStore=()=>makeJournalStore(require('node:fs'),profile.journal);
ipcMain.handle('fishing-journal-load',e=>trusted(e)?journalStore().load():{status:'read-error'});
ipcMain.handle('fishing-journal-save',(e,record,expected)=>trusted(e)?journalStore().save(record,expected):{status:'write-error'});
ipcMain.on('pc',(e,action,value)=>{
 if(!trusted(e))return
 if(action==='open-external-site'){
  if(!gameCenter?.locked()&&typeof value==='string'){const u=normalSitePolicy.externalURL(value);if(u)void trustedActivation(e).then(ok=>{if(ok&&!gameCenter?.locked())return require('electron').shell.openExternal(u)}).catch(()=>{})}return
 }
 if(gameCenter?.locked()){
  if(action==='home'||action==='close'){gameCenter.cancelPending();if(action==='close'){suspended.clear();tabId=0}void dispose()}return
 }
 switch(action){
 case 'open':load(value);break
 case 'bounds':show(value);break
 case 'activate':{const a=flight.activation(value,allowed);if(a)void activate(a).catch(()=>{if(tabId===a.id)send({loading:false,error:'Browser navigation failed'},a.id)});break}
 case 'discard':if(flight.tabId(value))suspended.delete(value);break
 case 'home':dispose();break
 case 'close':suspended.clear();dispose();tabId=0;break
 case 'back':case 'next':case 'reload':case 'stop':performNavigation(action);break
 }
})
app.whenReady().then(async()=>{
 const server=require('./server.cjs')
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 origin='http://127.0.0.1:'+server.address().port+'/'
 guest=session.fromPartition('lab-guest')
 guest.setPermissionCheckHandler(()=>false)
 guest.setPermissionRequestHandler((wc,p,cb)=>cb(false))
 guest.on('will-download',e=>e.preventDefault())
 guest.webRequest.onBeforeRequest((d,cb)=>{
  const policyBlocked=!requestAllowed(d.url,d.resourceType,requestOrigin(d,view?.webContents));
  const cancel=policyBlocked;
  if(cancel&&d.resourceType==='mainFrame'&&view&&!view.webContents.isDestroyed()&&d.webContentsId===view.webContents.id){if(gameCenter?.activeId())gameCenter.failed(view,generation);else send({blocked:true})}
  cb({cancel})
 })
 win=new BrowserWindow({title:'海边小屋',width:1440,height:900,minWidth:900,minHeight:600,show:true,autoHideMenuBar:true,backgroundColor:'#182431',webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:true}})
 gameCenter=createCenter({store:createStore(profile),qa:false,getView:()=>view,shown:()=>shown,
  disposeGuest:()=>{if(view&&!view.webContents.isDestroyed()&&!gameCenter.activeId()){
    const h=view.webContents.navigationHistory,entries=h.getAllEntries().map(({url,title})=>({url,title}));
    if(entries.length&&entries.every(e=>sitePolicy.allowed(e.url)))suspended.set(tabId,{entries,index:h.getActiveIndex()})
   }return dispose()},
  loadGuest:load,showGuest:show,focusHost:()=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.focus()},
  openExternal:url=>require('electron').shell.openExternal(url),emit:data=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('game-center:state',data)}});
 win.webContents.on('will-prevent-unload',event=>{
   const english=languageIPC.current()==='en';
   const choice=require('electron').dialog.showMessageBoxSync(win,{
    type:'warning',buttons:english?['Continue game and retry saving','Exit and discard unsaved catches']:['继续游戏，重试保存','退出并放弃尚未保存的钓获'],defaultId:0,cancelId:0,
    message:english?'Some catches from this session are not saved yet.':'尚有本次钓获没有保存。',detail:english?'Existing field guide records will not be overwritten. Exiting discards only the pending records from this session.':'图鉴原记录不会被覆盖；退出会放弃仅存在于本次会话内的待保存记录。'
   });
   if(choice===1)event.preventDefault();
 });

 const worldIPC=require('./world-ipc.cjs').installWorldIPC({wc:win.webContents,ipcMain,origin,root:profile.saves})
 const languageIPC=require('./language-ipc.cjs').installLanguageIPC({wc:win.webContents,ipcMain,origin,root:profile.root})
 const studio=require('./music-host.cjs')(win,origin,false)
 win.removeMenu()
 win.webContents.on('zoom-changed',()=>win.webContents.setZoomFactor(1))
 win.on('close',()=>{gameCenter?.cancelPending();void dispose()})
 win.on('closed',()=>{server.close();app.quit()})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',(e,u)=>{if(!u.startsWith(origin))e.preventDefault();else {gameCenter?.cancelPending();void dispose()}})
 win.webContents.on('before-input-event',(e,i)=>{if(i.control&&['+','=','-','0'].includes(i.key))e.preventDefault()})
 win.webContents.on('did-start-navigation',(_e,_u,same,main)=>{if(main&&!same){gameCenter?.cancelPending();void dispose();suspended.clear();tabId=0}})
 await win.loadURL(origin+'?scene=island');
 await win.webContents.setVisualZoomLevelLimits(1,1);
}).catch(e=>{console.error(e);app.exit(1)})
