import {tr} from '../ui/locale.ts';
import { SETTINGS, type Settings, type SettingKey, type Values } from '../app/settings.ts';
import { roomActionDefaults, type RoomMotionPort } from '../room/physics-port.ts';
import { captureEntities, validateEntities, restoreEntities, primeEntityGround, syncEntityLedger, assertEntitiesSafe } from './WorldEntities.ts';
import { chooseLegacyChairPlacement } from './LegacyChairRestore.ts';
import type { Physics } from '../physics/Physics.ts';
import type { Spawner } from '../app/spawn.ts';
import type { Controls } from '../app/controls/index.ts';
import type { BoatSystem } from '../marine/BoatSystem.ts';

// Store only spatial/world state. Browser tabs, paths, titles, raw audio, current song and profile data never enter a slot.
const weatherKeys = ['time','timelapse','haze','clouds','cumulus','swellHeight','swellPeriod','swellAngle','wind','windAngle','tide','clarity','tint','foam','caustics'] as const;
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const simple=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
function keys(x:unknown,expected:readonly string[]):asserts x is Record<string,any>{if(!simple(x)||Object.keys(x).length!==expected.length||!expected.every(k=>Object.hasOwn(x,k)))throw Error(tr("存档字段不完整或不兼容","Save fields are incomplete or incompatible."))}
function vector(x:unknown,length:number,lo:number,hi:number){if(!Array.isArray(x)||x.length!==length||!x.every(v=>finite(v,lo,hi)))throw Error(tr("存档灯光值无效","Invalid saved lighting values."))}
const actionKeys=Object.keys(roomActionDefaults);
export interface GameContext {
  physics:Physics;spawner:Spawner;controls:Controls;boat:BoatSystem;
  room:any;motion:RoomMotionPort;studio:any;fishing:any;settings:Settings;
  dayPreset:(i?:number)=>number;lapse:(v?:number)=>number; guided:()=>boolean;
}
export function ready(g:GameContext){
 if(g.studio?.pc.active||g.guided()||g.fishing.journalOpen)throw Error(tr("请退出电脑、房间引导或图鉴后再操作。","Exit the computer, room assistance, or field guide first."));
 if(!['idle','stowed'].includes(g.fishing.rod.state)||g.fishing.landing||g.fishing.fight)throw Error(tr("请先收回鱼线并完成钓获结算。","Reel in the line and finish the catch first."));
 assertEntitiesSafe(g.physics,g.controls);
}
export async function journalSettled(g:GameContext){
 const j=g.fishing.journal;await j.loaded;await j.flushed();
 if(!j.ready||!j.hasConfirmed||j.unsaved||j.error)throw Error(tr("钓鱼图鉴读写尚未成功；为保护累计记录，本次不操作存档。","The fishing field guide has not been read or written successfully. Save operations are suspended to protect cumulative records."));
 return Object.values(j.data.species).reduce<number>((a,x:any)=>a+x.count,0);
}
export async function captureGame(g:GameContext){
 syncEntityLedger(g.controls);ready(g);
 const motion=g.motion.serialize();
 // A playing record and track metadata are never replayed when a world is loaded.
 motion.state.Record=false;motion.phase.Record=0;
 const mix=g.room.lightMix.snapshot(),m=g.studio?.music;
 return {format:1,entities:captureEntities(g.physics,g.spawner,g.controls,g.boat),
  room:{motion,variant:g.room.metrics().variant,weights:mix.weights,kelvin:mix.kelvin,dayPreset:g.dayPreset(),platterAngle:g.studio?.deck.platter.rotation.y??0},
  weather:Object.fromEntries(weatherKeys.map(k=>[k,g.settings.get(k)])),
  wheel:g.room.input.controlPose("Mouse27_Wheel")?.angle??0,lapse:g.lapse(),music:{volume:m?.volume??.45,muted:m?.muted??false},journalCount:await journalSettled(g)};
}
export function validateGame(x:unknown,g:GameContext):asserts x is Awaited<ReturnType<typeof captureGame>>{
 keys(x,['format','entities','room','weather','music','journalCount','wheel','lapse']);
 if(x.format!==1||!Number.isSafeInteger(x.journalCount)||x.journalCount<0||x.journalCount>18e9)throw Error(tr("图鉴标记或存档版本无效","Invalid field-guide marker or save version."));
 validateEntities(x.entities,g.physics,g.spawner,g.boat);
 keys(x.room,['motion','variant','weights','kelvin','dayPreset','platterAngle']);const r=x.room;
 if(![1,2].includes(r.variant)||![0,1,2].includes(r.dayPreset))throw Error(tr("存档房间配色或时段无效","Invalid saved room colour scheme or time of day."));
 vector(r.weights,4,0,1.6);vector(r.kelvin,4,2200,8500);
 keys(r.motion,['schema','state','phase','disc','starAge']);const m=r.motion;
 if(m.schema!==1||!finite(m.disc,-7,7)||!finite(m.starAge,0,1e10))throw Error(tr("房间动作数值无效","Invalid room action values."));
 keys(m.state,actionKeys);keys(m.phase,actionKeys);
 for(const k of actionKeys)if(typeof m.state[k]!=='boolean'||!finite(m.phase[k],0,1))throw Error(tr("房间门窗/灯具值无效","Invalid room door, window or light values."));
 if(m.state.Record||m.phase.Record!==0)throw Error(tr("世界档禁止自动播放音乐","World saves cannot autoplay music."));
 keys(x.weather,weatherKeys);for(const k of weatherKeys){
  const def=SETTINGS[k],v=x.weather[k];
  if(def.kind==='range'?!finite(v,def.min,def.max):!def.options.some(o=>o.id===v))throw Error(tr("存档天气数据无效：","Invalid saved weather data: ")+k);
 }
 if(!finite(x.wheel,-Math.PI-.000001,Math.PI+.000001)||!finite(x.lapse,0,.002001))throw Error(tr("鼠标滚轮或天气钟数值无效","Invalid mouse-wheel or weather-clock values."));
 keys(x.music,['volume','muted']);if(!finite(r.platterAngle,-7,7)||!finite(x.music.volume,0,1)||typeof x.music.muted!=='boolean')throw Error(tr("音乐偏好无效","Invalid music preferences."));
}
/** Preflight only. Never mutate the incoming on-disk metadata or a live physics state. */
export function prepareLegacyRoomRestore(g:GameContext,game:Awaited<ReturnType<typeof captureGame>>){
 const p=game.entities.player,w=p.walker,r=game.room.motion,rp=g.motion.physics;
 if(game.entities.boat.mode!=='shore'||w.mode!=='walk'||w.airborne||w.landing||!rp.isInterior(...w.eye as [number,number,number])||
    Math.abs(w.support-rp.roomMatrix.elements[13])>=.055)return{game,warning:undefined,migrated:false};
 const visitor={x:w.eye[0],y:w.support,z:w.eye[2],radius:.16,height:Math.max(.62,w.eye[1]+w.headroom-w.support)};
 const probe=(roll:number,legacy:boolean,dx:number,dz:number)=>g.motion.legacyChairProbe(r,visitor,roll,legacy,dx,dz);
 // A hand-held bucket has world-space slosh/position data. Refuse a relocation rather than rewriting its ledger.
 const plan=chooseLegacyChairPlacement(r.phase.Roll,r.state.Roll,probe,p.hands.bucket.where!=='hand');
 if(!plan)return{game,warning:undefined,migrated:false};
 const next=structuredClone(game),q=next.entities.player;
 next.room.motion.phase.Roll=plan.roll;next.room.motion.state.Roll=!!plan.roll;
 if(plan.distance>0){
  q.walker.eye[0]+=plan.dx;q.walker.eye[2]+=plan.dz;q.view.position[0]+=plan.dx;q.view.position[2]+=plan.dz;
  // Stop only the residual horizontal motion left from the old incompatible stand point.
  q.walker.velocity[0]=q.walker.velocity[2]=0;
  q.walker.movement[0]=[0,0];q.walker.movement[2]=[0,0];
  for(const foot of [q.steps.left,q.steps.right])if(Math.hypot(foot[0]-w.eye[0],foot[2]-w.eye[2])<2){foot[0]+=plan.dx;foot[2]+=plan.dz}
 }
 validateGame(next,g);
 const warning=plan.distance>0?tr("旧椅活动范围变化，玩家安全移至同屋附近 ","The older chair movement range changed. The player was moved safely by ")+(plan.distance*100).toFixed(1)+tr(" cm；原存档未改动。"," cm within the same room; the original save is unchanged."):tr("旧椅活动范围变化，已在本次加载中调整椅子至安全位置；原存档未改动。","The older chair range changed. The chair was adjusted to a safe position during this load; the original save is unchanged.");
 return{game:next,warning,migrated:true};
}

