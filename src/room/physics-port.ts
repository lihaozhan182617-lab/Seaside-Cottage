import {tr} from '../ui/locale.ts';
/** Original stage34 room interaction semantics, applied to room-local graph in the island scene.
 * No second camera, listener, render loop or player. Caller supplies its existing camera and actual visitor capsule.
 * CPU mesh/rig poses are synchronized with the single Rapier world by RoomPhysics.
 * Lighting and material emitters are hooks for the shared room renderer so no WebGL-only lights are instantiated here.
 */
import {Box3,MathUtils,Object3D,Raycaster,Vector2,Vector3,type Camera} from 'three/webgpu';
import {roomNode,type RoomVisitor,type RoomPhysics} from '../world/roomPhysics.ts';
import {RoomGift2D} from './private-gift-2d.ts';

export const roomActionDefaults={Door:false,Chair:false,Roll:false,Blind:false,Tilt:false,BedLamp:true,TaskLamp:false,CeilingLamp:true,Record:false,Monitor:true,MysterySeat:false,Drawer1:false,Drawer2:false,Drawer3:false,Drawer4:false};
export type RoomAction=keyof typeof roomActionDefaults;
type Fractions=Record<RoomAction,number>;
export interface RoomActionHooks{
  /** Logical lighting/material state; visual renderer uses its own materials, probes and same sun. */
  onVisualState?:(state:Readonly<typeof roomActionDefaults>,phase:Readonly<Fractions>,dt:number)=>void;
  onNotice?:(text:string)=>void;
  onMoved?:(ids:readonly string[])=>void;
}
const ids=Object.keys(roomActionDefaults) as RoomAction[];
const smooth=(x:number)=>x*x*(3-2*x),lerp=MathUtils.lerp;
const rate=(id:RoomAction)=>id==='Door'?1/.85:id==='Blind'?1.1:id==='Roll'?1/.8:id==='Record'?1.3:2;
const movable=(id:RoomAction):string[]=>id==='Door'?['DoorPivot']:id==='Roll'?['ChairBase','ChairSeat']:id.startsWith('Drawer')?[id]:[];
const label=():Partial<Record<RoomAction,string>>=>({Door:tr("门","door"),Chair:tr("移动椅子","move chair"),Roll:tr("移动椅子","move chair"),Blind:tr("升降百叶","raise/lower blinds"),Tilt:tr("调节百叶角度","tilt blind slats"),BedLamp:tr("床头灯","bedside lamp"),TaskLamp:tr("台灯","desk lamp"),CeilingLamp:tr("顶灯","ceiling light"),Record:tr("唱机","record player"),Monitor:tr("显示器","monitor"),MysterySeat:tr("惊喜方凳","surprise stool"),Drawer1:tr("抽屉1","drawer 1"),Drawer2:tr("抽屉2","drawer 2"),Drawer3:tr("抽屉3","drawer 3"),Drawer4:tr("抽屉4","drawer 4")});
function optional(model:Object3D,name:string){try{return roomNode(model,name)}catch{return null}}
function cloneRecord(v:Fractions):Fractions{return {...v}}
export class RoomMotionPort{
 externalRecord=false;studioHit:Object3D|null=null;
 readonly state={...roomActionDefaults};
 readonly phase=Object.fromEntries(ids.map(id=>[id,Number(roomActionDefaults[id])])) as Fractions;
 readonly door:Object3D;
 readonly chair:Object3D;
 readonly seat:Object3D;
 readonly drawers:{node:Object3D;home:number;travel:number;id:RoomAction}[];
 readonly slats:{node:Object3D;y:number}[];
 readonly rail:Object3D;readonly tapes:Object3D[];
 readonly platter:Object3D;readonly arm:Object3D;readonly star:Object3D;readonly rocker:Object3D;
 private readonly chairHome:Vector3;
 private readonly slideActive=new Set<RoomAction>();
 /** Original desk fronts face +X. Tuck toward the open knee space; pull 230mm straight back to the proven original pose. */
 readonly chairSlide={tucked:-.23,pulled:0};
 chairPosition(out=true){return this.chair.parent!.localToWorld(this.chairHome.clone().add(new Vector3(out?this.chairSlide.pulled:this.chairSlide.tucked,0,0)))}
 setChair(out:boolean,visitor:RoomVisitor){
  if(this.state.Roll===out)return true;
  return !this.activate('Roll',false,visitor).blocked;
 }
 private motionSound(id:RoomAction){
  if(typeof window==='undefined')return;
  const direction=this.state[id]?'out':'in';
  const node=id==='Roll'?this.chair:this.drawers.find(d=>d.id===id)?.node;
  if(!node)return;
  const {x,y,z}=node.getWorldPosition(new Vector3());
  window.dispatchEvent(new CustomEvent(id==='Roll'?'r188:chair-slide':'r188:drawer-slide',{detail:{id,direction,position:{x,y,z}}}));
 }
 private readonly ray=new Raycaster();
 private readonly center=new Vector2();
 private readonly win:Box3;
 private readonly doorSweepBox:Box3;
 private focusInterval=0;
 hover:RoomAction|null=null;notice='';
 private noticeFor=0;
 private disc=0;
 private starAge=0;
 readonly gift2D:RoomGift2D;
 private readonly lampVisuals:Record<string,number>={BedLamp:.28,TaskLamp:.25,CeilingLamp:1.35};
 constructor(readonly model:Object3D,readonly physics:RoomPhysics,readonly hooks:RoomActionHooks={}){
  this.door=roomNode(model,'DoorPivot');this.chair=roomNode(model,'ChairBase');this.seat=roomNode(model,'ChairSeat');this.chairHome=this.chair.position.clone();
  this.drawers=Array.from({length:4},(_,i)=>{const id=('Drawer'+(i+1)) as RoomAction,node=roomNode(model,id),travel=Number(node.userData.travel_m);if(Math.abs(travel-.285)>.00001)throw Error('Original drawer travel is not .285m '+id);return {id,node,home:node.position.x,travel}});
  this.slats=Array.from({length:26},(_,i)=>{let node=roomNode(model,'Slat'+String(i).padStart(2,'0'));return {node,y:node.position.y}});
  this.rail=roomNode(model,'LiftRail');this.tapes=['Tape0','Tape1'].map(n=>roomNode(model,n));
  this.platter=roomNode(model,'Platter');this.arm=roomNode(model,'ToneArm');this.star=roomNode(model,'HiddenStar');this.rocker=roomNode(model,'WallSwitch');
  this.gift2D=new RoomGift2D(this.star);
  // Keep the original original room-local blind fallback and metric reach, translated to the actual single world.
  this.win=new Box3(new Vector3(.90,.89,-4.275),new Vector3(2.30,2.36,-4.12)).applyMatrix4(physics.roomMatrix);
  // Conservative full original door sweep incl. handle protrusions, exact physical room matrix.
  this.doorSweepBox=new Box3(new Vector3(.42,0,-.04),new Vector3(1.40,2.10,1.00)).applyMatrix4(physics.roomMatrix);
  this.ray.far=2.85;this.pose(this.phase);this.physics.sync();this.visual(0);
 }
 private pose(p:Fractions){
  this.door.rotation.y=-Math.PI*.5*smooth(p.Door);
  const r=smooth(p.Roll);
  this.seat.rotation.y=0;this.chair.position.copy(this.chairHome);this.chair.position.x+=lerp(this.chairSlide.tucked,this.chairSlide.pulled,r);
  for(const d of this.drawers)d.node.position.x=d.home+d.travel*smooth(p[d.id]);
  // Only local anchors change here. hitVisitor/sync update the specific world matrices;
  // the real renderer updates child matrices once, not 12 full room traversals per preflight.
  this.door.updateMatrix();this.chair.updateMatrix();this.seat.updateMatrix();for(const d of this.drawers)d.node.updateMatrix();
 }
 private visual(dt:number,camera?:Vector3){
  const p=this.phase,lift=smooth(Math.max(0,(p.Blind-.28)/.72)),flatten=smooth(Math.min(1,p.Blind/.28));
  for(let i=0;i<this.slats.length;i++){const s=this.slats[i];s.node.position.y=lerp(s.y,1.235+.006*i,lift);s.node.rotation.x=lerp(Math.atan(1.75),1.54,smooth(p.Tilt))*(1-flatten)}
  this.rail.position.y=1.215*lift;for(const tape of this.tapes)tape.scale.y=1-1.215*lift/1.4;
  this.rocker.rotation.x=(p.CeilingLamp-.5)*.16;
  if(!this.externalRecord){this.disc=(this.disc-dt*p.Record*3.49066)%(2*Math.PI);this.platter.rotation.y=this.disc;this.arm.rotation.y=.66*(1-smooth(p.Record));this.arm.position.y=.094+.012*Math.sin(Math.PI*p.Record);}
  this.star.visible=false;this.star.position.y=.19+.36*smooth(p.MysterySeat);
  this.starAge+=dt;this.gift2D.tick(dt,p.MysterySeat,camera);
  this.hooks.onVisualState?.(this.state,this.phase,dt);
 }
 private blocked(){this.notice=tr("请让出家具或门扇的活动空间","Please clear the movement area of the furniture or door.");this.noticeFor=1.3;this.hooks.onNotice?.(this.notice)}
 /** Original 2.85m real scene-ray, including opaque furniture occluding what is behind it. No screen-space faux button. */
 focus(camera:Camera):RoomAction|null{
  this.studioHit=null;
  camera.updateWorldMatrix(true,false);this.ray.setFromCamera(this.center,camera);
  const earlyEye=this.ray.ray.origin;
  // Only exterior door interaction is possible. Reject before traversing the 34 room mesh tree,
  // when the real complete door sweep's conservative bounds are outside 2.85m.
  if(!this.physics.isInterior(earlyEye.x,earlyEye.y,earlyEye.z)&&this.doorSweepBox.distanceToPoint(earlyEye)>2.85)return null;
  this.model.updateWorldMatrix(true,true);
  const visible=(h:{object:Object3D})=>{
    for(let n:Object3D|null=h.object;n;n=n.parent)if(!n.visible||n.userData.r188Retired27||n.userData.r188Retired34||n.userData.r188Retired32||n.userData.r188Retired33)return false;
    return true;
  };
  const idOf=(node:Object3D):RoomAction|null=>{for(let n:Object3D|null=node;n;n=n.parent){const id=n.userData.action_id;if(ids.includes(id))return id}return null};
  const hit=this.ray.intersectObject(this.model,true).find(visible);
  const eye=this.ray.ray.origin.clone(),direction=this.ray.ray.direction.clone();
  const inside=this.physics.isInterior(eye.x,eye.y,eye.z);
  // Glass is an actual closed boundary. Only a real door is usable from outside.
  const winPoint=inside?this.ray.ray.intersectBox(this.win,new Vector3()):null;
  if(winPoint&&eye.distanceTo(winPoint)<Math.min(2.85,hit?.distance??Infinity))return 'Blind';
  if(inside&&hit&&hit.distance<=2.85)this.studioHit=hit.object;
  const direct=hit?idOf(hit.object):null;
  if(direct&&inside)return direct;
  if(direct==='Door'&&hit&&this.physics.canReachDoor(eye,direction,hit.distance))return direct;
  // Original cone 0.72 and reach 2.85. Confirm direct sight to the original
  // opening target separately, never selecting the door through a wall or cabinet.
  const at=new Vector3(.935,1.13,0).applyMatrix4(this.physics.roomMatrix),dir=at.clone().sub(eye),len=dir.length();
  if(len<2.85&&dir.normalize().dot(direction)>.72){
    this.ray.set(eye,dir);const targetHit=this.ray.intersectObject(this.model,true).find(visible);
    if((!targetHit||targetHit.distance>=len-.10||idOf(targetHit.object)==='Door')&&(inside||this.physics.canReachDoor(eye,dir,len)))return 'Door';
  }
  return null;
 }
 prompt(){
  if(this.noticeFor>0)return tr('请让出家具或门扇的活动空间','Please clear the movement area of the furniture or door.');if(!this.hover)return '';
  const id=this.hover,on=this.state[id];
  if(id.startsWith('Drawer'))return tr("E：","E: ")+(on?tr("关闭","Close "):tr("打开","Open "))+label()[id];
  if(id==='Door')return tr("E：","E: ")+(on?tr("关门","Close door"):tr("打开门","Open door"));
  if(id==='Chair'||id==='Roll')return tr("E / Q：","E / Q: ")+(this.state.Roll?tr("推回椅子","Push chair in"):tr("拉出椅子","Pull chair out"));
  if(id==='Blind')return tr("E：","E: ")+(on?tr("放下百叶","Lower blinds"):tr("升起百叶","Raise blinds"))+(on?'':tr("　Q："," · Q: ")+(this.state.Tilt?tr("打开百叶角","Open blind slats"):tr("关闭百叶角","Close blind slats")));
  if(id==='Record')return tr("E：","E: ")+(on?tr("停止唱片","Stop record"):tr("播放唱片","Play record"));
  if(id==='Monitor')return tr("E：","E: ")+(on?tr("熄灭","Turn off "):tr("唤醒","Wake "))+tr("显示器","monitor");
  if(id==='MysterySeat')return tr("E / 鼠标：","E / Mouse: ")+(on?tr("放回礼物","Put gift away"):tr("打开礼物","Open gift"));
  return tr('E：','E: ')+(on?tr('关闭','Turn off '):tr('打开','Turn on '))+label()[id];
 }

