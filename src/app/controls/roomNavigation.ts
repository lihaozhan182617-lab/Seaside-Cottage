import {tr} from '../../ui/locale.ts';
/** Original Stage34 G narrow-aisle assistance in the single Swash Walker/Rapier world.
 * No coordinates or camera yaw are assigned. Validated substeps are consumed by Walker.stride.
 * Actual capsule radius remains 0.16m; only the numerical KCC offset changes in the approved aisle.
 */
import type {Walker} from './Walker.ts';
import type {RoomPhysics,RoomVisitor} from '../../world/roomPhysics.ts';
import {ROOM_TRANSLATION} from '../../world/roomPhysics.ts';
export const ORIGINAL_AISLE=[[1.45,2.24],[1.513,2.44],[1.513,3.30],[1.42,3.48]] as const;
export const AISLE_SPEED=.58;
export const ROOM_GUIDE_OFFSET=.00025;
export const GUIDE_RADIUS=.16;
const REACH=.42, WAYPOINT_TOL=.00032, SAMPLE=.003;
type P=[number,number];
const dist=(a:P,b:P)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function project(p:P,a:P,b:P){const dx=b[0]-a[0],dz=b[1]-a[1],d=dx*dx+dz*dz;const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/d)):0;const q:P=[a[0]+t*dx,a[1]+t*dz];return {q,t,d:dist(p,q)}}
export function aisleWorldPoints():P[]{return ORIGINAL_AISLE.map(([x,p])=>[ROOM_TRANSLATION[0]+x,ROOM_TRANSLATION[2]-p])}
/** Restrict precision to the actual approved bit of indoor slab. After G cancels mid-gap,
 * this same thin numerical margin permits physical manual egress without shrinking the 160mm capsule.
 * Outside the room/default scenes and a flying/diving person never enter this allowance.
 */
