// Both a bundled /assets/ module and the standalone /music/ module are one directory below the game root.
// Keep the URL resolution independent of the document path (including a Pages project subdirectory).
export function resolveDefaultCover(moduleUrl=import.meta.url){
 try{return new URL('../music/default.svg',moduleUrl).href}
 catch{return './music/default.svg'} // Node data-URL model tests: no document needed.
}
export const defaultCover=resolveDefaultCover()

export class MusicController {
 constructor(tracks,audio=new Audio()){
  this.audio=audio
  audio.preload='none';audio.volume=.45
  this.tracks=tracks
  this.queue=tracks.map(t=>t.id)
  this.index=tracks.length?0:-1;this.current=tracks[0]??null;this.listeners=new Set()
  this.volume=.45;this.muted=false;this.shuffle=false;this.mode='all'
  this.error='';this.started=false;this.playing=false;this.want=false
  this.arm=1;this.lifted=true;this.progress=0;this.history=[]
  this.token=0;this.gain=1;this.loaded=null;this.loadedSource=null;this.fadeTimer=null
  this.events={
   // Resource events can be queued by the old song even after src changes.
   // The single Audio element is reused; event.target alone cannot prove ownership.
   playing:()=>{if(this.want&&this.pending==null&&this.currentMedia()&&!audio.paused&&!audio.ended&&audio.readyState>=3){this.playing=true;this.error='';this.notify()}},
   pause:()=>{if(this.currentMedia()&&audio.paused){this.playing=false;this.notify()}},
   waiting:()=>{if(this.want&&this.pending==null&&this.currentMedia()&&!audio.paused&&!audio.ended&&audio.readyState<3){this.playing=false;this.notify()}},
   timeupdate:()=>this.notify(),durationchange:()=>this.notify(),
   ended:()=>{
    if(!this.want||this.pending!=null||!this.currentMedia()||audio.ended!==true)return
    this.playing=false
    if(this.mode==='one'){audio.currentTime=0;this.play()}else this.step(1,true)
   },
   error:()=>{if(this.want&&this.pending==null&&audio.error&&this.currentMedia())this.fail('无法读取这首歌，请检查本地文件或切换歌曲')}
  }
  for(const [key,fn] of Object.entries(this.events))audio.addEventListener(key,fn)
 }
 currentMedia(){
  const a=this.audio
  return this.current!=null&&this.loaded===this.current.id&&this.loadedSource!=null&&a.src===this.loadedSource&&(!a.currentSrc||a.currentSrc===this.loadedSource)
 }
 state(){
  const a=this.audio,active=this.current&&this.current.id===this.loaded
  return {id:this.current?.id??null,queue:this.queue.slice(),index:this.index,started:this.started,playing:this.playing,
   want:this.want,volume:this.volume,muted:this.muted,mode:this.mode,loop:this.mode==='one',shuffle:this.shuffle,
   duration:active&&Number.isFinite(a.duration)?a.duration:this.current?.duration||0,current:active?a.currentTime:0,
   error:this.error,lifted:this.lifted}
 }
 notify(){const s=this.state();for(const fn of this.listeners)fn(s)}
 apply(){this.audio.volume=this.volume*this.gain;this.audio.muted=this.muted}
 fade(target,done){
  clearInterval(this.fadeTimer)
  const from=this.gain,start=performance.now(),token=this.token
  const timer=this.fadeTimer=setInterval(()=>{
   if(this.fadeTimer!==timer||this.token!==token){clearInterval(timer);if(this.fadeTimer===timer)this.fadeTimer=null;return}
   const t=Math.min(1,(performance.now()-start)/145)
   this.gain=from+(target-from)*t;this.apply()
   if(t===1){clearInterval(this.fadeTimer);this.fadeTimer=null;done?.()}
  },16)
 }
 fail(message){
  this.pause();this.loaded=null;this.loadedSource=null;this.error=message;this.notify()
 }
 pause(){
  ++this.token;this.pending=null;clearInterval(this.fadeTimer);this.fadeTimer=null
  this.audio.pause();this.playing=this.want=false;this.gain=1;this.apply();this.notify()
 }
 stop(){
  this.pause();if(this.loaded!==null)this.audio.currentTime=0
  this.lifted=true;this.notify()
 }
 play(){
  if(!this.current)return
  this.error='';this.lifted=false;this.want=true;this.notify()
  if(this.arm===0||this.startOnGesture===true)this.start()
 }
 start(){
  const a=this.audio,t=this.current
  if(!this.want||!t||this.pending!=null)return
  const token=++this.token
  clearInterval(this.fadeTimer);this.fadeTimer=null
  if(this.loaded!==t.id){a.src=t.src;this.loaded=t.id;this.loadedSource=a.src}
  this.started=true;this.gain=0;this.apply()
  a.play().then(()=>{
   if(this.token===token&&this.want&&this.pending==null&&this.currentMedia()&&!a.paused&&!a.ended){this.playing=true;this.fade(1);this.notify()}
  }).catch(e=>{
   if(this.token===token&&this.want&&this.pending==null)this.fail(e.name==='NotAllowedError'?'播放未获允许，请在房间内点击唱片重试':'播放失败，请切换歌曲或重试')
  })
 }
 tick(dt){
  const old=this.arm
  this.arm=Math.max(0,Math.min(1,this.arm+(this.lifted?1:-1)*dt/.72))
  if(old>0&&this.arm===0&&this.want&&this.startOnGesture!==true)this.start()
 }
 select(index,remember=true){
  if(!Number.isInteger(index)||index<0||index>=this.queue.length)return
  const target=this.tracks.find(t=>t.id===this.queue[index])
  if(!target)return
  if(remember&&this.index!==index)this.history.push(this.index)
  if(this.history.length>100)this.history.shift()
  const token=++this.token
  this.pending=index;this.want=true;this.error=''
  const change=()=>{
   if(this.token!==token)return
   this.index=this.pending;this.pending=null;this.current=target;this.audio.pause();this.playing=false
   if(this.loaded===target.id)this.audio.currentTime=0
   this.play()
  }
  if(!this.audio.paused)this.fade(0,change);else change()
 }
 step(dir,auto=false){
  const n=this.queue.length;if(!n)return
  if(auto&&(!this.want||this.pending!=null))return
  if(this.shuffle&&n>1){
   if(dir<0&&this.history.length)return this.select(this.history.pop(),false)
   return this.select((this.index+1+Math.floor(Math.random()*(n-1)))%n)
  }
  if(auto&&this.mode==='off'&&this.index===n-1){this.stop();return}
  this.select(((auto?this.index:(this.pending??this.index))+dir+n)%n)
 }
 add(id){
  const t=this.tracks.find(t=>t.id===id);if(!t)return
  this.queue.push(id)
  if(this.index<0){this.index=0;this.current=t}
  this.notify()
 }
 remove(i){
  if(!Number.isInteger(i)||i<0||i>=this.queue.length)return
  const canceled=this.pending===i
  if(this.pending!=null){if(canceled){++this.token;this.pending=null;this.fade(1)}else if(i<this.pending)this.pending--}
  this.queue.splice(i,1);this.history=[]
  if(i<this.index)this.index--
  else if(i===this.index){
   const resume=this.want;this.pause()
   this.index=Math.min(i,this.queue.length-1)
   this.current=this.tracks.find(t=>t.id===this.queue[this.index])||null
   if(this.current&&resume)this.select(this.index,false)
   else {this.loaded=null;this.loadedSource=null;this.audio.removeAttribute('src');this.audio.load();this.lifted=true}
  }
  // If the user deletes the pending destination after A genuinely ended during
  // the fade, resume the normal ended policy of the surviving current entry.
  if(canceled&&this.audio.ended&&this.want&&this.currentMedia())this.events.ended()
  this.notify()
 }
 move(value){
  if(!Array.isArray(value)||value.length!==2)return;const [from,to]=value
  if(![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<this.queue.length))return
  const order=this.queue.map((_,i)=>i)
  order.splice(to,0,...order.splice(from,1))
  if(this.pending!=null)this.pending=order.indexOf(this.pending)
  this.index=order.indexOf(this.index);this.queue=order.map(i=>this.queue[i]);this.history=[];this.notify()
 }
 command(key,value){
  switch(key){
   case 'toggle':return this.want?this.pause():this.play()
   case 'play':if(!this.want)this.play();return
   case 'pause':return this.pause()
   case 'stop':return this.stop()
   case 'arm':if(this.lifted)this.play();else{this.lifted=true;this.pause()}return
   case 'next':return this.step(1)
   case 'previous':return this.step(-1)
   case 'track':if(!this.queue.includes(value))this.add(value);return this.select(this.queue.indexOf(value))
   case 'select':return this.select(value)
   case 'move':return this.move(value)
   case 'add':return this.add(value)
   case 'remove':return this.remove(value)
   case 'mute':this.muted=!this.muted;this.apply();break
   case 'volume':if(Number.isFinite(value)){this.volume=Math.min(1,Math.max(0,value));this.muted=false;this.apply()}break
   case 'seek':if(Number.isFinite(value)&&this.current?.id===this.loaded)this.audio.currentTime=Math.max(0,Math.min(this.state().duration,value));break
   case 'shuffle':this.shuffle=!this.shuffle;break
   case 'repeat':this.mode=({all:'one',one:'off',off:'all'})[this.mode];break
   case 'loop':this.mode=value?'one':'all';break
  }
  this.notify()
 }
 dispose(){
  this.listeners.clear();this.pause()
  for(const [key,fn] of Object.entries(this.events))this.audio.removeEventListener(key,fn)
  this.loaded=null;this.loadedSource=null;this.audio.removeAttribute('src');this.audio.load()
 }
}
