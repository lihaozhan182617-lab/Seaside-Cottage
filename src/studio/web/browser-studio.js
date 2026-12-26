import {tr,onLanguageChange} from '../../ui/locale.ts';
import catalog from './catalog.json';
import './browser-studio.css';

// Exact public release-evidence-pinned entries, no remote assets or arbitrary navigation.
const records=[...catalog.sites.map(r=>({...r,kind:'site'})),...catalog.games.map(r=>({...r,kind:'game'}))];
const byId=new Map(records.map(r=>[r.id,r]));
const english={wikipedia:'Wikipedia',douyin:'Douyin',bilibili:'Bilibili',xiaohongshu:'Xiaohongshu',zhihu:'Zhihu',douban:'Douban','netease-cloud':'NetEase Cloud Music',doubao:'Doubao',baidu:'Baidu','minecraft-classic':'Minecraft Classic',townscaper:'Townscaper',dustwake:'Dustwake',rimefall:'Rimefall','rolling-start':'Rolling Start'};
const name=r=>tr(r.name,english[r.id]||r.name);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
const button=(text,fn)=>{const b=el('button','web-btn',text);b.type='button';b.addEventListener('click',fn);return b};
const safeUrl=address=>{try{const u=new URL(address);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}};
function readList(key){try{const list=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(list)?[...new Set(list.filter(id=>typeof id==='string'&&byId.has(id)))].slice(0,16):[]}catch{return []}}
function writeList(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
const scope=['pointerdown','pointerup','click','dblclick','wheel','contextmenu','dragstart'];

export function createWebDesktop(leave,openMusic){
 const root=el('div','r188-web-desktop');root.id='pc';root.hidden=true;root.tabIndex=-1;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');document.body.append(root);
 const shield=el('div','web-shield');shield.hidden=true;shield.tabIndex=-1;root.before(shield);
 for(const type of scope){
   shield.addEventListener(type,e=>{e.preventDefault();e.stopPropagation();if(type==='pointerdown')(root.hidden?shield:root).focus({preventScroll:true})},{passive:false});
   root.addEventListener(type,e=>e.stopPropagation());
 }
 root.addEventListener('keydown',e=>e.stopPropagation());root.addEventListener('keyup',e=>e.stopPropagation());
 let engaged=false,prevFocus,uiHost,priorInert=false;
 let favorite=readList('r188-web-favorite.v1'),recent=readList('r188-web-clicked-links.v1');
 const title=el('h2','web-title'),note=el('p','web-note'),header=el('header','web-header'),top=el('div','web-header-actions'),music=button('',openMusic),exit=button('',leave);
 header.append(title,top);top.append(music,exit);root.append(header,note);
 const contents=el('main','web-content');root.append(contents);
 const favTitle=el('h3'),favGrid=el('div','web-grid'),recentTitle=el('h3'),recentGrid=el('div','web-grid'),sitesTitle=el('h3'),siteGrid=el('div','web-grid'),gameTitle=el('h3'),gameGrid=el('div','web-grid');
 contents.append(favTitle,favGrid,recentTitle,recentGrid,sitesTitle,siteGrid,gameTitle,gameGrid);
 const status=el('p','web-status');status.setAttribute('role','status');root.append(status);
 const favoriteButtons=new Map();
 function syncStar(){for(const [id,buttons] of favoriteButtons)for(const b of buttons){const on=favorite.includes(id);b.textContent=on?'★':'☆';b.title=on?tr('取消收藏','Remove favorite'):tr('收藏链接','Favorite link');b.setAttribute('aria-label',b.title+' '+name(byId.get(id)));b.setAttribute('aria-pressed',String(on))}}
 function renderLists(){
   // Persist only approved IDs; never save URLs, page text, cookies, accounts or visit success.
   for(const [id,buttons] of favoriteButtons)favoriteButtons.set(id,buttons.filter(b=>b.isConnected&&!favGrid.contains(b)&&!recentGrid.contains(b)));
   favGrid.replaceChildren();recentGrid.replaceChildren();
   for(const [grid,ids] of [[favGrid,favorite],[recentGrid,recent]]){for(const id of ids){const r=byId.get(id);if(r)grid.append(card(r))}if(!ids.length)grid.append(el('p','web-empty',tr('暂无','None yet')))}
   syncStar();
 }
 function recordLink(e,r){
   if(!e.isTrusted||(e.type==='auxclick'&&e.button!==1))return;
   recent=[r.id,...recent.filter(id=>id!==r.id)].slice(0,8);writeList('r188-web-clicked-links.v1',recent);
   status.textContent=tr('已记录你点击的外部链接；是否打开成功由浏览器和网站决定。','Link click recorded; opening depends on your browser and the website.');
   setTimeout(renderLists,0);
 }
 function card(r){
   const box=el('article','web-card'),a=el('a','web-link'),url=safeUrl(r.url);if(!url)return box;
   a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
   const mark=el('span','web-mark',r.kind==='game'?'▷':'↗');mark.setAttribute('aria-hidden','true');
   a.append(mark,el('span','web-label',name(r)),el('small','web-hint',r.requiresLogin?tr('可能需要登录 · 新标签','May require sign-in · new tab'):tr('在新标签打开','Open in new tab')));box.append(a);
   a.addEventListener('click',e=>recordLink(e,r));a.addEventListener('auxclick',e=>recordLink(e,r));
   const star=button('☆',()=>{favorite=favorite.includes(r.id)?favorite.filter(id=>id!==r.id):[r.id,...favorite].slice(0,16);writeList('r188-web-favorite.v1',favorite);renderLists();if(star.isConnected)star.focus({preventScroll:true});else root.focus({preventScroll:true})});
   star.classList.add('web-star');box.append(star);const bs=favoriteButtons.get(r.id)||[];bs.push(star);favoriteButtons.set(r.id,bs);return box;
 }
 function render(){
   title.textContent=tr('海边小屋 · 房间电脑','Seaside Cottage · Room computer');root.setAttribute('aria-label',title.textContent);
   note.textContent=tr('网页模式：网站及游戏入口在浏览器新标签打开；不在小屋内模拟网页加载，也不验证登录或完整游戏游玩。','Web mode: websites and game entries open in a new browser tab. This is not an embedded browser and does not verify login or full gameplay.');
   music.textContent=tr('唱片室','Record room');exit.textContent=tr('返回房间','Back to the room');
   favTitle.textContent=tr('收藏','Favorites');recentTitle.textContent=tr('最近点击的链接','Recently clicked links');
   sitesTitle.textContent=tr('精选网站','Featured websites');gameTitle.textContent=tr('游戏入口','Game entries');
   status.textContent='';favoriteButtons.clear();siteGrid.replaceChildren();gameGrid.replaceChildren();
   for(const r of records.filter(r=>r.kind==='site').sort((a,b)=>(a.desktopOrder??99)-(b.desktopOrder??99)))siteGrid.append(card(r));
   for(const r of records.filter(r=>r.kind==='game'))gameGrid.append(card(r));renderLists();
 }
 const offLanguage=onLanguageChange(render);render();
 addEventListener('keydown',e=>{
   if(!engaged||e.isComposing||document.querySelector('#web-record-room[open]'))return;
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)leave();return}
   if(root.hidden||!root.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();(root.hidden?shield:root).focus({preventScroll:true});return}
   if(e.key==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
     const focusable=[...root.querySelectorAll('button:not([disabled]),a[href]')].filter(n=>n.getClientRects().length);
     const i=focusable.indexOf(document.activeElement);
     if(focusable.length&&(i<0||(e.shiftKey?i===0:i===focusable.length-1))){e.preventDefault();e.stopImmediatePropagation();focusable[e.shiftKey?focusable.length-1:0].focus()}
   }
 },true);
 addEventListener('pagehide',offLanguage,{once:true});
 return {
   fit(x,y,w,h){Object.assign(root.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})},
   begin(){if(engaged)return;engaged=true;prevFocus=document.activeElement;uiHost=document.querySelector('.sw-root');if(uiHost){priorInert=uiHost.inert;uiHost.inert=true}shield.hidden=false;shield.focus({preventScroll:true})},
   show(){root.hidden=false;root.focus({preventScroll:true})},
   hide(){root.hidden=true;if(engaged)shield.focus({preventScroll:true})},
   end(){if(!engaged)return;engaged=false;shield.hidden=true;if(uiHost)uiHost.inert=priorInert;if(prevFocus?.isConnected&&prevFocus!==document.body)prevFocus.focus?.({preventScroll:true});prevFocus=null;uiHost=null}
 };
}