export function applyWeather(g:GameContext,game:Awaited<ReturnType<typeof captureGame>>){
 // Actually rebind Swash/light uniforms; never restore scene selectors, quality or device prefs from a world.
 g.settings.apply(game.weather as Partial<Values>);g.dayPreset(game.room.dayPreset);g.lapse(game.lapse);
}
export async function restoreGame(g:GameContext,game:Awaited<ReturnType<typeof captureGame>>){
 const m=g.studio?.music;if(m){m.stop();m.command('volume',game.music.volume);if(m.muted!==game.music.muted)m.command('mute');m.arm=1;g.studio.deck.platter.rotation.y=game.room.platterAngle;g.studio.deck.tick(0);m.notify()}
 g.fishing.setEquipped(false);
 const r=game.room;g.motion.restore(r.motion);g.room.input.restoreWheel(game.wheel);g.room.setVariant(r.variant);
 for(let i=0;i<4;i++){g.room.lightMix.setWeight(i,r.weights[i]);g.room.lightMix.setTemperature(i,r.kelvin[i])}
 restoreEntities(game.entities,g.physics,g.spawner,g.controls,g.boat);
 await primeEntityGround(g.physics,g.controls,g.boat);
 // Deliberately don't write FishingJournal or create a new catch. It is a separate lifetime ledger.
}
