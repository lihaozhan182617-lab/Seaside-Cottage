import {L,translateOwned,currentLanguage,onLanguageChange} from './locale.js';
import {defaultCover} from './controller.js'
const $=s=>document.querySelector(s),bridge=window.studio
const tracks=await bridge.library(),lookup=new Map(tracks.map(t=>[t.id,t]))
const commands={
 shuffle:'M3 6h3c5 0 6 12 12 12h3m-4-4 4 4-4 4M3 18h3q2 0 4-4m4-5q2-3 4-3h3m-4-4 4 4-4 4',
 previous:'M5 5v14M19 5 8 12l11 7Z',next:'M19 5v14M5 5l11 7-11 7Z',
 play:'M7 4v16l13-8Z',pause:'M6 5h4v14H6zM14 5h4v14h-4z',
 repeat:'M4 11V9a3 3 0 0 1 3-3h13m-3-3 3 3-3 3M20 13v2a3 3 0 0 1-3 3H4m3-3-3 3 3 3',
 mute:'M3 9h4l5-5v16l-5-5H3ZM16 9q3 3 0 6m3-9q6 6 0 12',
 muted:'M3 9h4l5-5v16l-5-5H3ZM16 10l5 5m0-5-5 5',stop:'M6 6h12v12H6Z',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6'
}
const icon=(name,size=20)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" fill="'+(['play','pause','previous','next','stop'].includes(name)?'currentColor':'none')+'"><path d="'+commands[name]+'"/></svg>'
const send=bridge.send,time=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
const key=k=>$('[data-key="'+k+'"]')
const artistName=t=>t?.artistMissing===true?L('未知艺术家'):t?.artist;
const albumName=t=>t?.albumMissing===true?L('未标注专辑'):t?.album;
const albumOption=v=>tracks.filter(t=>t.album===v).every(t=>t.albumMissing===true)?L('未标注专辑'):v;
let view='library',state,signature='',drag=null,seeking=false,timer,lyricLines=[],lastToast='';
for(const button of document.querySelectorAll('[data-key]')){
 const k=button.dataset.key
 button.innerHTML=icon(k==='toggle'?'play':k)
 button.onclick=()=>send(k)
}
$('#filters span').innerHTML=icon('search',16)
for(const album of new Set(tracks.map(t=>t.album)))$('#album').append(new Option(albumOption(album),album))
for(const id of ['library','now','queue'])$('#'+id).onclick=()=>{view=id;renderList();$('#content').animate([{opacity:.5,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:190})}
$('#toQueue').onclick=()=>$('#queue').click()
$('#search').oninput=$('#album').onchange=()=>renderList()
function toast(text){
 clearTimeout(timer);lastToast=text;$('#toast').textContent=translateOwned(text);$('#toast').hidden=false
 timer=setTimeout(()=>$('#toast').hidden=true,2000)
}
function paint(slider){slider.style.setProperty('--pct',100*slider.value/Math.max(.01,slider.max)+'%')}
$('#vol').oninput=e=>{paint(e.target);send('volume',+e.target.value)}
$('#seek').oninput=e=>{seeking=true;paint(e.target);$('#elapsed').textContent=time(e.target.value)}
$('#seek').onchange=e=>{seeking=false;send('seek',+e.target.value)}
$('#seek').onblur=()=>{seeking=false}
function renderList(){
 if(!state)return
 const queue=view==='queue',now=view==='now'
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected',b.id===view))
 $('#filters').hidden=view!=='library';$('#detail').hidden=!now;$('#head').hidden=$('#list').hidden=now
 $('h2').textContent=now?L('正在播放'):queue?L('播放队列'):L('音乐库')
 const t=lookup.get(state.id)
 if(now){
  $('#count').textContent=t?(state.index+1)+' / '+state.queue.length:'';$('#albumName').textContent=albumName(t)||(!tracks.length?L("分享版不内置音乐。请将自己有权使用的音频文件放入 LocalMusic 文件夹，然后重启。"):L('队列为空'))
  $('#format').textContent=t?[t.codec||'AAC',t.sampleRate?(t.sampleRate/1000)+' kHz':'',t.bitrate?Math.round(t.bitrate/1000)+' kbps':'',time(t.duration)].filter(Boolean).join('   ·   '):''
  const rows=$('#upRows');rows.replaceChildren()
  const size=state.queue.length
  if(state.mode==='one')rows.textContent=L('单曲循环')
  else if(state.shuffle)rows.textContent=L('随机播放已开启')
  else if(size){
   for(let offset=1;offset<=Math.min(size,3);offset++){
    if(state.mode==='off'&&state.index+offset>=size)break
    const i=(state.index+offset)%size,song=lookup.get(state.queue[i])
    const b=document.createElement('button')
    b.innerHTML='<img><span></span><time></time>'
    b.firstChild.src=song.cover;b.querySelector('span').textContent=song.title;b.lastChild.textContent=time(song.duration)
    b.onclick=()=>send('select',i);rows.append(b)
   }
   if(!rows.childElementCount)rows.textContent=L('已到队尾')
  }
  $('#lyrics').textContent=''
  lyricLines=[]
  const raw=t?.lyrics||''
  for(const line of raw.split(/\r?\n/)){
   const match=line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)/)
   if(!match)continue
   const p=document.createElement('p');p.textContent=match[3];$('#lyrics').append(p)
   lyricLines.push({at:60*Number(match[1])+Number(match[2]),p})
  }
  if(!lyricLines.length)$('#lyrics').textContent=raw||L('暂无歌词')
  return
 }
 const query=$('#search').value.trim().toLowerCase(),album=$('#album').value
 const items=queue?state.queue.map(id=>lookup.get(id)).filter(Boolean):tracks.filter(t=>(!album||t.album===album)&&[t.title,t.artist,t.album].join(' ').toLowerCase().includes(query))
 $('#count').textContent=items.length+L(' 首')+(queue?L('　拖动排序'):'')
 const list=$('#list');list.replaceChildren()
 if(!items.length)list.textContent=!tracks.length?L("分享版不内置音乐。请将自己有权使用的音频文件放入 LocalMusic 文件夹，然后重启。"):queue?L('从音乐库点击 ＋ 添加歌曲'):L('没有符合条件的歌曲')
 items.forEach((song,i)=>{
  const row=document.createElement('div');row.className='row';row.tabIndex=0
  row.classList.toggle('current',queue?i===state.index:song.id===state.id)
  row.innerHTML='<div class="song">'+(queue?'<span class="grip">⠿</span>':'')+'<img draggable="false"><div><b></b><small></small></div></div><span class="album"></span><time></time><button></button>'
  row.querySelector('img').src=song.cover
  row.querySelector('b').textContent=song.title
  row.querySelector('small').textContent=artistName(song)
  row.querySelector('.album').textContent=albumName(song)
  row.querySelector('time').textContent=song.duration?time(song.duration):'—'
  row.title=[song.title,artistName(song),albumName(song)].join(' · ')
  row.onclick=()=>send(queue?'select':'track',queue?i:song.id)
  row.onkeydown=e=>{if(e.key==='Enter'&&e.target===row)row.click()}
  const btn=row.querySelector('button');btn.textContent=queue?'×':'＋';btn.title=queue?L('从队列删除'):L('加入队列')
  btn.onclick=e=>{e.stopPropagation();send(queue?'remove':'add',queue?i:song.id);if(!queue)toast(L('已加入播放队列'))}
  if(queue){
   row.draggable=true
   row.ondragstart=e=>{drag=i;e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move'}
   row.ondragover=e=>{if(drag!==null){e.preventDefault();row.classList.add('over')}}
   row.ondragleave=()=>row.classList.remove('over')
   row.ondrop=e=>{e.preventDefault();if(drag!==null)send('move',[drag,i]);drag=null;row.classList.remove('over')}
   row.ondragend=()=>{drag=null;document.querySelectorAll('.over').forEach(r=>r.classList.remove('over'))}
  }
  list.append(row)
 })
}
function update(s){
 const previous=state
 state=s
 const t=lookup.get(s.id)
 const sig=JSON.stringify([s.queue,s.index,s.id,view==='now'?s.mode:'',view==='now'&&s.shuffle])
 if(sig!==signature){
  signature=sig;renderList();$('em').textContent=s.queue.length
  $('h1').textContent=t?.title||L('队列为空');$('h1').title=$('h1').textContent
  $('#artist').textContent=artistName(t)||(!tracks.length?L("分享版不内置音乐。请将自己有权使用的音频文件放入 LocalMusic 文件夹，然后重启。"):L('请从音乐库添加歌曲'))
  $('#cover').src=t?.cover||defaultCover
  $('#cover').animate([{opacity:.4},{opacity:1}],{duration:280})
 }
 $('#status').textContent=(s.error?translateOwned(s.error):'')||(s.playing?L('正在播放'):s.want?L('准备播放'):s.lifted?L('唱臂已抬起'):L('已暂停'))
 document.body.classList.toggle('playing',s.playing)
 if(previous?.want!==s.want)key('toggle').innerHTML=icon(s.want?'pause':'play',24)
 key('shuffle').classList.toggle('on',s.shuffle);key('repeat').classList.toggle('on',s.mode!=='off')
 key('repeat').title={all:L('列表循环'),one:L('单曲循环'),off:L('顺序播放')}[s.mode];key('repeat').setAttribute('aria-label',key('repeat').title)
 if(previous?.mode!==s.mode)key('repeat').innerHTML=s.mode==='one'?icon('repeat')+'1':icon('repeat')
 if(previous?.muted!==s.muted)key('mute').innerHTML=icon(s.muted?'muted':'mute',17)
 $('#vol').value=s.volume;paint($('#vol'));$('#volume span').textContent=Math.round(s.volume*100)+'%'
 $('#length').textContent=time(s.duration);$('#seek').max=s.duration
 if(!seeking){$('#seek').value=s.current;paint($('#seek'));$('#elapsed').textContent=time(s.current)}
 $('#seek').disabled=!s.started||!t||!!s.error
 for(const k of ['toggle','next','previous','stop'])key(k).disabled=!t
 if(view==='now')for(const [i,line] of lyricLines.entries()){
  const active=s.current>=line.at&&s.current<(lyricLines[i+1]?.at??Infinity)
  if(active&&!line.p.classList.contains('active'))line.p.scrollIntoView({block:'center',behavior:'smooth'})
  line.p.classList.toggle('active',active)
 }
}
window.onkeydown=e=>{
 if(e.isComposing||/INPUT|SELECT/.test(e.target.tagName))return
 const cmd={Space:'toggle',ArrowRight:'next',ArrowLeft:'previous',KeyS:'shuffle',KeyR:'repeat'}[e.code]
 if(cmd){e.preventDefault();send(cmd)}
}