export function createWebMusic(music,{onOpen,onClose}){
 const dialog=el('dialog','web-record-room');dialog.id='web-record-room';document.body.append(dialog);
 const heading=el('h2'),closeButton=button('',close),intro=el('p','web-note'),fileLabel=el('label','web-files'),fileText=el('span'),input=el('input');
 input.type='file';input.multiple=true;input.accept='audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac';
 fileLabel.append(fileText,input);const top=el('header','web-header');top.append(heading,closeButton);
 const stateLabel=el('p','web-current'),list=el('div','web-track-list'),buttons=el('div','web-transport');
 const previous=button('⏮',()=>music.command('previous')),play=button('',()=>music.command('toggle')),stop=button('',()=>music.command('stop')),next=button('⏭',()=>music.command('next')),clear=button('',clearLibrary);
 const volumeLabel=el('label','web-volume'),volText=el('span'),volume=el('input');volume.type='range';volume.min='0';volume.max='1';volume.step='.01';volume.addEventListener('input',()=>music.command('volume',Number(volume.value)));volumeLabel.append(volText,volume);buttons.append(previous,play,stop,next,volumeLabel);
 const status=el('p','web-status');status.setAttribute('role','status');dialog.append(top,intro,fileLabel,stateLabel,buttons,list,clear,status);
 let counter=0;const urls=new Set(),trackButtons=new Map();
 const cover=new URL('./music/default.svg',document.baseURI).href;
 function state(s=music.state()){
   previous.disabled=play.disabled=stop.disabled=next.disabled=!s.queue.length;
   play.textContent=s.want?tr('暂停','Pause'):tr('播放','Play');volume.value=String(s.volume);
   const t=music.current;stateLabel.textContent=t?((s.playing?tr('播放中','Playing'):s.want?tr('等待播放','Waiting to play'):tr('已暂停','Paused'))+' · '+t.title):tr('还没有本地音频','No local audio selected');
   if(s.error)status.textContent=tr('音频未能播放。请再次点击播放或选择受支持的音频。','Audio could not play. Click Play again or select supported audio.');
   for(const [id,b] of trackButtons){b.setAttribute('aria-pressed',String(id===s.id));b.title=tr('播放此曲目','Play this track')}
   clear.disabled=music.tracks.length===0;
 }
 function clearLibrary(){
   music.stop();while(music.queue.length)music.remove(0);music.tracks.splice(0);
   for(const url of urls)URL.revokeObjectURL(url);urls.clear();list.replaceChildren();trackButtons.clear();input.value='';status.textContent='';state();
 }
 function appendTrack(t){const b=button(t.title,()=>music.command('track',t.id));b.classList.add('web-track');b.setAttribute('aria-pressed','false');list.append(b);trackButtons.set(t.id,b)}
 input.addEventListener('change',()=>{
   let added=0,rejected=0;
   for(const file of input.files||[]){
     if(music.tracks.length>=100||!file.size||!(file.type.startsWith('audio/')||(!file.type&&/\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(file.name)))){rejected++;continue}
     const src=URL.createObjectURL(file);urls.add(src);const track={id:++counter,title:file.name,src,cover,duration:0,artistMissing:true,albumMissing:true};
     music.tracks.push(track);music.add(track.id);appendTrack(track);added++;
   }
   input.value='';status.textContent=tr('已加入 '+added+' 首音频，未自动播放'+(rejected?'；跳过 '+rejected+' 个不支持或超出数量的文件':''),'Added '+added+' audio file(s); no autoplay'+(rejected?'; skipped '+rejected+' unsupported or excess file(s)':''));state();
 });
 function render(){
   heading.textContent=tr('海边小屋 · 唱片室','Seaside Cottage · Record room');closeButton.textContent=tr('关闭','Close');
   intro.textContent=tr('公开网页版不包含音乐。请选择你有权使用的本机音频，文件只在本页播放，不上传，关闭页面后清除。','No music is bundled with the public web edition. Choose local audio you have permission to use. Files stay on this page, are not uploaded, and clear when this page closes.');
   fileText.textContent=tr('选择本机音频（最多100首）','Select local audio (up to 100 tracks)');closeButton.setAttribute('aria-label',closeButton.textContent);
   previous.title=tr('上一首','Previous');previous.setAttribute('aria-label',previous.title);next.title=tr('下一首','Next');next.setAttribute('aria-label',next.title);
   stop.textContent=tr('停止','Stop');clear.textContent=tr('清空本页曲库','Clear this page’s library');volText.textContent=tr('音量','Volume');
   dialog.setAttribute('aria-label',heading.textContent);state();
 }
 const off=onLanguageChange(render);music.listeners.add(state);render();
 for(const type of scope)dialog.addEventListener(type,e=>e.stopPropagation());
 dialog.addEventListener('keydown',e=>e.stopPropagation());dialog.addEventListener('keyup',e=>e.stopPropagation());
 dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
 const key=e=>{if(dialog.open&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}};addEventListener('keydown',key,true);
 function close(){if(dialog.open)dialog.close()}
 dialog.addEventListener('close',()=>{document.body.append(dialog);onClose()});
 return {
   open(inDesktop){if(dialog.open)return;const parent=inDesktop?document.querySelector('#pc'):document.body;(parent||document.body).append(dialog);onOpen();try{dialog.showModal();state()}catch{onClose();document.body.append(dialog)}},
   dispose(){off();music.listeners.delete(state);removeEventListener('keydown',key,true);for(const url of urls)URL.revokeObjectURL(url);urls.clear();dialog.remove()}
 };
}