export function isRoomGuideZone(x:number,y:number,z:number):boolean{
 if(Math.abs(y-ROOM_TRANSLATION[1])>.07)return false;
 const p:P=[x,z],q=aisleWorldPoints();
 return q.slice(1).some((b,i)=>project(p,q[i],b).d<.19)||dist(p,q[0])<.45||dist(p,q[q.length-1])<.45;
}
export function isNarrowRoomZone(x:number,y:number,z:number):boolean{
 if(Math.abs(y-ROOM_TRANSLATION[1])>.07)return false;
 const p:P=[x,z],q=aisleWorldPoints();
 // Both real end points have over 64mm physical margin; restore the original
 // offset promptly when the person finishes or cancels here.
 if(dist(p,q[0])<.08||dist(p,q[q.length-1])<.08)return false;
 return q.slice(1).some((b,i)=>project(p,q[i],b).d<.075);
}
type GuidePhase='idle'|'moving'|'complete'|'cancelled'|'blocked';
type GuideSink={setRoomGuidePrecision(on:boolean):void};
export class RoomGuide {
 readonly original=aisleWorldPoints();
 active=false;
 phase:GuidePhase='idle';
 completed=0;
 private noticeText=()=>'';
 get notice(){return this.noticeText();}
 cancelReason:string|null=null;
 private path:P[]=[];
 private next=0;
 private pending:{from:P,want:number,time:number}|null=null;
 private stall=0;
 private minGap=Infinity;
 private length=0;
 private manualResume=false;
 constructor(readonly room:RoomPhysics,readonly physics:GuideSink){}
 private current(w:Walker):P{return [w.eye.x,w.eye.z]}
 private visitor(w:Walker,x:number,z:number):RoomVisitor{return{x,y:w.support,z,radius:GUIDE_RADIUS+ROOM_GUIDE_OFFSET,height:w.visitorHeight}}
 private clear(w:Walker,a:P,b:P){
   const n=Math.max(1,Math.ceil(dist(a,b)/SAMPLE));
   let min=Infinity;
   for(let i=0;i<=n;i++){const t=i/n,v=this.visitor(w,a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);
    // clearance is computed with actual physical radius; the extra numerical skin is separate.
    const g=this.room.clearance({...v,radius:GUIDE_RADIUS});min=Math.min(min,g.gap);
    if(g.gap<ROOM_GUIDE_OFFSET-1e-7)return {ok:false,gap:min,block:g.id};
   }
   return {ok:true,gap:min,block:null};
 }
 private preflight(w:Walker,start:P,path:P[]){
  let here=start,min=Infinity,length=0;for(const to of path){const r=this.clear(w,here,to);min=Math.min(min,r.gap);if(!r.ok)return{ok:false,gap:min,block:r.block,length};length+=dist(here,to);here=to}
  return{ok:true,gap:min,block:null,length}
 }
 private candidate(from:P):P[][]{
  const q=this.original;
  const a=dist(from,q[0]),b=dist(from,q[q.length-1]), candidates:P[][]=[];
  // Original request at either actual approach, no universal remote motion.
  if(Math.min(a,b)<=REACH){if(a<=b)candidates.push([...q]);else candidates.push([...q].reverse())}
  // After an interruption inside the actual aisle, permit a physically preflighted
  // recovery toward either end. This does not position-snap and cannot bypass an obstacle.
  if(this.manualResume){
   let k=-1,p:{q:P;t:number;d:number}|null=null;
   for(let i=0;i<q.length-1;i++){const x=project(from,q[i],q[i+1]);if(!p||x.d<p.d){k=i;p=x}}
   if(p&&p.d<=.02){const f=[p.q,...q.slice(k+1)],r=[p.q,...q.slice(0,k+1).reverse()];const len=(a:P[])=>a.reduce((s,v,i)=>s+dist(i?a[i-1]:from,v),0);candidates.push(...[f,r].sort((a,b)=>len(a)-len(b)))}
  }
  return candidates;
 }
 request(w:Walker,blockedByHands=false){
  if(this.active){this.cancel(w,'G取消');return this.snapshot()}
  if(blockedByHands||w.mode!=='walk'||w.airborne||!this.room.isInterior(w.eye.x,w.eye.y,w.eye.z)||Math.abs(w.support-ROOM_TRANSLATION[1])>.07){
   this.phase='blocked';this.noticeText=()=>blockedByHands?tr("先放下手中物品再对准狭道","Set down the held object before approaching the aisle."):tr("请在房间地面站稳后使用 G","Stand securely on the room floor before using G.");this.cancelReason='posture-or-held';return this.snapshot();
  }
  const from=this.current(w),candidates=this.candidate(from);
  if(!candidates.length){this.path=[];this.next=0;this.minGap=Infinity;this.length=0;this.phase='blocked';this.noticeText=()=>tr("请先走到椅子与床之间的狭道入口，再按 G","Walk to the entrance of the aisle between the chair and bed, then press G.");this.cancelReason='not-near-original-entrance';return this.snapshot()}
  let best=null;
  for(const p of candidates){const pre=this.preflight(w,from,p);best=pre;if(!pre.ok)continue;
   this.path=p;this.next=0;this.pending=null;this.stall=0;this.minGap=pre.gap;this.length=0;this.cancelReason=null;this.active=true;this.phase='moving';
   this.noticeText=()=>tr("沿原狭道精确前进 · G / WASD / ESC 可取消","Walking precisely along the aisle · G / WASD / Esc to cancel");
   this.physics.setRoomGuidePrecision(true);w.clearRoomGuideStep();w.halt();return this.snapshot();
  }
  this.phase='blocked';this.cancelReason=best?.block??'aisle-obstructed';this.minGap=best?.gap??Infinity;
  this.noticeText=()=>tr("狭道被当前家具姿态挡住，请先让椅子归位","Furniture is blocking the aisle. Return the chair to its resting position.");return this.snapshot()
 }
 cancel(w:Walker,reason='已取消'){
  this.active=false;this.phase='cancelled';this.noticeText=()=>tr("已取消狭道辅助，可自由移动","Aisle assistance cancelled. Move freely.");this.cancelReason=reason;this.manualResume=true;
  this.pending=null;this.physics.setRoomGuidePrecision(false);w.clearRoomGuideStep();
 }
 update(w:Walker,dt:number,paused=false,blockedByHands=false){
  if(!this.active)return;
  if(paused||blockedByHands||w.mode!=='walk'||w.airborne||!this.room.isInterior(w.eye.x,w.eye.y,w.eye.z)||w.takeRoomGuideInterruption()){
   this.cancel(w,paused?'paused':blockedByHands?'hands-busy':'manual-or-posture');return
  }
  const at=this.current(w);
  if(this.pending){const actual=dist(at,this.pending.from);this.length+=actual;
   if(actual<Math.min(this.pending.want*.22,.00065))this.stall+=Math.min(dt,.067);else this.stall=0;
   if(this.stall>.28){this.cancel(w,'rapier-blocked');this.phase='blocked';this.noticeText=()=>tr("实际碰撞阻挡，辅助已停止","Movement stopped because of a physical obstruction.");return}
  }
  while(this.next<this.path.length&&dist(at,this.path[this.next])<WAYPOINT_TOL)this.next++;
  if(this.next>=this.path.length){
   this.active=false;this.phase='complete';this.completed++;this.pending=null;this.manualResume=false;this.noticeText=()=>tr("已通过原房间狭道","Narrow aisle crossed.");this.cancelReason=null;
   this.physics.setRoomGuidePrecision(false);w.clearRoomGuideStep();return;
  }
  const goal=this.path[this.next],length=dist(at,goal),step=Math.min(AISLE_SPEED*Math.max(0,dt),length,.012);
  if(step<1e-7)return;
  const end:P=[at[0]+(goal[0]-at[0])*step/length,at[1]+(goal[1]-at[1])*step/length],clear=this.clear(w,at,end);
  this.minGap=Math.min(this.minGap,clear.gap);
  if(!clear.ok){this.cancel(w,'dynamic-obstacle:'+clear.block);this.phase='blocked';this.noticeText=()=>tr("当前家具阻挡了真实路径，辅助已停止","Furniture is blocking the physical route. Assistance stopped.");return}
  this.physics.setRoomGuidePrecision(true);
  this.pending={from:at,want:step,time:dt};w.queueRoomGuideStep(end[0]-at[0],end[1]-at[1]);
 }
 snapshot(){return{active:this.active,phase:this.phase,completed:this.completed,next:this.next,points:this.path.map(p=>[...p]),notice:this.notice,cancelReason:this.cancelReason,physicalRadiusM:GUIDE_RADIUS,numericalOffsetM:ROOM_GUIDE_OFFSET,minPhysicalGapM:Number.isFinite(this.minGap)?this.minGap:null,distanceM:this.length,manualResume:this.manualResume}}
}
