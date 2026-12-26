import {L,translateOwned,currentLanguage,onLanguageChange} from '../owned-locale.js';
import {paths} from './icons.js'
import {bindWindow} from './window.js'
import {createGameCenter} from './game-center.js'

const svg=d=>'<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="'+d+'"/></svg>'
const compass='<svg viewBox="0 0 48 48"><defs><linearGradient id="blue" x2=".6" y2="1"><stop stop-color="#80f5ed"/><stop offset="1" stop-color="#166bdf"/></linearGradient></defs><circle cx="24" cy="24" r="23" fill="url(#blue)"/><circle cx="24" cy="24" r="18" stroke="white" fill="none" stroke-dasharray="1 3"/><path fill="#fff" d="M11 37l8-18 10 10Z"/><path fill="#ff5d3e" d="M37 11l-8 18-10-10Z"/><circle cx="24" cy="24" r="2" fill="#345"/></svg>'
const gameGlyph='<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="gameBlue" x2="1" y2="1"><stop stop-color="#c8e7e2"/><stop offset="1" stop-color="#32768b"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="12" fill="url(#gameBlue)"/><path d="M13 15h22c4 0 7 3 8 8l1 6c1 5-2 8-6 6l-6-5H16l-6 5c-4 2-7-1-6-6l1-6c1-5 4-8 8-8Z" fill="#eaf8f3" stroke="#19485d" stroke-width="1.5"/><path d="M14 19v10M9 24h10" stroke="#24576b" stroke-width="3" stroke-linecap="round"/><circle cx="34" cy="21" r="2.5" fill="#f3a96a"/><circle cx="39" cy="26" r="2.5" fill="#55a6a1"/></svg>'
const domesticDesktopIds=new Set(['douyin','bilibili','xiaohongshu','zhihu','douban','netease-cloud','doubao','deepseek','baidu','4399'])
export function createDesktop(leave){
 const link=document.createElement('link')
 link.rel='stylesheet';link.href='../pc/desktop.css';document.head.append(link)
 const launchpadStyle=document.createElement('link');launchpadStyle.rel='stylesheet';launchpadStyle.href='../pc/desktop-games-17u5.css';document.head.append(launchpadStyle)
 const coverStyle=document.createElement('link');coverStyle.rel='stylesheet';coverStyle.href='../pc/neutral-game-cards-share.css';document.head.append(coverStyle)
 const languageStyle=document.createElement('link');languageStyle.rel='stylesheet';languageStyle.href='../pc/studio-language-17u8.css';document.head.append(languageStyle); 
 const root=document.createElement('div')
 root.id='pc';root.hidden=true;document.body.append(root)
 root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',L('房间电脑'));root.tabIndex=-1
 const shield=document.createElement('div')
 shield.id='r188-pc-shield';shield.hidden=true;shield.tabIndex=-1
 root.before(shield)
 let previousFocus=null,uiHost=null,priorInert=false,engaged=false
 // A click outside the LCD must never ask Island for pointer lock or select a tool.
 // The shield remains up during both dolly animations, including after #pc is hidden.
 for(const name of ['pointerdown','pointerup','click','dblclick','wheel','contextmenu','dragstart']){
  shield.addEventListener(name,e=>{e.preventDefault();e.stopPropagation();if(name==='pointerdown')(root.hidden?shield:root).focus({preventScroll:true})},{passive:false})
 }
 // Keep normal browser defaults (IME, typing, selection, Enter on a button), but
 // do not bubble scene shortcuts/WASD/scroll to Island or its keyboard recorder.
 for(const name of ['keydown','keyup','pointerdown','pointerup','click','dblclick','wheel']){
  root.addEventListener(name,e=>e.stopPropagation())
 }
  // A key-sound pulse only. Never send key, character, text, value or target data.
 root.addEventListener('keydown',e=>{
  if(!engaged||root.hidden||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
  if(!(e.target instanceof HTMLInputElement)&&!(e.target instanceof HTMLTextAreaElement)&&!e.target?.isContentEditable)return;
  if(e.key.length===1||e.code==='Backspace'||e.code==='Delete'||e.code==='Enter')window.dispatchEvent(new CustomEvent('r188:keyboard-tap'));
 });
 function begin(){
  if(engaged)return
  engaged=true;previousFocus=document.activeElement;uiHost=document.querySelector('.sw-root')
  if(uiHost){priorInert=uiHost.inert;uiHost.inert=true}
  shield.hidden=false;shield.focus({preventScroll:true})
 }
 function end(){
  if(!engaged)return
  engaged=false;shield.hidden=true
  if(uiHost)uiHost.inert=priorInert
  if(previousFocus?.isConnected&&previousFocus!==document.body)previousFocus.focus?.({preventScroll:true})
  previousFocus=null;uiHost=null
 }

 root.innerHTML=`
  <div id="desktopLaunchpad">
   <div id="desktopTools">
    <button id="shortcut">${compass}<span>浏览器</span></button>
    <button id="gameLauncher" hidden>${gameGlyph}<span>在线游戏中心</span></button>
   </div>
   <div id="desktopShortcutGroups">
    <section id="desktopSites" aria-label="国内网站"><h2>国内网站</h2><div id="siteShortcuts" aria-label="国内网站快捷方式"></div></section>
    <section id="desktopGames" hidden aria-label="游戏"><h2>游戏</h2><div id="desktopGameShortcuts" aria-label="已验证游戏快捷方式"></div><p>这些入口经本地核验；自动化验收仅记录入口，不保证完整游玩。外链关闭后请自行返回。</p></section>
   </div>
  </div>
  <div id="browser" hidden>
   <div id="titlebar"><div id="tabs"></div><button id="newTab" title="新建标签页 (Ctrl+T)">＋</button>
    <button id="min" title="最小化">─</button><button id="max" title="最大化或还原">□</button><button id="close" title="关闭">×</button></div>
   <div id="tools">
    <button id="back" title="后退" disabled>${svg(paths[0])}</button>
    <button id="next" title="前进" disabled>${svg(paths[0])}</button>
    <button id="reload" title="刷新">${svg(paths[1])}</button>
    <button id="home" title="精选网站">${svg('M3 11 12 3l9 8v10h-7v-7h-4v7H3zm2 1v7h3v-7h8v7h3v-7l-7-6z')}</button>
    <input list="matches" id="addr" autocomplete="off" spellcheck="false" placeholder="输入精选网站地址或搜索名称"><datalist id="matches"></datalist><button id="star" title="收藏本页" disabled>☆</button>
   </div>
   <div id="page"><div id="startPage"><small>H A R B O R　 /　 01</small><strong>精选网站</strong><div id="cards"></div></div>
   <div id="error" hidden></div></div>
   <div id="status" hidden></div>
  </div>
  <div id="studioDock"><button id="task" title="浏览器">${compass}</button><button id="gameTask" title="在线游戏" hidden>${gameGlyph}</button><button id="pcMusic" title="唱片室" style="font-size:23px;width:32px">♫</button><time></time><button id="leave">退出电脑　↗</button></div>`
 const $=s=>root.querySelector('#'+s)
 const send=window.pc.send
 let browsing=false,loading=false,failed=false,timer
 function sync(){
  if(!browsing||failed||root.hidden||$('browser').hidden||root.classList.contains('dragging'))return send('bounds',null)
  const r=$('page').getBoundingClientRect()
  send('bounds',{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)})
 }
 const panel=bindWindow(root,$,sync)
 let browserDormant=false
 const games=createGameCenter(root,window.gameCenter,{beforeCenter:()=>panel.minimize(),beforeGuest:()=>panel.minimize(),onLeaseRequest:()=>{browserDormant=true},restoreDesktopFocus:id=>{if(engaged&&!root.hidden){const b=Array.from($('desktopGameShortcuts').children).find(x=>x.dataset.gameId===id&&!x.disabled);(b||$('gameLauncher')).focus({preventScroll:true})}},notifyDesktop:text=>notice(text)})
 $('gameLauncher').hidden=$('gameTask').hidden=!games
 if(games){$('gameLauncher').onclick=()=>void games.show();$('gameTask').onclick=()=>void games.show()}
 let counter=0
 const fresh=()=>({id:++counter,title:L('精选网站'),url:''})
 let current={...fresh(),id:0},tabs=[current],favorites=[],lastNotice='',lastPageError='';
 // A game may have closed the original native view. Keep only the existing browser
 // tab/allowed-history record; the host attempts normal activation, never claims the
 // old webpage's execution state survived. Do not re-create until game close ack.
 function restoreBrowser(action=()=>panel.restore()){
  const run=()=>{
   if(!engaged||root.hidden)return false;
   games?.hideCenterOnly();
   if(browserDormant){browserDormant=false;if(current.url){
    browsing=true;failed=false;$('startPage').hidden=true;$('error').hidden=true;
    send('activate',{id:current.id,url:current.url});setBusy(true);
   }else home()}
   action();return true;
  };
  if(games?.isBlockingBrowser())return games.closeForBrowser().then(ok=>ok?run():false).catch(()=>false);
  return run();
 }
 function renderTabs(){
  $('tabs').replaceChildren()
  for(const t of tabs){
   const tab=document.createElement('div')
   tab.className='tab'+(t===current?' selected':'')
   tab.innerHTML=compass+'<span></span><button title="关闭标签页">×</button>'
   tab.querySelector('span').textContent=t.url?t.title:L('精选网站');tab.title=tab.querySelector('span').textContent;tab.lastChild.title=L('关闭标签页');tab.lastChild.setAttribute('aria-label',tab.lastChild.title)
   tab.onpointerdown=e=>e.stopPropagation();tab.ondblclick=e=>e.stopPropagation()
   tab.onclick=()=>switchTo(t)
   tab.lastChild.onclick=e=>{e.stopPropagation();remove(t)}
   $('tabs').append(tab)
  }
  $('tabs').children[tabs.indexOf(current)].scrollIntoView({block:'nearest',inline:'nearest'})
  $('star').disabled=!current.url
  $('star').textContent=favorites.some(t=>t.url===current.url)?'★':'☆'
 }
 function switchTo(t,drop){
  if(t===current)return
  current=t;browsing=!!t.url;failed=false
  $('addr').blur();$('addr').value=t.url;$('startPage').hidden=browsing;$('error').hidden=true
  $('back').disabled=$('next').disabled=true
  send('activate',{id:t.id,url:t.url,drop});setBusy(browsing);renderTabs();sync()
 }
 function remove(t){
  if(tabs.length===1)return $('close').click()
  const index=tabs.indexOf(t);tabs.splice(index,1)
  if(t===current)switchTo(tabs[Math.min(index,tabs.length-1)],t.id)
  else{send('discard',t.id);renderTabs()}
 }
 $('newTab').onclick=()=>{
  if(tabs.length>=10)return notice(L('最多打开 10 个标签页'))
  const t=fresh();tabs.push(t);switchTo(t);$('addr').focus()
 }
 $('star').onclick=()=>{
  const found=favorites.find(t=>t.url===current.url)
  if(found)favorites=favorites.filter(t=>t!==found)
  else favorites.push({name:current.title,url:current.url})
  renderCards();renderTabs();notice(found?L('已取消收藏'):L('已加入本次会话的收藏'))
 }
 renderTabs()
 function home(){
  send('home');browsing=false;failed=false;loading=false
  $('addr').value='';current.title=L('精选网站');current.url='';renderTabs()
  $('startPage').hidden=false;$('error').hidden=true
  $('back').disabled=$('next').disabled=true
  setBusy(false)
 }
 function setBusy(on){
  loading=on;$('reload').innerHTML=svg(paths[on?2:1])
  $('reload').title=on?L('停止'):L('刷新');$('tools').classList.toggle('busy',on)
 }
 function notice(text){
  clearTimeout(timer);lastNotice=text;$('status').textContent=translateOwned(text);$('status').hidden=false
  timer=setTimeout(()=>$('status').hidden=true,2900)
 }
 let sites=[]
 function open(url){
  browsing=true;failed=false;$('startPage').hidden=true;$('error').hidden=true
  $('addr').blur();$('addr').value=url;current.url=url;current.title=new URL(url).hostname;renderTabs();setBusy(true);send('open',url);sync()
 }
 function hasNavigation(s,url){
  return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&
   ((s.exactDomains||[]).includes(url.hostname)||(s.domains||[]).some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))
 }
 function siteBadge(s){
  const i=document.createElement('i');i.className='site-badge';
  i.textContent=String(s.name||'?').slice(0,2);
  return i;
 }
 function openShortcut(s){
  // Desktop launchers use only explicitly verified host cards, even in site probe QA.
  if(s.status!=='verified'||!domesticDesktopIds.has(s.id))return;
  if(s.openMode==='external'){
   const req=()=>{if(engaged&&!root.hidden){games?.hideCenterOnly();send('open-external-site',s.id)}};
   if(games?.isBlockingBrowser())void games.closeForBrowser().then(ok=>{if(ok)req()});else req();
   return;
  }
  try{const url=new URL(s.url);if(s.openMode!=='guest'||!hasNavigation(s,url))return notice(L('该网站尚未验证可在虚拟浏览器打开'));
   restoreBrowser(()=>{
    panel.restore();
    const existing=tabs.find(t=>t.url===s.url);
    if(existing){if(existing!==current)switchTo(existing);else if(failed)open(s.url);return}
    if(current.url){
     if(tabs.length>=10)return notice(L('最多 10 个标签页，请先关闭一个'));
     const t=fresh();tabs.push(t);switchTo(t);
    }
    open(s.url);
   });
  }catch{notice(L('站点地址未通过安全校验'))}
 }
 const loginNote=s=>s.status==='verified'&&!s.qaProbe&&s.requiresLogin===true?L('\u9700\u767b\u5f55\uff0c\u767b\u5f55\u540e\u672a\u9a8c'):'';
 function loginBadge(s){const t=loginNote(s);if(!t)return null;const a=document.createElement('small');a.className='siteLoginNote';a.textContent=t;return a;}
 function renderShortcuts(){
  const grid=$('siteShortcuts');grid.replaceChildren();
  for(const s of sites.filter(s=>s.desktop===true&&s.status==='verified'&&!s.qaProbe&&domesticDesktopIds.has(s.id)&&['guest','external'].includes(s.openMode)).sort((a,b)=>(a.desktopOrder??999)-(b.desktopOrder??999))){
   const b=document.createElement('button');b.className='siteShortcut';b.type='button';
   b.title=s.name+' · '+s.url;b.setAttribute('aria-label',L('打开 ')+s.name);
   const name=document.createElement('span');name.textContent=s.name;
   b.append(siteBadge(s),name);const badge=loginBadge(s);if(badge){b.append(badge);b.title+=' - '+loginNote(s);b.setAttribute('aria-label',s.name+' - '+loginNote(s))}b.onclick=()=>openShortcut(s);grid.appendChild(b);
  }
 }
 window.pc.sites().then(list=>{sites=Array.isArray(list)?list.filter(s=>s&&typeof s.name==='string'&&typeof s.url==='string'&&((s.status==='verified'&&['guest','external'].includes(s.openMode))||s.qaProbe===true)):[];renderCards();renderShortcuts()}).catch(()=>{sites=[];renderCards();renderShortcuts()})

 function renderCards(){
  $('cards').replaceChildren();$('matches').replaceChildren()
  for(const s of [...sites,...favorites]){
   const opt=document.createElement('option');opt.value=s.url;opt.label=s.name;$('matches').append(opt)
   const b=document.createElement('button')
   const badge=siteBadge(s)
   b.title=s.name;b.append(badge,(s.qaProbe?L('待测 · '):'')+s.name.slice(0,14));b.onclick=()=>s.openMode==='external'?send('open-external-site',s.id):open(s.url);const loginBadgeEl=loginBadge(s);if(loginBadgeEl){b.append(loginBadgeEl);b.setAttribute('aria-label',s.name+' - '+loginNote(s))}$('cards').append(b)
  }
 }
 $('addr').onfocus=e=>e.target.select()
 $('addr').onkeydown=e=>{
  if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return
  const q=e.target.value.trim().toLowerCase()
  if(!q)return home()
  const site=[...sites,...favorites].find(s=>s.name.toLowerCase().includes(q))
  if(site&&(!q.includes('.')||q===site.name.toLowerCase()))return site.openMode==='external'?send('open-external-site',site.id):open(site.url)
  try{
   const url=new URL(q.includes('://')?e.target.value.trim():'https://'+e.target.value.trim())
   if(url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&sites.some(s=>(s.openMode==='guest'||s.qaProbe===true)&&hasNavigation(s,url)))return open(url.href)
  }catch{}
  notice(L('仅允许访问精选网站，点击主页查看列表'))
 }
 window.pc.listen(s=>{
  if(!s||typeof s!=='object'||s.tabId!==current.id||!engaged||games?.isBlockingBrowser())return
  if(s.exit===true)return leave()
  if(s.keyboardTap===true){if(engaged&&!root.hidden&&!failed&&!root.querySelector('#browser').hidden&&browsing)window.dispatchEvent(new CustomEvent('r188:keyboard-tap'));return}
  if(s.key)return shortcut(s.key)
  if(s.blocked)return notice(L('该地址不在精选网站中'))
  if(Number.isInteger(s.httpStatus)&&s.httpStatus>=400)notice(L('站点返回 HTTP ')+s.httpStatus+L(' · 可能需站点验证或网络受限'))
  if(!browsing)return
  if(s.url?.startsWith('https://')&&!s.error&&!failed){
   current.url=s.url
   if(document.activeElement!==$('addr'))$('addr').value=s.url
  }
  if(s.title)current.title=s.title
  renderTabs()
  if(s.back!==undefined){$('back').disabled=!s.back;$('next').disabled=!s.next}
  if(s.loading!==undefined)setBusy(s.loading)
  if(s.error!==undefined){
   if(s.error&&s.url){current.url=s.url;$('addr').value=s.url}
   failed=!!s.error;$('error').hidden=!failed
   lastPageError=failed?String(s.error):'';$('error').textContent=failed?L('网页未能打开 · ')+L(lastPageError)+L('　请检查网络后刷新'):''
   sync()
  }
 })
 for(const id of ['back','next'])$(id).onclick=()=>send(id)
 $('reload').onclick=()=>{if(browsing)failed?open($('addr').value):send(loading?'stop':'reload')}
 $('home').onclick=home
 $('close').onclick=()=>{send('close');browserDormant=false;current={...fresh(),id:0};tabs=[current];home();panel.close()}
 $('shortcut').ondblclick=()=>restoreBrowser()
 $('shortcut').onkeydown=e=>{if(e.key==='Enter')restoreBrowser()}
 $('task').onclick=()=> $('browser').hidden?restoreBrowser():panel.minimize()
 $('leave').onclick=leave
 $('pcMusic').onclick=()=>window.studio.send('show')
 function shortcut(code){
  if(games?.ownsKeyUI())return;
  if(code==='KeyL'){restoreBrowser(()=>{panel.restore();$('addr').focus();$('addr').select()})}
  if(code==='KeyT'){restoreBrowser(()=>{panel.restore();$('newTab').click()})}
  if(code==='KeyW')remove(current)
  if(code==='KeyR')$('reload').click()
  if(code==='Tab')switchTo(tabs[(tabs.indexOf(current)+1)%tabs.length])
 }
 addEventListener('keydown',e=>{
  if(!engaged||e.isComposing||e.keyCode===229)return
  const take=()=>{e.preventDefault();e.stopImmediatePropagation()}
  if(e.key==='Escape'){take();if(!e.repeat)leave();return}
  if(root.hidden){take();return}
  if(e.ctrlKey&&['KeyL','KeyT','KeyW','KeyR','Tab'].includes(e.code)){take();if(!e.repeat)shortcut(e.code);return}
  if(e.code==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
   const items=Array.from(root.querySelectorAll('button:not([disabled]),input:not([disabled]),[tabindex="0"]')).filter(x=>x.getClientRects().length>0)
   if(!items.length){take();root.focus({preventScroll:true});return}
   const i=items.indexOf(document.activeElement)
   if(i<0||(e.shiftKey&&i===0)||(!e.shiftKey&&i===items.length-1)){take();items[e.shiftKey?items.length-1:0].focus({preventScroll:true})}
  }
  // A native guest can leave host focus on body. Do not then deliver world keys.
  if(!root.contains(e.target)){take();root.focus({preventScroll:true})}
 },true)
 function clock(){root.querySelector('time').textContent=new Date().toTimeString().slice(0,5)}
 clock();setInterval(clock,10000)

 function applyLanguage(){
  root.lang=currentLanguage()==='en'?'en':'zh-CN';
  root.setAttribute('aria-label',L('房间电脑'));
  const text=(sel,z)=>{const n=root.querySelector(sel);if(n)n.textContent=L(z)};
  const attr=(sel,k,z)=>{const n=root.querySelector(sel);if(n)n.setAttribute(k,L(z))};
  for(const [sel,z] of Object.entries({'#shortcut span':'浏览器','#gameLauncher span':'在线游戏中心','#desktopSites h2':'国内网站','#desktopGames h2':'游戏','#desktopGames p':'这些入口经本地核验；自动化验收仅记录入口，不保证完整游玩。外链关闭后请自行返回。','#startPage strong':'精选网站','#leave':'退出电脑　↗'}))text(sel,z);
  for(const [id,z] of Object.entries({desktopSites:'国内网站',siteShortcuts:'国内网站快捷方式',desktopGames:'游戏',desktopGameShortcuts:'已验证游戏快捷方式'}))attr('#'+id,'aria-label',z);
  for(const [id,z] of Object.entries({newTab:'新建标签页 (Ctrl+T)',min:'最小化',max:'最大化或还原',close:'关闭',back:'后退',next:'前进',reload:loading?'停止':'刷新',home:'精选网站',star:'收藏本页',task:'浏览器',gameTask:'在线游戏',pcMusic:'唱片室'})){attr('#'+id,'title',z);attr('#'+id,'aria-label',z)}
  attr('#addr','placeholder','输入精选网站地址或搜索名称');attr('#addr','aria-label','输入精选网站地址或搜索名称');
  for(let i=0;i<tabs.length;i++){const t=tabs[i],n=$('tabs').children[i];if(!n)continue;n.querySelector('span').textContent=t.url?t.title:L('精选网站');n.title=n.querySelector('span').textContent;n.lastChild.title=L('关闭标签页');n.lastChild.setAttribute('aria-label',n.lastChild.title)}
  if(!$('status').hidden)$('status').textContent=translateOwned(lastNotice);
  if(!$('error').hidden)$('error').textContent=L('网页未能打开 · ')+L(lastPageError)+L('　请检查网络后刷新');
  renderCards();renderShortcuts();
 }
 applyLanguage();const offLanguage=onLanguageChange(applyLanguage);
 window.addEventListener('pagehide',offLanguage,{once:true});
 return {
  fit(x,y,w,h){Object.assign(root.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});if(!root.hidden){panel.layout();games?.layout()}},
  begin,end,show(){root.hidden=false;games?.activate();panel.layout();games?.layout();clock();root.focus({preventScroll:true})},
  hide(){root.hidden=true;games?.deactivate();$('close').click();if(engaged)shield.focus({preventScroll:true})}
 }
}
