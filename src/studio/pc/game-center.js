import {L,translateOwned,currentLanguage,onLanguageChange} from '../owned-locale.js';
import {bindWindow} from './window.js';

// These are the seven reviewed entry IDs, not an allowlist or a source of URLs.
// Only the host's already verified catalog can enable a card.
export const GAME_IDS=Object.freeze(['slow-roads','minecraft-classic','townscaper','quarantine','dustwake','rimefall','rolling-start']);
const modeText=m=>L(m==='guest'?L('游戏入口可打开（操控/完整游玩未验证）'):L('系统浏览器官网（未验证游玩）'));
const gameName=c=>currentLanguage()==='en'?c.name.replace(/（[^）]+）$/u,''):c.name;
// Original, generic shortcut pictograms retained as a local fallback. Verified stills have separate provenance.
const shortcutMarks={
 'minecraft-classic':'M24 8 39 17 24 26 9 17Z M9 17v15l15 9 15-9V17 M24 26v15',
 'townscaper':'M8 26 19 16 30 26v14H8Z M24 20 34 10 43 20v20H30 M15 40V30h8v10',
 'dustwake':'M9 34C16 22 27 23 41 14 M7 27c8-9 12-12 28-15 M15 40c9-10 17-12 26-12',
 'rimefall':'M24 7v34 M9 15l30 18 M9 33l30-18 M19 10l5 5 5-5 M19 38l5-5 5 5',
 'rolling-start':'M7 37c5-14 18-22 34-25 M18 38c5-9 13-14 23-17 M28 35l13-5',
};
const shortcutPaints={'minecraft-classic':'#496d63','townscaper':'#ad7955','dustwake':'#9e7550','rimefall':'#527b9a','rolling-start':'#426d79'};
function shortcutIcon(id){
 const icon=el('i',null,undefined,'desktop-game-icon');icon.setAttribute('aria-hidden','true');icon.style.background=shortcutPaints[id]||'#426d79';
 const glyph=shortcutMarks[id]||'M11 16h26l5 18-8 4-7-7h-6l-7 7-8-4Z M17 21v10 M12 26h10 M32 23h1 M37 28h1';
 icon.innerHTML='<svg viewBox="0 0 48 48" focusable="false" aria-hidden="true"><path d="'+glyph+'" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
 return icon;
}
function coverMedia(id){
 const media=el('span',null,undefined,'game-cover-media');media.setAttribute('aria-hidden','true');
 media.append(shortcutIcon(id));return media;
}
const validMode=v=>v==='guest'||v==='external';
const leaseOK=v=>Number.isSafeInteger(v)&&v>0;
const guestStatus=new Set(['loading','entry-opened','focused','closed','error','rejected']);
export function approvedCatalog(list){
 const out=[],seen=new Set();
 if(!Array.isArray(list))return out;
 for(const item of list){
  if(!item||!GAME_IDS.includes(item.id)||seen.has(item.id)||typeof item.name!=='string'||!item.name.trim()||item.name.length>100||!validMode(item.openMode))continue;
  if(item.qaProbe===true||(item.releaseStatus!==undefined&&item.releaseStatus!=='verified')||(item.status!==undefined&&item.status!=='verified'))continue;
  seen.add(item.id);out.push({id:item.id,name:item.name.trim(),openMode:item.openMode,playVerified:item.playVerified===true,entryOnly:item.entryOnly===true});
 }
 return out.sort((a,b)=>GAME_IDS.indexOf(a.id)-GAME_IDS.indexOf(b.id));
}
export function cleanGameRecord(raw){
 if(raw?.status!=='ok'||!Array.isArray(raw.favorites)||!Array.isArray(raw.recent))return {status:'unavailable',favorites:[],recent:[]};
 const favorites=[...new Set(raw.favorites.filter(id=>GAME_IDS.includes(id)))];
 const recent=[],seen=new Set();
 for(const r of raw.recent){
  if(!r||!GAME_IDS.includes(r.id)||seen.has(r.id)||!['entry-opened','external-requested'].includes(r.kind)||!Number.isSafeInteger(r.time)||r.time<0||r.time>8640000000000000)continue;
  seen.add(r.id);recent.push({id:r.id,kind:r.kind,time:r.time});
 }
 return {status:'ok',favorites,recent};
}
const el=(tag,id,text,cls)=>{
 const n=document.createElement(tag);if(id)n.id=id;if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
};
const button=(id,text,cls)=>{const n=el('button',id,text,cls);n.type='button';return n};
const title=(node,title)=>{node.title=title;node.setAttribute('aria-label',title)};
const fmt=t=>new Date(t).toLocaleString(currentLanguage()==='en'?'en-US':'zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const bridgeOK=bridge=>!!bridge&&['catalog','record','request','close','focus','bounds','favorite','clear','listen'].every(k=>typeof bridge[k]==='function');

/**
 * The center is local HTML, not an iframe. A second local window shell is re-used
 * only after the previous game's native lease has actually been closed.
 * One existing bindWindow manager per shell, no per-game window listeners.
 */
export function createGameCenter(root,bridge,{beforeCenter=()=>{},beforeGuest=()=>{},onLeaseRequest=()=>{},restoreDesktopFocus=()=>{},notifyDesktop=()=>{}}={}){
 if(!bridgeOK(bridge))return null;
 const taskButton=root.querySelector('#gameTask'),desktopSection=root.querySelector('#desktopGames'),desktopGrid=root.querySelector('#desktopGameShortcuts');
 const catalogPanel=el('section','gameCenter',undefined,'r188-subwindow game-center');catalogPanel.hidden=true;
 catalogPanel.setAttribute('role','dialog');catalogPanel.setAttribute('aria-label',L('在线游戏中心'));catalogPanel.tabIndex=-1;
 const cb=el('header','gameCenterTitlebar',undefined,'game-window-titlebar'),ct=el('strong',null,L('在线游戏')),cnt=el('small','gameVerifiedCount',L('0 个已验证入口'));
 const cMin=button('gameCenterMin','─'),cMax=button('gameCenterMax','□'),cClose=button('gameCenterClose','×');
 title(cMin,L('最小化游戏中心'));title(cMax,L('最大化或还原游戏中心'));title(cClose,L('关闭游戏中心'));
 cb.append(ct,cnt,cMin,cMax,cClose);
 const scroll=el('div','gameCenterContent',undefined,'game-center-content'),summary=el('p',null,L('这些游戏入口已经本地核验；图标为中性原创几何标记。虚拟游戏一次只能运行一个，关闭后不会保留网页运行进度。'),'game-center-summary'),notice=el('p','gameCenterNotice','', 'game-center-notice');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
 const favHeading=el('h3',null,L('收藏')),favs=el('div','gameFavorites',undefined,'game-short-list');
 const listHeading=el('h3',null,L('全部已验证游戏')),grid=el('div','gameCatalog',undefined,'game-center-grid');
 const recentHeading=el('h3',null,L('最近打开')),recent=el('div','gameRecents',undefined,'game-short-list');
 const clearBox=el('div','gameClearControls',undefined,'game-clear-controls'),clearRecent=button('gameClearRecent',L('清空最近打开记录')),clearAll=button('gameClearAll',L('清空游戏中心全部记录')),cancelClear=button('gameCancelClear',L('取消'));cancelClear.hidden=true;
 clearBox.append(clearRecent,clearAll,cancelClear);scroll.append(summary,notice,favHeading,favs,listHeading,grid,recentHeading,recent,clearBox);catalogPanel.append(cb,scroll);
 const shell=el('section','gameWindow',undefined,'r188-subwindow game-window');shell.hidden=true;shell.tabIndex=-1;shell.setAttribute('role','dialog');shell.setAttribute('aria-label',L('独立游戏窗口'));
 const gb=el('header','gameWindowTitlebar',undefined,'game-window-titlebar'),gameHeading=el('strong','gameWindowName',L('在线游戏')),gStatus=el('small','gameWindowStatus','');gStatus.setAttribute('aria-live','polite');
 const gBack=button('gameWindowBack',L('返回目录')),gMax=button('gameWindowMax','□'),gClose=button('gameWindowClose','×');title(gBack,L('关闭当前游戏并返回游戏中心'));title(gMax,L('最大化或还原游戏窗口'));title(gClose,L('关闭当前游戏并返回桌面'));
 gb.append(gameHeading,gStatus,gBack,gMax,gClose);
 const bar=el('div','gameWindowControls',undefined,'game-window-controls'),focus=button('gameFocus',L('进入游戏操作')),hint=el('span',null,L('游戏内 Esc 由游戏处理；请使用窗口关闭按钮或桌面“退出电脑”。'));bar.append(focus,hint);
 const viewport=el('div','gameViewport',undefined,'game-viewport'),placeholder=el('div','gameViewportPlaceholder',L('等待宿主允许此入口。'),'game-viewport-placeholder');viewport.append(placeholder);shell.append(gb,bar,viewport);
 root.append(catalogPanel,shell);
 // Both managers use the existing browser's layout/drag/resize implementation.
 const centerPanel=bindWindow(root,k=>({browser:catalogPanel,task:taskButton,titlebar:cb,min:cMin,max:cMax}[k]),()=>{});
 const gamePanel=bindWindow(root,k=>({browser:shell,task:taskButton,titlebar:gb,min:gBack,max:gMax}[k]),syncBounds);
 let engaged=false,epoch=0,catalog=[],record={status:'unavailable',favorites:[],recent:[]},recordVersion=0,recordBusy=false,recordDirty=false,confirmClear=false;
 let active=null,transition=null,nativeTransition=null,lastBounds=null;
 let catalogVersion=0,desktopLaunchId=null,desktopFocusPending=false,desktopSignature='';
 const pendingEvents=new Map(); // bounded host lease→latest event only during a request ack
 const cardFor=id=>catalog.find(c=>c.id===id);
 const current=t=>engaged&&epoch===t&&!root.hidden;
 let currentNotice=''; const msg=t=>{currentNotice=t;notice.textContent=translateOwned(t)};
 const busy=()=>!!transition;
 function focusDesktop(){if(busy()){desktopFocusPending=true;return}restoreDesktopFocus(desktopLaunchId)}
 function flushDesktopFocus(){if(desktopFocusPending){desktopFocusPending=false;if(!active&&catalogPanel.hidden)restoreDesktopFocus(desktopLaunchId)}}
 function paintDesktop(){
  if(!desktopGrid||!desktopSection)return;
  desktopSection.hidden=!catalog.length;
  const signature=JSON.stringify([currentLanguage(),catalog.map(({id,name,openMode})=>[id,name,openMode])]);
  if(signature!==desktopSignature){
   desktopSignature=signature;const focused=document.activeElement?.dataset?.gameId;
   desktopGrid.replaceChildren();
   for(const c of catalog){
    const b=button(undefined,undefined,'desktop-game-shortcut');b.dataset.gameId=c.id;
    const hint=c.openMode==='external'?L('系统浏览器 · 仅官网'):L('独立游戏窗 · 仅入口');
    title(b,L('打开 ')+gameName(c)+' · '+modeText(c.openMode)+(c.openMode==='external'?L('。关闭外部窗口后自行返回虚拟电脑。'):''));
    b.append(coverMedia(c.id),el('span',null,gameName(c),'desktop-game-name'),el('small',null,hint,'desktop-game-mode '+c.openMode));
    b.onclick=()=>void launch(c.id,true);desktopGrid.append(b);
   }
   if(focused){const b=Array.from(desktopGrid.children).find(x=>x.dataset.gameId===focused);if(b&&!busy()&&engaged)b.focus({preventScroll:true})}
  }
  for(const b of desktopGrid.children)b.disabled=busy()||!engaged;
 }
 async function refreshCatalog(){
  const n=++catalogVersion;
  try{const list=await bridge.catalog();if(!engaged||root.hidden||n!==catalogVersion)return false;catalog=approvedCatalog(list);paint();return true}
  catch{if(engaged&&!root.hidden&&n===catalogVersion){catalog=[];record={status:'unavailable',favorites:[],recent:[]};paint()}return false}
 }
 const sameLease=(p,a=active)=>a&&p?.gameId===a.id&&p.mode==='guest'&&leaseOK(p.lease)&&p.lease===a.lease;
 const initialLease=(p,a=active)=>a&&p?.gameId===a.id&&p.mode==='guest'&&leaseOK(p.lease)&&guestStatus.has(p.status);
 function showStatus(){
  if(!active){gStatus.textContent='';focus.disabled=true;return}
  gameHeading.textContent=gameName(active);shell.dataset.gameId=active.id;shell.setAttribute('aria-label',gameName(active)+L(' 游戏窗口'));
  const status=active.closing?'closing':active.status;
  const messages={requesting:L('正在请求打开'),loading:L('官方入口加载中'),ready:L('官方入口已打开'),closing:L('正在关闭当前游戏'),error:L('入口未能打开')};
  gStatus.textContent=messages[status]||L('等待入口状态');
  placeholder.textContent=status==='error'?L('无法确认官方入口可用。请关闭此窗口，返回游戏中心重试。'):status==='closing'?L('正在等待实际游戏窗口关闭…'):L('正在等待经过验证的官方入口。');
  placeholder.hidden=status==='ready';focus.disabled=status!=='ready'||!active.lease||active.closing;
  gBack.disabled=active.closing;gClose.disabled=active.closing;
 }
 function syncBounds(){
  const a=active;if(!a||!leaseOK(a.lease))return;
  let bounds=null;
  if(engaged&&!root.hidden&&!shell.hidden&&!root.classList.contains('dragging')&&!a.closing&&['loading','ready'].includes(a.status)){
   const r=viewport.getBoundingClientRect();
   const b={x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)};
   if(Object.values(b).every(Number.isSafeInteger)&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0)bounds=b;
  }
  const stamp=a.lease+':'+JSON.stringify(bounds);if(lastBounds===stamp)return;
  lastBounds=stamp;
  try{Promise.resolve(bridge.bounds(a.id,bounds)).catch(()=>{if(active===a&&lastBounds===stamp)lastBounds=null})}
  catch{if(active===a)lastBounds=null}
 }
 function hideNative(a){
  if(!a||!leaseOK(a.lease))return Promise.resolve();
  lastBounds=a.lease+':null';try{return Promise.resolve(bridge.bounds(a.id,null)).catch(()=>{})}catch{return Promise.resolve()}
 }
 function paint(){
  paintDesktop();
  const unavailable=record.status!=='ok';
  cnt.textContent=catalog.length+L(' 个已验证入口');
  grid.replaceChildren();recent.replaceChildren();favs.replaceChildren();clearRecent.disabled=unavailable||recordBusy;clearAll.disabled=unavailable||recordBusy;
  cancelClear.hidden=!confirmClear;clearAll.textContent=confirmClear?L('确认清空游戏中心收藏和打开记录'):L('清空游戏中心全部记录');
  if(!catalog.length)grid.append(el('p',null,L('暂时没有通过实际测试的游戏入口。待验证、不可用的项目不会显示。'),'game-empty'));
  for(const c of catalog){
   const card=el('article',undefined,undefined,'game-catalog-card');card.dataset.gameId=c.id;
   const name=el('strong',null,gameName(c)),mode=el('span',null,modeText(c.openMode),'game-mode '+c.openMode);
   const acts=el('div',undefined,undefined,'game-card-actions'),open=button(undefined,c.openMode==='guest'?L('打开虚拟游戏窗口'):L('请求外部打开'),'game-open-action'),star=button(undefined,record.favorites.includes(c.id)?L('★ 已收藏'):L('☆ 收藏'),'game-star-action');
   open.setAttribute('aria-label',L('打开 ')+gameName(c)+' · '+modeText(c.openMode));open.disabled=busy();open.onclick=()=>void launch(c.id);
   star.disabled=unavailable||recordBusy;star.setAttribute('aria-pressed',String(record.favorites.includes(c.id)));star.onclick=()=>void changeRecord(()=>bridge.favorite(c.id,!record.favorites.includes(c.id)),L('已更新游戏收藏'));
   const coverButton=button(undefined,undefined,'game-cover-button');coverButton.append(coverMedia(c.id));
   title(coverButton,L('打开 ')+gameName(c)+' · '+modeText(c.openMode)+(c.openMode==='external'?L('。关闭外部窗口后自行返回虚拟电脑。'):''));
   coverButton.disabled=busy();coverButton.onclick=()=>void launch(c.id);
   acts.append(open,star);card.append(coverButton,name,mode);
   if(c.id==='townscaper'&&c.openMode==='external'){const explanation=el('small',null,L('官方试玩页可达、完整游戏运行/操控未验。关闭外部窗口后自行回虚拟电脑。'),'game-external-explanation');mode.title=explanation.textContent;open.title=explanation.textContent;card.append(explanation)}
   card.append(acts);grid.append(card);
  }
  if(unavailable){
   favs.append(el('p',null,L('游戏收藏暂不可读取，原记录未清除。'),'game-empty'));
   recent.append(el('p',null,L('最近记录暂不可读取，请稍后重新打开。'),'game-empty'));return
  }
  let favN=0;
  for(const id of record.favorites){const c=cardFor(id);if(!c)continue;const b=button(undefined,gameName(c),'game-favorite');b.disabled=busy();b.onclick=()=>void launch(c.id);favs.append(b);favN++}
  if(!favN)favs.append(el('p',null,L('暂无可用收藏。'),'game-empty'));
  let recN=0;
  for(const r of record.recent){const c=cardFor(r.id);if(!c)continue;
   const row=el('div',undefined,undefined,'game-recent-row'),b=button(undefined,gameName(c),'game-recent-name'),detail=el('span',null,(r.kind==='entry-opened'?L('入口已打开'):L('外部打开请求'))+' · '+fmt(r.time));
   b.disabled=busy();b.onclick=()=>void launch(c.id);row.append(b,detail);recent.append(row);recN++;
  }
  if(!recN)recent.append(el('p',null,L('暂无已经确认的打开记录。'),'game-empty'));
 }
 async function refreshRecord(t=epoch){
  if(recordBusy){recordDirty=true;return}
  const n=++recordVersion;
  try{const value=cleanGameRecord(await bridge.record());if(current(t)&&n===recordVersion){record=value;paint()}}
  catch{if(current(t)&&n===recordVersion){record={status:'unavailable',favorites:[],recent:[]};paint()}}
 }
 async function changeRecord(action,message){
  if(recordBusy||record.status!=='ok'||!engaged||catalogPanel.hidden)return;
  recordBusy=true;recordVersion++;const t=epoch;confirmClear=false;paint();
  const work=(async()=>{
   try{const value=cleanGameRecord(await action());if(current(t)){record=value;msg(value.status==='ok'?message:L('记录写入未确认，原记录不会被本界面伪造或清空。'))}}
   catch{if(current(t)){msg(L('游戏记录操作未确认，请稍后重试。'))}}
   finally{recordBusy=false;if(current(t))paint();if(recordDirty&&engaged){recordDirty=false;void refreshRecord()}}
  })();await work;
 }
 clearRecent.onclick=()=>void changeRecord(()=>bridge.clear('recent'),L('已清空游戏中心最近记录；收藏和海岛存档不变。'));
 clearAll.onclick=()=>{if(recordBusy||record.status!=='ok')return;if(!confirmClear){confirmClear=true;msg(L('再次确认，仅清除游戏中心收藏和最近打开记录，不影响海岛或钓鱼存档。'));paint();return}void changeRecord(()=>bridge.clear('all'),L('游戏中心记录已清空；海岛与钓鱼存档不变。'))};
 cancelClear.onclick=()=>{confirmClear=false;msg(L('已取消清除。'));paint()};
 function run(fn,native=false,onError=msg){
  if(transition)return Promise.resolve(false);
  const t=epoch;
  let work;
  work=Promise.resolve().then(()=>fn(t)).catch(()=>{if(current(t))onError(L('游戏打开操作未确认，请稍后重试。'));return false}).finally(()=>{if(nativeTransition===work)nativeTransition=null;if(transition===work){transition=null;if(engaged){paint();flushDesktopFocus()}}});
  transition=work;if(native)nativeTransition=work;paint();return work;
 }
 function resetShell(){
  active=null;lastBounds=null;pendingEvents.clear();delete shell.dataset.gameId;gamePanel.close();showStatus();
 }
 function consume(p,a=active){
  if(!a||!sameLease(p,a)||!guestStatus.has(p.status))return;
  if(p.status==='closed'){
   if(a.closing){a.hostClosed=true;return}
   resetShell();if(engaged&&!root.hidden){focusDesktop();msg(L('当前游戏窗口已经关闭。'))}return;
  }
  if(a.closing)return;
  if(p.status==='entry-opened'){a.status='ready';void refreshRecord()}
  else if(p.status==='loading'&&a.status==='requesting')a.status='loading';
  else if(p.status==='error'||p.status==='rejected'){a.status='error';void hideNative(a)}
  showStatus();syncBounds();
 }
 const unsubscribe=bridge.listen(p=>{
  if(!engaged||!p||typeof p!=='object')return;
  const c=cardFor(p.gameId);
  if(p.mode==='external'&&p.status==='external-requested'&&c?.openMode==='external'){
   if(!catalogPanel.hidden)msg(L('已向系统浏览器发送打开请求；不表示网站已加载或游戏已运行。'));
   void refreshRecord();return;
  }
  if(!initialLease(p))return;if(active.closing&&p.status!=='closed')return;
  if(active.lease==null){if(pendingEvents.size<8)pendingEvents.set(p.lease,p);return}
  consume(p);
 });
 async function openCenter(t,refresh=true){
  if(!current(t))return false;
  desktopLaunchId=null;desktopFocusPending=false;beforeCenter();confirmClear=false;centerPanel.restore();cClose.focus({preventScroll:true});
  if(!refresh){paint();return true}
  msg(L('正在获取已验证入口…'));
  const ok=await refreshCatalog();if(!current(t)||catalogPanel.hidden)return false;
  msg(ok?(catalog.length?L('只展示经过实际核验的入口。'):L('暂时没有通过实际核验的游戏。')):L('游戏中心暂不可用，未打开任何外部内容。'));
  paint();if(ok)await refreshRecord(t);
  return current(t);
 }
 async function closeActual(t){
  const a=active;if(!a)return true;
  a.closing=true;showStatus();await hideNative(a);
  let p;
  try{p=await bridge.close(a.id)}catch{p=null}
  if(!current(t)||active!==a)return false;
  if((p?.status==='closed'&&p.gameId===a.id&&(!leaseOK(a.lease)||p.lease===a.lease))||a.hostClosed){resetShell();focusDesktop();return true}
  a.closing=false;a.status='error';showStatus();gStatus.textContent=L('关闭尚未确认，请重试或退出电脑。');return false;
 }
 async function release(dest){
  // Wait a previous transition before starting the next native lease operation.
  if(transition){try{await transition}catch{}}
  if(!engaged||root.hidden)return false;
  return run(async t=>{
   if(!await closeActual(t)||!current(t))return false;
   centerPanel.close();
   if(dest==='center')return openCenter(t,true);
   if(dest==='desktop')focusDesktop();return true;
  },true);
 }
 async function launch(id,fromDesktop=false){
  const card=cardFor(id);if(!card||busy()||!engaged||root.hidden||(!fromDesktop&&catalogPanel.hidden))return false;
  desktopLaunchId=fromDesktop?id:null;
  const report=message=>{msg(message);if(fromDesktop)notifyDesktop(message)};
  return run(async t=>{
   if(active&&!await closeActual(t))return false;
   if(!current(t))return false;
   confirmClear=false;
   if(card.openMode==='external'){
    if(fromDesktop){beforeCenter();centerPanel.close();focusDesktop()}
    const p=await bridge.request(card.id,'external');if(!current(t))return false;
    if(p?.gameId===card.id&&p.mode==='external'&&p.status==='external-requested'){report(L('已请求系统浏览器打开。此回执不代表页面成功加载或已开始游玩。')+(fromDesktop?L('关闭外部窗口后请自行返回。'):''));await refreshRecord(t);return true}
    report(L('外部打开请求未确认，未登记已游玩。'));return false;
   }
   // Native guest slot transfers only after a previous game's actual close ack.
   // Host records legitimate old browser history; restoring it is an attempt, not a preserved running page.
   beforeGuest();onLeaseRequest();centerPanel.minimize();
   const a={id:card.id,name:card.name,lease:null,status:'requesting',closing:false,hostClosed:false};
   active=a;lastBounds=null;pendingEvents.clear();showStatus();gamePanel.restore();gClose.focus({preventScroll:true});
   let p;try{p=await bridge.request(card.id,'guest')}catch{p=null}
   if(!current(t)||active!==a)return false;
   if(!initialLease(p,a)||p.status==='closed'||p.status==='rejected'){
    // A rejected/lost reply never licenses a new guest when the old outcome is uncertain.
    // If the host announced a lease before its promise failed, close that exact owner first.
    const early=[...pendingEvents.values()].at(-1);
    if(initialLease(p,a))a.lease=p.lease;else if(initialLease(early,a))a.lease=early.lease;
    // The host's explicit policy rejection has no created lease; all ambiguous replies
    // still require an actual close acknowledgment before permitting another guest.
    if(!leaseOK(a.lease)&&p?.status==='rejected'&&p.gameId===a.id&&['not-verified','cancelled'].includes(p.reason)){resetShell();focusDesktop()}
    else if(!await closeActual(t)||!current(t))return false;
    if(fromDesktop){centerPanel.close();focusDesktop()}else await openCenter(t,false);report(L('未获得有效的虚拟游戏窗口，不能确认入口已打开。'));return false;
   }
   a.lease=p.lease;a.status='loading';
   consume(p,a);const early=pendingEvents.get(a.lease);pendingEvents.clear();if(early)consume(early,a);
   if(active===a){showStatus();syncBounds();return a.status!=='error'}
   return false;
  },card.openMode==='guest',message=>{report(message);if(fromDesktop&&!active)focusDesktop()});
 }
 focus.onclick=()=>{const a=active;if(!a||a.status!=='ready'||!leaseOK(a.lease)||!engaged)return;
  Promise.resolve(bridge.focus(a.id)).then(p=>{if(active===a&&sameLease(p,a)&&p.status==='focused')gStatus.textContent=L('已聚焦游戏入口');}).catch(()=>{if(active===a)gStatus.textContent=L('游戏焦点未确认，请点击窗口。')})
 };
 gBack.onclick=()=>void release('center');gClose.onclick=()=>void release('desktop');
 cMin.onclick=()=>{confirmClear=false;centerPanel.minimize();focusDesktop()};
 cClose.onclick=()=>{confirmClear=false;centerPanel.close();focusDesktop()};
 function activate(){engaged=true;epoch++;catalog=[];record={status:'unavailable',favorites:[],recent:[]};desktopLaunchId=null;desktopFocusPending=false;paint();void refreshCatalog()}
 function deactivate(){
  engaged=false;epoch++;recordVersion++;catalogVersion++;catalog=[];desktopLaunchId=null;desktopFocusPending=false;confirmClear=false;paintDesktop();
  const old=active,pending=transition;auditClose(old);
  // PC's existing close/leave IPC also disposes the native game. Never leave an overlay visible.
  resetShell();centerPanel.close();recordVersion++;
  if(pending||old){
   let tail;tail=Promise.allSettled([pending,old?hideAndClose(old):null]).finally(()=>{if(nativeTransition===tail)nativeTransition=null;if(transition===tail){transition=null;if(engaged)paint()}});transition=tail;if(old||nativeTransition)nativeTransition=tail;
  }
 }
 function auditClose(a){if(!a)return;a.closing=true;void hideNative(a)}
 async function hideAndClose(a){try{await bridge.close(a.id)}catch{}}
 function hideCenterOnly(){if(!active&&!nativeTransition){epoch++;centerPanel.close();confirmClear=false}}
 function show(){if(!engaged||root.hidden)return Promise.resolve(false);if(!catalogPanel.hidden&&!active){desktopLaunchId=null;centerPanel.restore();return Promise.resolve(true)}return active||transition?release('center'):run(t=>openCenter(t,true))}
 function layout(){centerPanel.layout();gamePanel.layout()}
 function applyLanguage(){

 catalogPanel.lang=shell.lang=currentLanguage()==='en'?'en':'zh-CN';
 catalogPanel.setAttribute('aria-label',L('在线游戏中心'));if(!active)shell.setAttribute('aria-label',L('独立游戏窗口'));
 for(const [n,z] of [[ct,'在线游戏'],[summary,'这些游戏入口已经本地核验；图标为中性原创几何标记。虚拟游戏一次只能运行一个，关闭后不会保留网页运行进度。'],[favHeading,'收藏'],[listHeading,'全部已验证游戏'],[recentHeading,'最近打开'],[clearRecent,'清空最近打开记录'],[cancelClear,'取消'],[gBack,'返回目录'],[focus,'进入游戏操作'],[hint,'游戏内 Esc 由游戏处理；请使用窗口关闭按钮或桌面“退出电脑”。']])n.textContent=L(z);
 for(const [n,z] of [[cMin,'最小化游戏中心'],[cMax,'最大化或还原游戏中心'],[cClose,'关闭游戏中心'],[gBack,'关闭当前游戏并返回游戏中心'],[gMax,'最大化或还原游戏窗口'],[gClose,'关闭当前游戏并返回桌面']])title(n,L(z));
 if(!active){gameHeading.textContent=L('在线游戏');placeholder.textContent=L('等待宿主允许此入口。')}else{const old=gStatus.textContent;showStatus();if(old===L('已聚焦游戏入口')||old==='已聚焦游戏入口'||old==='Game entry focused'||old==='关闭尚未确认，请重试或退出电脑。'||old==='Closure not confirmed. Retry or exit the computer.'||old==='游戏焦点未确认，请点击窗口。'||old==='Game focus not confirmed; click the window.')gStatus.textContent=translateOwned(old)}
 notice.textContent=translateOwned(currentNotice);paint();
 if(engaged&&!root.hidden)layout();
 }
 const offLanguage=onLanguageChange(applyLanguage);applyLanguage();
 function destroy(){deactivate();offLanguage();if(typeof unsubscribe==='function')unsubscribe();catalogPanel.remove();shell.remove()}
 return {activate,deactivate,layout,destroy,show,closeForBrowser:()=>release('browser'),hideCenterOnly,isBlockingBrowser:()=>!!active||!!nativeTransition,ownsKeyUI:()=>!!active||!catalogPanel.hidden,gameActive:()=>!!active,element:catalogPanel,gameElement:shell};
}