 /** Action is called with explicit current live visitor foot position and collider height. */
 activate(id:RoomAction|null,alt:boolean,visitor:RoomVisitor):{handled:boolean;blocked:boolean;action:RoomAction|null}{
  if(!id||!ids.includes(id))return{handled:false,blocked:false,action:null};
  if(id==='Chair')id='Roll';else if(alt&&id!=='Roll'){if(id==='Blind'&&!this.state.Blind)id='Tilt';else return{handled:true,blocked:false,action:id}}
  const targets=movable(id),before=cloneRecord(this.phase),end=Number(!this.state[id]);
  if(targets.length&&this.physics.sweepBlocked(targets,visitor,t=>{let p={...before};p[id!]=lerp(before[id!],end,t);this.pose(p)},()=>this.pose(before))){
   this.blocked();return{handled:true,blocked:true,action:id}
  }
  this.state[id]=!this.state[id];if(id==='MysterySeat'){if(this.state[id])this.gift2D.open();else this.gift2D.close()}this.slideActive.delete(id);this.noticeFor=0;return{handled:true,blocked:false,action:id};
 }
 /** Caller uses current shared camera for focus; no DOM key handlers in this module. */
 act(camera:Camera,alt:boolean,visitor:RoomVisitor){this.hover=this.focus(camera);return this.activate(this.hover,alt,visitor)}
 tick(dt:number,visitor:RoomVisitor,camera?:Camera){
  const old=cloneRecord(this.phase);
  const moving:RoomAction[]=[];
  for(const id of ids){let d=Number(this.state[id])-this.phase[id];if(d){const target=Number(this.state[id]),step=rate(id)*dt;this.phase[id]=Math.abs(d)<=step+1e-10?target:this.phase[id]+Math.sign(d)*step;if(movable(id).length)moving.push(id)}}
  // Motion is physically validated again frame-by-frame if a visitor stepped into the sweep after initial preflight.
  if(moving.length)this.pose(this.phase);
  let changed:string[]=[];
  for(const id of moving){
   let test=movable(id);if(this.physics.hitVisitor(visitor,test)){this.phase[id]=old[id];this.state[id]=!this.state[id];this.slideActive.delete(id);this.pose(this.phase);this.blocked()}else {
    changed.push(...test);
    if((id==='Roll'||id.startsWith('Drawer'))&&!this.slideActive.has(id)&&Math.abs(this.phase[id]-old[id])>1e-10){
      this.slideActive.add(id);this.motionSound(id);
    }
    if(this.phase[id]===Number(this.state[id]))this.slideActive.delete(id);
   }
  }
  this.physics.sync();if(changed.length)this.hooks.onMoved?.([...new Set(changed)]);
  this.visual(dt,camera?.getWorldPosition(new Vector3()));
  this.noticeFor=Math.max(0,this.noticeFor-dt);this.focusInterval-=dt;if(camera&&this.focusInterval<=0){this.hover=this.focus(camera);this.focusInterval=.085}
 }
 reset(visitor?:RoomVisitor){
  const before=cloneRecord(this.phase),next=Object.fromEntries(ids.map(k=>[k,Number(roomActionDefaults[k])])) as Fractions;
  // Reset must not close a door or retract furniture through the visitor.
  if(visitor){for(const id of ids){const t=movable(id);if(!t.length)continue;if(this.physics.sweepBlocked(t,visitor,u=>{let p={...before};p[id]=lerp(before[id],next[id],u);this.pose(p)},()=>this.pose(before))){this.blocked();return false}}}
  this.slideActive.clear();Object.assign(this.state,roomActionDefaults);Object.assign(this.phase,next);this.disc=0;this.starAge=0;this.gift2D.close();this.noticeFor=0;this.pose(this.phase);this.physics.sync();this.visual(0);return true
 }
 /** Pure temporary room pose check: no Rapier sync, sound, visual hooks, or persistent state. */
 legacyChairProbe(data:ReturnType<RoomMotionPort['serialize']>,visitor:RoomVisitor,roll:number,legacy:boolean,dx=0,dz=0){
  const before=cloneRecord(this.phase),phase={...data.phase,Roll:roll};const moved={...visitor,x:visitor.x+dx,z:visitor.z+dz};
  const local=this.physics.toRoom(moved.x,moved.y,moved.z),r=moved.radius??.16;
  const inside=local.x>=r&&local.x<=3.2-r&&local.z>=-4.2+r&&local.z<=-r&&Math.abs(local.y)<.055;
  try{
   this.pose(phase);
   if(legacy){
    // Exact original 17U rolling/rotation pose; only evaluating its actual old collision.
    const k=smooth(phase.Roll),t=smooth(phase.Chair);
    this.seat.rotation.y=t*Math.PI/2;this.chair.position.copy(this.chairHome);
    this.chair.position.x+=.082*k+.037*Math.sin(t*Math.PI);this.chair.position.z+=.19*k;
    this.chair.updateMatrix();this.seat.updateMatrix();
   }
   return{inside,chairBlocked:!!this.physics.hitVisitor(moved,['ChairBase','ChairSeat']),blocked:!!this.physics.hitVisitor(moved),gap:this.physics.clearance(moved).gap};
  }finally{this.pose(before)}
 }