function applyLanguage(){
 document.documentElement.lang=currentLanguage()==='en'?'en':'zh-CN';
 document.title=L('唱片室')+' · '+(currentLanguage()==='en'?'Seaside Cottage':'海边小屋');
 for(const [id,z] of Object.entries({brandLabel:'唱片室',library:'音乐库',now:'正在播放',queueLabel:'播放队列',allAlbums:'全部专辑',columnTrack:'曲目',columnAlbum:'专辑',columnDuration:'时长',detailAlbumLabel:'专辑',upNextLabel:'接下来',toQueue:'查看播放队列　→'}))$('#'+id).textContent=L(z);
 $('#cover').alt=L('专辑封面');$('#seek').setAttribute('aria-label',L('进度'));$('#vol').setAttribute('aria-label',L('音量'));
 $('#search').placeholder=L('搜索歌曲、艺术家或专辑');$('#search').setAttribute('aria-label',L('搜索歌曲、艺术家或专辑'));$('#album').setAttribute('aria-label',L('按专辑筛选'));
 for(const option of $('#album').children)if(option.value)option.textContent=albumOption(option.value);
 for(const [id,z] of Object.entries({shuffle:'随机播放',previous:'上一首',toggle:'播放或暂停',next:'下一首',repeat:'循环模式',mute:'静音',stop:'停止并抬臂'})){const n=key(id);n.title=L(z);n.setAttribute('aria-label',n.title)}
 if(!$('#toast').hidden)$('#toast').textContent=translateOwned(lastToast);
 if(state){const list=$('#list'),scroll=list.scrollTop,detail=$('#detail').scrollTop;renderList();list.scrollTop=scroll;$('#detail').scrollTop=detail;const t=lookup.get(state.id);$('h1').textContent=t?.title||L('队列为空');$('h1').title=$('h1').textContent;$('#artist').textContent=artistName(t)||(!tracks.length?L("分享版不内置音乐。请将自己有权使用的音频文件放入 LocalMusic 文件夹，然后重启。"):L('请从音乐库添加歌曲'));update(state)}
}
applyLanguage();onLanguageChange(applyLanguage);
bridge.listen(update);send('sync')
