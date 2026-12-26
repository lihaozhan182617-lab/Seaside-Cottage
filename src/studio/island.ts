// @ts-nocheck
import {tr} from '../ui/locale.ts';
// Adapter only: the Lab02 desktop and deck reuse the already-mounted Stage 34 meshes.
import {computer} from './pc/camera.js';
import {attachTurntable} from './music/turntable.js';
import {MusicController} from './music/controller.js';
export async function installStudio(app,room,motion){
 const bridge=window.studio;
 if(!bridge||!window.pc)return null; // Plain web keeps all Stage 08 interactions.
 const music=new MusicController(await bridge.library());
 const deck=attachTurntable(room.model,room.model,music);
 motion.externalRecord=true;
 music.open=()=>bridge.send('show');
 music.listeners.add(state=>{motion.state.Record=state.want;bridge.send('state',state)});
 bridge.command((k,v)=>{if(k==='sync')music.notify();else music.command(k,v)});
 const pc=computer({camera:app.view.camera,lcd:room.lcd,seatPoint:()=>motion.chairPosition(true),
   requestChair:out=>motion.setChair(out,app.visitorInRoom()),chairPhase:()=>motion.phase.Roll,chairOut:()=>motion.state.Roll,
   clearEye:p=>motion.physics.isInterior(p.x,p.y,p.z)&&!motion.physics.hitVisitor({x:p.x,y:p.y-.025,z:p.z,radius:.035,height:.05}),
   onBlocked:()=>app.announceRoom(tr('请先站到椅子侧边，留出座椅活动空间','Stand beside the chair to leave room for it to move')),onEnter(){
   if(app.roomGuide?.active&&app.controls)app.roomGuide.cancel(app.controls.roomWalker,'computer');
   if(app.controls)app.controls.paused=true;
   app.onRoomPanel?.(true);
   if(document.pointerLockElement)document.exitPointerLock();
 },onLeave(){app.onRoomPanel?.(false);if(app.controls&&!app.inputBlocked())app.controls.paused=false;app.view.post.cut();app.announceRoom(tr('已回到房间 · 点击画面继续探索','Back in the room · click the scene to continue exploring'))}});
 const part=(o)=>{if(!o)return '';if(o===room.lcd||o===room.glass)return 'computer';return deck.part(o)};
 function act(k,alt){
  if(k==='computer'){if(alt)return false;if(motion.state.Monitor)pc.enter();else app.announceRoom(tr('先按 E 打开显示器，再点击屏幕','Press E to power on the monitor, then click the screen'));return true}
  if(!k)return false;
  if(alt){if(k==='disc')music.command('next');else return false}else deck.act(k);return true
 }
 let bg,stamp=performance.now();
 document.addEventListener('visibilitychange',()=>{stamp=performance.now();clearInterval(bg);if(document.hidden)bg=setInterval(()=>{
  const now=performance.now();if(music.want&&music.arm>0)music.tick(Math.min(.15,(now-stamp)/1000));stamp=now
 },100)});
 for(const [a,k] of Object.entries({play:'play',pause:'pause',nexttrack:'next',previoustrack:'previous',stop:'stop'})){
  try{navigator.mediaSession.setActionHandler(a,()=>music.command(k))}catch{}
 }
 window.addEventListener('pagehide',()=>{clearInterval(bg);deck.dispose();music.dispose()},{once:true});
 music.notify();
 return {pc,music,deck,part,act,tick(dt){deck.tick(dt);pc.tick(dt)},prompt(k){return k==='computer'?tr("左键 / Shift+E：使用电脑 · E：显示器电源",'Click / Shift+E: use computer · E: monitor power'):deck.prompt(k)}};
}