 /** Save/restore pure logical state without replacing the actual model, geometry or renderer. */
 serialize(){return {schema:1,state:{...this.state},phase:{...this.phase},disc:this.disc,starAge:this.starAge}}
 restore(data:ReturnType<RoomMotionPort['serialize']>,visitor?:RoomVisitor){
  if(data.schema!==1||ids.some(id=>typeof data.state[id]!=='boolean'||!Number.isFinite(data.phase[id])||data.phase[id]<0||data.phase[id]>1)||!Number.isFinite(data.disc))throw Error('Invalid R188 room interaction state');
  const before=cloneRecord(this.phase),all=this.physics.info.dynamic;
  // Schema 1 retains Chair as a compatibility field; older rotated chairs normalize.
  data={...data,state:{...data.state,Chair:false},phase:{...data.phase,Chair:0}};
  if(visitor&&this.physics.sweepBlocked(all,visitor,t=>{const p={...before};for(const id of ids)p[id]=lerp(before[id],data.phase[id],t);this.pose(p)},()=>this.pose(before))){this.blocked();return false}
  this.slideActive.clear();Object.assign(this.state,data.state);Object.assign(this.phase,data.phase);this.disc=data.disc;this.starAge=Number.isFinite(data.starAge)?data.starAge:0;if(data.state.MysterySeat)this.gift2D.open(true);else this.gift2D.close();this.pose(this.phase);this.physics.sync();this.visual(0);return true
 }
 snapshot(){return {hover:this.hover,state:{...this.state},phase:{...this.phase},drawers:this.drawers.map(d=>d.node.position.x),chair:this.chair.position.toArray(),angle:this.seat.rotation.y,door:this.door.rotation.y,slat:this.slats[0].node.rotation.x,rail:this.rail.position.y,lamps:[this.lampVisuals.BedLamp*this.phase.BedLamp,this.lampVisuals.TaskLamp*this.phase.TaskLamp,this.lampVisuals.CeilingLamp*this.phase.CeilingLamp],disc:this.platter.rotation.y,arm:this.arm.rotation.y,screen:.5*this.phase.Monitor,star:this.star.position.y,gift2D:this.gift2D.snapshot(),notice:this.noticeFor>0?this.notice:null}}
}
export function installRoomMotion(model:Object3D,physics:RoomPhysics,hooks:RoomActionHooks={}){return new RoomMotionPort(model,physics,hooks)}
