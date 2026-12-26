import {tr,currentLanguage,onLanguageChange} from '../ui/locale.ts';
/** Stage 10 host. Original Tidewater bite and fight state, one Island camera/visitor/simulation. */
import { FISH,FISH_IDS,fishLengthCm } from './FishTable.js';
import { habitatAt,biteDelay,pickSpecies,rollWeight } from './Bites.js';
import { CatchMinigame } from './CatchMinigame.js';
import { FishingRod } from './FishingRod.js';
import { createFishVisual,warmFishVisual,poseCatch,stillFish } from './fishVisual.js';
import { FishingJournal } from './Journal.js';
import { FishSound } from './FishSound.js';
import {Scene,PerspectiveCamera,Vector3,Color,HemisphereLight,DirectionalLight,RenderTarget,RGBAFormat,UnsignedByteType,SRGBColorSpace} from 'three/webgpu';
const photoKit={Scene,PerspectiveCamera,Vector3,Color,HemisphereLight,DirectionalLight,RenderTarget,RGBAFormat,UnsignedByteType,SRGBColorSpace};
import {Navigation} from './Navigation.js';
import {portraitBlob,RecordPortraitCache} from './recordPortrait.js';
const CN={silverside:'银汉鱼',mullet:'鲻鱼',needlefish:'叉颌针鱼',sergeant:'军曹雀鲷',grunt:'蓝纹石鲈',yellowtail:'黄尾笛鲷',chromis:'蓝雀鲷',tang:'蓝刺尾鱼',wrasse:'猪齿鱼',parrot:'鹦嘴鱼',angel:'神仙鱼',jack:'鲹鱼',barracuda:'梭鱼',grouper:'拿骚石斑鱼',redSnapper:'红笛鲷',tuna:'黑鳍金枪鱼',mahi:'鲯鳅',tarpon:'大海鲢'};
const label=id=>currentLanguage()==='zh'?CN[id]+' · '+FISH[id].name:FISH[id].name;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const make=(tag,style,text)=>{const n=document.createElement(tag);if(style)n.style.cssText=style;if(text)n.textContent=text;return n;};
export class FishingSystem{
 constructor(app){
  this.app=app;this.bite=null;this.fight=null;this.landing=null;this.left=false;this.press=null;this.rng=Math.random;this.notice=()=>'';this.noticeFor=0;this.journalOpen=false;this.fish=null;this.counts={casts:0,wetLands:0,dryLands:0,early:0,missed:0,takes:0,hooked:0,caught:0,snapped:0,escaped:0,stowed:0};this.events=[];this.lastHabitat=null;this.lastLanding=null;this.fightReleaseSec=0;this.fightReelSec=0;
  this.navigation=new Navigation(app);
  this.portraits=new RecordPortraitCache((id,m)=>portraitBlob(photoKit,app.view.renderer,createFishVisual,id,m,()=>stillFish(id)));
  this.journal=new FishingJournal();this.sound=new FishSound(app);
  this.rod=new FishingRod({scene:app.view.scene,camera:app.view.camera,query:app.boat,terrain:{heightAt:(x,z)=>{const s=app.physics.sample(x,z);return s.waterAvailable===false?NaN:s.sand}},audio:this.sound});
  this.rod.visual.attachLighting?.(app.view.roomLighting);
  this.rod.onLand=where=>this.onLand(where);this.mount();this.install();this.journal.subscribe(()=>this.refreshJournal());this.refreshJournal();onLanguageChange(()=>{this.hint.textContent=tr("Y 收起鱼竿 · N 海钓图鉴","Y Stow rod · N Field guide");this.refreshJournal();}); window.addEventListener('beforeunload',e=>{if(this.journal.unsaved){e.preventDefault();e.returnValue=''}});
 }
 get hour(){return this.app.settings.get('time')}
 inputBlocked(){return this.app.inputBlocked()||this.app.rests||this.app.photoMode.active}
 canFish(){
  const a=this.app,c=a.controls;
  return !!c&&c.enabled&&!a.insideRoom()&&!this.inputBlocked()&&!c.paused&&c.state.carrying===null&&a.boat.mode!=='helm'&&(a.boat.mode==='deck'||c.state.mode==='walk'&&c.roomWalker.depth<.90);
 }
 event(kind,detail={}){this.events.push({kind,time:this.app.world.time,...detail});if(this.events.length>160)this.events.shift();}
 toast(text,sec=2){this.notice=typeof text==='function'?text:()=>text;this.noticeFor=sec;}
 setEquipped(on){
  if(on&&!this.canFish())return false; if(on&&!this.journal.canStart){this.toast(()=>tr("图鉴暂未就绪，请按N查看或重试","The field guide is not ready. Press N to check or retry."));return false;}
  if(on===this.rod.equipped)return true;
  if(!on){this.bite=this.fight=null;this.clearLanding();this.left=false;this.press=null;this.sound.stop();this.counts.stowed++;this.event('stow');}
  this.rod.equip(on);
  this.app.controls?.setRodScope(on);if(on){this.app.woken=true;warmFishVisual();void this.sound.warm();this.toast(()=>tr("按住左键蓄力，松开抛竿 · 右键收线","Hold left click to charge, release to cast · Right click to reel in"));}
  this.renderHUD();return true;
 }
 cancelPress(){this.left=false;this.press=null;if(this.rod.state==='windup')this.rod.setState('idle');}
 install(){
  const key=(e)=>{if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target instanceof Element&&e.target.closest('input:not([type=checkbox]),textarea,select,[contenteditable]'))return;
   if(this.journalOpen&&(e.code==='KeyN'||e.code==='Escape')){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.showJournal(false);return;}
   if(this.inputBlocked())return;
   if(e.code==='KeyY'&&(this.canFish()||this.rod.equipped)){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.setEquipped(!this.rod.equipped);return;}
   if(e.code==='KeyN'&&this.app.controls){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.showJournal(true);return;}
   if(this.rod.equipped&&this.rod.state==='landing'&&e.code==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.clearLanding();this.rod.setState('idle');return;}
   if(this.rod.equipped&&e.code==='Enter'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat){this.left=true;this.onLeftDown()}return;}
  };
  const releaseKey=e=>{if(e.code==='Enter'&&this.rod.equipped&&this.left){e.preventDefault();e.stopImmediatePropagation();this.left=false;this.onLeftUp();}};
  window.addEventListener('keydown',key,true);window.addEventListener('keyup',releaseKey,true);
  window.addEventListener('pointerdown',e=>{
   if(e.target!==this.app.canvas||!this.rod.equipped||!this.canFish()||!this.app.controls||this.app.controls.ego&&!this.app.controls.captured)return;
   if(e.button!==0&&e.button!==2)return;
   e.preventDefault();e.stopImmediatePropagation();this.app.woken=true;
   if(e.button===0){this.press=e.pointerId;this.left=true;this.onLeftDown()}
   else{this.bite=null;if(this.rod.state==='floating'||this.rod.state==='flying')this.rod.retrieve();}
  },true);
  window.addEventListener('pointerup',e=>{
   if(e.button!==0||e.pointerId!==this.press)return;
   e.preventDefault();e.stopImmediatePropagation();this.press=null;this.left=false;if(this.canFish())this.onLeftUp();else this.cancelPress();
  },true);
  this.app.canvas.addEventListener('contextmenu',e=>{if(this.rod.equipped)e.preventDefault()});
  window.addEventListener('pointercancel',()=>this.cancelPress(),true);
  window.addEventListener('blur',()=>this.cancelPress());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancelPress()});
  document.addEventListener('pointerlockchange',()=>{if(this.app.controls?.ego&&!this.app.controls.captured)this.cancelPress()});
 }
 onLeftDown(){
  if(this.rod.state==='idle'){if(this.journal.canStart)this.rod.startWindup();else this.toast(()=>tr("图鉴暂未就绪，请按N查看或重试","The field guide is not ready. Press N to check or retry."));}
  else if(this.rod.state==='floating')this.strike();
  else if(this.rod.state==='landing'){this.clearLanding();this.rod.setState('idle');this.left=false;}
 }
 onLeftUp(){if(this.rod.state==='windup'){this.counts.casts++;this.event('cast',{power:this.rod.power});this.rod.release();}}
 habitat(){
  const p=this.rod.sample;
  if(!p||!p.valid||!p.wet)return habitatAt({depth:0,reefDist:1e3,pierDist:1e3});
  const pier=this.app.boat.pier;
  const dz=Math.max(0,Math.abs(p.z-pier.centerZ)-pier.berthLengthM*.5);
  const dx=Math.max(0,Math.abs(p.x-pier.headX)-pier.berthDeckWidthM*.5);
  // Actual west rock/crag reef area and measured terrain, not the original game map.
  const reefDist=Math.hypot(p.x+17.2,p.z-12.5)-4.3;
  const h=habitatAt({depth:p.depthM,reefDist,pierDist:Math.hypot(dx,dz)});
  this.lastHabitat={...h,x:p.x,z:p.z,depth:p.depthM,epoch:p.epoch,tick:p.simTick,age:p.ageSec,reefDist,pierDist:Math.hypot(dx,dz),hour:this.hour};
  return h;
 }
 splash(power=.4,withSound=true){const p=this.rod.bobber;const a=this.app;if(Math.max(Math.abs(p.x),Math.abs(p.z))<32.7)a.world.water.addImpulse({x:p.x,z:p.z,radius:.28,radial:power*.28,lift:-power*.025,foam:power*.18});a.view.spray.burst({kind:'splash',position:p,direction:{x:0,y:1,z:0},speed:1+power,spread:.7,count:Math.round(15+50*power),size:.003,radius:.12});if(withSound)this.sound.fishSplash(p);}
 onLand(where){const p=this.rod.sample;this.lastLanding=p?{...p,where}:null;this.event('land',{where,water:this.lastLanding});if(where!=='water'){this.counts.dryLands++;this.toast(()=>tr("浮漂落在陆地/海域外，正在收线","Float landed on land or outside the sea. Reeling in."));return;}
  this.counts.wetLands++;this.bite={phase:'wait',t:biteDelay(this.habitat(),this.hour,this.rng)};this.toast(()=>tr("浮漂落水，等待咬钩","Float landed in water. Waiting for a bite."));this.splash(.14,false);
 }
 updateBite(dt){
  const rod=this.rod,b=this.bite;if(!b||!rod.waterFresh)return;b.t-=dt;
  if(b.phase==='nibble'){rod.dip=Math.max(0,Math.sin(Math.min(1,b.pulse||0)*Math.PI)*.45);b.pulse=(b.pulse||0)+dt*3.2;}
  else if(b.phase==='take')rod.dip+=(1.4-rod.dip)*(1-Math.exp(-dt*14));else rod.dip=Math.max(0,rod.dip-dt*3);
  if(b.t>0)return;
  if(b.phase==='wait'){
   const species=pickSpecies(this.habitat(),this.hour,this.rng);if(!species){b.t=8;return;}
   b.species=species;b.kg=rollWeight(species,this.rng);b.phase='nibble';b.nibbles=1+Math.floor(this.rng()*3);b.t=.7+this.rng()*.8;b.pulse=0;this.event('nibble',{species:b.species});
  }else if(b.phase==='nibble'){
   b.nibbles--;b.pulse=0;if(b.nibbles>0)b.t=.6+this.rng()*1;
   else{b.phase='take';b.t=2.4-FISH[b.species].fight*.5;this.counts.takes++;this.event('take',{species:b.species,kg:b.kg});this.splash(.35);this.toast(()=>tr("现在！浮漂下沉，按左键扬竿","Now! The float is sinking. Left click to set the hook."),b.t);}
  }else{this.counts.missed++;this.event('miss');this.toast(()=>tr("错过了咬钩，再等一会","Missed the bite. Wait a little longer."));this.bite={phase:'wait',t:biteDelay(this.habitat(),this.hour,this.rng)};}
 }
 strike(){
  const b=this.bite;
  if(!b||b.phase!=='take'||!this.rod.waterFresh){this.counts.early++;this.event('early');this.toast(()=>tr("还没咬实，等浮漂明显下沉","Wait until the float clearly sinks."));return;}
  this.fight=new CatchMinigame({species:b.species,kg:b.kg,lineKg:7,reelSpeed:1.1,distance:Math.max(3,this.rod.lineOut),rng:this.rng});this.bite=null;this.rod.hook();this.counts.hooked++;this.fightReleaseSec=this.fightReelSec=0;this.event('hook',{species:b.species,kg:b.kg});this.toast(()=>tr("鱼上钩了！按住收线，松开卸力","Fish hooked! Hold to reel, release to reduce tension."));
 }
 updateFight(dt){
  const f=this.fight;if(!f)return;
  // Keep time/strain simulation advancing when the user reels or releases;
  // out-of-basin/unknown water will not create a fake landing.
  if(this.left)this.fightReelSec+=dt;else this.fightReleaseSec+=dt;
  const outside=Math.max(Math.abs(this.rod.bobber.x),Math.abs(this.rod.bobber.z))>158.8;
  const state=outside?'escaped':f.update(dt,this.left);
  if(f.surge>.6&&!f._splashed){this.splash(.3+.5*Math.min(1,f.kg/8));f._splashed=true;}else if(f.surge<.3)f._splashed=false;
  if(state==='fighting')return;
  this.fight=null;this.rod.dip=0;this.counts[state]++;this.event(state,{species:f.species,kg:f.kg,distance:f.distance,reelSec:this.fightReelSec,releaseSec:this.fightReleaseSec});
  if(state==='caught'){
   const cm=fishLengthCm(f.species,f.kg);
   this.landing={id:f.species,kg:f.kg,cm,hour:this.hour,record:!this.journal.data.species[f.species]||f.kg>this.journal.data.species[f.species].bestKg};
   this.fish=createFishVisual(f.species,cm/100);this.fish.visible=true;this.app.view.scene.add(this.fish);
   this.splash(.8);this.sound.fishFlop(this.rod.bobber);void this.journal.catch(f.species,f.kg,this.hour).then(()=>this.renderHUD()).catch(()=>this.toast(()=>tr("图鉴记录异常，请按N查看","Field guide record error. Press N to check.")));this.rod.land();this.toast(()=>tr("钓获 ","Caught ")+label(f.species)+' '+f.kg.toFixed(2)+' kg',4);
  }else if(state==='snapped'){this.sound.lineSnap();this.rod.setState('idle');this.toast(()=>tr("鱼线断了，试着在红区前放线","Line snapped. Release tension before the red zone."));}
  else{this.rod.endFight();this.toast(()=>tr("鱼脱钩了","The fish escaped."));}
 }
 clearLanding(){if(this.fish){this.fish.removeFromParent();this.fish=null;}this.landing=null;}
 tick(dt){
  this.navigation.update(dt);
  if(!this.canFish()&&this.rod.equipped){this.setEquipped(false);return;}
  this.noticeFor=Math.max(0,this.noticeFor-dt);
  if(this.rod.equipped){
   if(this.rod.state==='floating')this.updateBite(dt);
   else if(!this.fight)this.rod.dip=Math.max(0,this.rod.dip-dt*4);
   if(this.fight)this.updateFight(dt);
   // Small actual dt substeps are only for mechanical rod spring; bite/fight use game dt.
   this.rod.visual.setSeaLevel?.(this.app.world.water.seaLevel);
   this.rod.update(dt,{visible:true,fight:this.fight});
   if(this.fish&&this.landing){poseCatch(this.fish,this.rod.bobber,this.app.view.camera.position,this.rod.t);if(this.rod.t>7){this.clearLanding();this.rod.setState('idle');}}
  }
  this.renderHUD();
 }
 mount(){
  this.hud=make('section','position:fixed;right:18px;bottom:15%;padding:12px 16px;background:#142a31df;color:#f3f6ed;max-width:310px;min-width:235px;z-index:9;border:1px solid #90b6be6b;border-radius:8px;font:14px system-ui;pointer-events:none;display:none');
  this.status=make('div','font-weight:700;margin-bottom:4px');
  this.detail=make('div','white-space:pre-line;line-height:1.45');
  this.bar=make('div','background:#364854;height:10px;margin:8px 0;border-radius:5px;overflow:hidden;position:relative;display:none');
  this.band=make('i','position:absolute;left:30%;width:55%;height:100%;background:#59966b');
  this.meter=make('i','position:absolute;left:0;width:3px;height:100%;background:#fff');this.bar.append(this.band,this.meter);
  this.hint=make('div','font-size:12px;opacity:.8;margin-top:4px',tr("Y 收起鱼竿 · N 海钓图鉴","Y Stow rod · N Field guide"));
  this.hud.append(this.status,this.detail,this.bar,this.hint);document.body.append(this.hud);
  this.panel=make('section','position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);max-width:90vw;width:680px;max-height:80vh;overflow:auto;z-index:50;background:#152b35f5;color:#f5f3e8;border-radius:12px;padding:25px;font:15px system-ui;display:none');document.body.append(this.panel);
 }
 showJournal(on){
  this.journalOpen=on;
  if(on){this.setEquipped(false);if(document.pointerLockElement)document.exitPointerLock();this.app.controls.paused=true;this.renderJournal();}
  this.panel.style.display=on?'block':'none';if(!on){this.panel.replaceChildren();if(!this.inputBlocked()&&this.app.controls)this.app.controls.paused=false;}
 }
 refreshJournal(){
  if(!this.journalNotice){this.journalNotice=make('p','position:fixed;left:18px;bottom:18px;color:#ffdbb2;background:#152b35e0;padding:8px 12px;z-index:10;border-radius:5px;pointer-events:none;font:14px system-ui');document.body.append(this.journalNotice);}
  const j=this.journal;this.journalNotice.textContent=j.unsaved?tr("本次 ","This session: ")+j.unsaved+tr(" 条钓获尚未保存，请按N查看或重试。"," catch(es) are not yet saved. Press N to check or retry."):j.error?tr("图鉴未就绪，请按N查看或重试。","Field guide not ready. Press N to check or retry."):'';this.journalNotice.style.display=this.journalNotice.textContent?'block':'none';
  if(this.journalOpen)this.renderJournal();this.renderHUD();
 }
 renderJournal(){
   this.panel.replaceChildren();const title=make('h2','margin-top:0',tr("R188 · 海钓图鉴","R188 · Fishing field guide"));
   const summary=make('p','opacity:.85',this.journal.status==='loading'?tr("正在读取图鉴…","Loading field guide…"):this.journal.status==='error'||this.journal.error?(this.journal.hasConfirmed?tr("显示上次成功读取的记录（可能不是最新）","Showing the last successfully loaded records (may not be current)"):tr("图鉴读取失败，记录未知","Could not read field guide; records unknown")):(Object.keys(this.journal.data.species).length+tr(" / 18 种记录 · 无经济系统"," / 18 species recorded · No economy system")));
   this.panel.append(title,summary);this.navigation.choices(this.panel);
   if(this.journal.error||this.journal.unsaved){const note=make('p','color:#ffcba6',this.journal.error||tr("正在保存钓获…","Saving catches…"));this.panel.append(note);if(this.journal.unsaved)this.panel.append(make('p','',tr("本次有 ","This session: ")+this.journal.unsaved+tr(" 条钓获尚未保存。"," catch(es) are not yet saved.")));const retry=make('button','',tr("重试读取 / 保存","Retry read / save"));retry.disabled=this.journal.busy;retry.onclick=()=>void this.journal.retry();this.panel.append(retry);} 
   if(this.journal.hasConfirmed) {
   for(const id of FISH_IDS){
    const f=FISH[id],v=this.journal.data.species[id],row=make('div','padding:9px 2px;border-bottom:1px solid #59818a55');
    row.dataset.species=id;row.append(make('span','',label(id)+' · '+f.sci+' · '+(v?tr("钓获 ","Caught ")+v.count+tr(" 尾 · 最重 "," fish · Heaviest ")+v.bestKg.toFixed(2)+tr(" kg · 最长 "," kg · Longest ")+v.bestCm.toFixed(1)+' cm':tr("尚未钓获","Not yet caught"))));
    if(v){const button=make('button','margin-left:8px;padding:4px 8px;border:1px solid #82b4ab;border-radius:5px;background:#1e3d49;color:#eff8ef;cursor:pointer',tr("查看标本照","View record portrait"));
     const figure=make('figure','display:none;margin:8px 0 0');row.append(button,figure);button.setAttribute('aria-expanded','false');
     button.onclick=async()=>{const open=figure.style.display==='none';button.setAttribute('aria-expanded',String(open));figure.style.display=open?'block':'none';button.textContent=open?tr("收起标本照","Hide record portrait"):tr("查看标本照","View record portrait");
      if(!open||figure.childNodes.length)return;figure.textContent=tr("正在生成标本照…","Generating record portrait…");
      try{const pic=await this.portraits.get(id,v.bestKg,v.bestCm);if(!row.isConnected)return;
       const img=make('img','display:block;max-width:100%;width:320px;border-radius:6px');img.width=320;img.height=192;img.src=pic.url;img.alt=label(id)+tr(" 的纪录标本"," record specimen");img.dataset.occupied=String(pic.occupied);
       figure.replaceChildren(img,make('figcaption','margin-top:4px;color:#bfd2cc;font-size:12px',tr("依据本条纪录和原鱼模型重现的标本照，非捕获现场截图。","Portrait reconstructed from this record and the original fish model, not a screenshot of the catch.")));
      }catch{if(row.isConnected){figure.replaceChildren();figure.style.display='none';button.textContent=tr("标本照未生成，点击重试","Portrait unavailable. Click to retry.");button.setAttribute('aria-expanded','false');}}
     };
    }
    this.panel.append(row);
   }
   }
   const close=make('button','margin-top:12px;padding:8px 18px;background:#8fc3c5;color:#17313b;border:0;border-radius:4px;cursor:pointer',tr("关闭（N / Esc）","Close (N / Esc)"));close.onclick=()=>this.showJournal(false);this.panel.append(close);

 }
 renderHUD(){
  const r=this.rod;this.hud.style.display=r.equipped?'block':'none';if(!r.equipped)return;
  const f=this.fight,b=this.bite,l=this.landing,phase=b?.phase;
  const titles={idle:tr("海钓 · 预备","Fishing · Ready"),windup:tr("蓄力抛竿","Charging cast"),flick:tr("抛竿","Casting"),flying:tr("浮漂飞行","Float in flight"),floating:phase==='take'?tr("现在扬竿！","Set the hook now!"):phase==='nibble'?tr("鱼在试饵…","Fish nibbling…"):tr("等待咬钩","Waiting for bite"),retrieving:tr("回收浮漂","Retrieving float"),fighting:tr("遛鱼 · 张力控制","Fighting fish · Manage line tension"),landing:tr("钓获","Catch")};
  this.status.textContent=titles[r.state]||tr("海钓","Fishing");
  let detail=this.noticeFor>0?this.notice():'';
  if(f)detail=label(f.species)+tr("\n张力 ","\nTension ")+Math.round(f.tension*100)+tr("% · 体力 ","% · Stamina ")+Math.round(f.stamina*100)+tr("%\n距离 ","%\nDistance ")+f.distance.toFixed(1)+'m · '+(this.left?tr("收线中","Reeling in"):tr("放线中","Letting line out"));
  else if(l)detail=label(l.id)+'\n'+l.kg.toFixed(2)+' kg · '+l.cm.toFixed(1)+' cm · '+(l.record?tr("新纪录！","New record!"):tr("本次钓获","This catch"))+'\n'+(this.journal.saved?tr("已记入图鉴","Recorded in field guide"):this.journal.error?tr("保存失败","Save failed"):tr("保存中","Saving"))+tr(" · 点击关闭"," · Click to close");
  else if(r.state==='windup')detail=tr("蓄力 ","Cast power ")+Math.round(r.power*100)+tr("% · 松开抛竿","% · Release to cast");
  else if(r.state==='floating')detail=(phase==='take'?tr("按左键扬竿 ▾","Left click to set the hook ▾"):phase==='nibble'?tr("轻咬，等待明显下沉","Nibbling; wait for the float to sink"):tr("等浮漂下沉 · 右键回收","Wait for float to sink · Right click to retrieve"))+tr("\n水深 ","\nWater depth ")+r.depth.toFixed(1)+'m'+(!r.waterFresh?tr(" · 等待水样"," · Waiting for water samples"):'');
  this.detail.textContent=detail;this.bar.style.display=f||r.state==='windup'?'block':'none';
  this.band.style.display=f?'block':'none';this.meter.style.left=(100*clamp(f?.tension??r.power,0,1))+'%';this.meter.style.background=f&&f.tension>.85?'#fc6957':'#fff';
 }
 snapshot(){const r=this.rod,f=this.fight,b=this.bite;return {equipped:r.equipped,state:r.state,phase:b?.phase??null,power:r.power,bobber:r.bobber.toArray(),tip:r.tip.toArray(),lineOut:r.lineOut,depth:r.depth,dip:r.dip,waterFresh:r.waterFresh,sample:r.sample,bend:r.bend,rotor:r.rotor,crank:r.crank,bail:r.bail,wind:r.crankRate,gear:7,fish:f?{species:f.species,kg:f.kg,tension:f.tension,surge:f.surge,stamina:f.stamina,distance:f.distance}:null,left:this.left,landing:this.landing,fishVisible:!!this.fish?.visible,rodVisible:r.rodMesh.visible,bobberVisible:r.bobberMesh.visible,lineVisible:r.lineMesh.visible,visual:r.visual.snapshot?.(),counts:{...this.counts},lastHabitat:this.lastHabitat,lastLanding:this.lastLanding,events:this.events.slice(),journal:this.journal.data,journalReady:this.journal.ready,journalSaved:this.journal.saved,journalError:this.journal.error,journalOpen:this.journalOpen,journalStatus:this.journal.status,journalUnsaved:this.journal.unsaved,audioBuffers:Object.keys(this.sound.buffers),audioErrors:this.sound.errors.slice()};}
}

