import {tr} from '../ui/locale.ts';
/** R188 host for the pinned Tidewater physical model. One world, one swimmer, one ocean.
 * BoatController owns sole dynamic integration at 120Hz; the Rapier compound just follows it.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, Quaternion, MathUtils, Raycaster, Vector2 } from 'three/webgpu';
import type { App } from '../app/App.ts';
import type { MoveInput, Walker } from '../app/controls/Walker.ts';
import { EYE_HEIGHT } from '../app/controls/Walker.ts';
import type { Controls } from '../app/controls/Controls.ts';
import type { IslandWaterProbe } from '../world/islandWaterProbe.ts';
import { validateSwimPacket, type WaterProbePoint, type WaterProbePacket } from '../world/swimmerWater.ts';
import { GROUPS } from '../physics/groups.ts';
// JS sources of the pinned MIT reference boat, adapted to the Island host.
// @ts-ignore
import { BoatModel } from './tidewater/BoatModel.js';
// @ts-ignore
import { BoatController } from './tidewater/BoatController.js';

type XZ=[number,number];
type BoatMode='shore'|'deck'|'helm';
interface Gangway { pier:Vector3; inner:Vector3; outer:Vector3; over:Vector3; rail:Vector3; waterOnly?:boolean; deckPath?:Vector3[]; rescue?:CrossPoint[]; }
interface CrossPoint { point:Vector3; local:boolean; height?:number; }
interface Crossing { boarding:boolean; route:Gangway; points:CrossPoint[]; index:number; elapsed:number; staleSec:number; fromWater:boolean; rescueHeight?:number; }
export type FloatSample=WaterProbePoint&{epoch:number;simTick:number;tSimSec:number;ageSec:number;readbackMs:number};
interface Box { tag:string; center:Vector3;half:Vector3;walkable:boolean;solid:boolean }
interface Pier {deckY:number;headX:number;centerZ:number;berthDeckWidthM:number;berthLengthM:number;boatCenterXZ:XZ}
const WIDTH=.24, HEAD=1.7, MAX_AGE=.12;
const clamp=MathUtils.clamp;
const wrap=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));

/** The original query ABI. No guessed sea height is published into the integrator. */
class HullQuery {
 readonly points:XZ[]=Array.from({length:32},()=>[0,0]);
 readonly cpu=new Float32Array(128);
 readonly resultInputs=new Float32Array(128);
 readonly wet=new Uint8Array(32);
 latency=.03; cpuValid=false;version=0;resultTime=0;
 allocate(name:string,n:number){if(name!=='boatHull'||n!==32)throw Error('Tidewater 32 sample contract changed');return 0}
 setPoint(i:number,x:number,z:number){this.points[i]=[x,z]}
 accept(p:WaterProbePacket){for(let i=0;i<32;i++){const s=p.points[i],k=i*4;
   this.cpu[k]=s.etaY??s.macroSurfaceY;this.cpu[k+1]=s.normalYUp?.[0]??0;this.cpu[k+2]=s.normalYUp?.[2]??0;this.wet[i]=s.wet?1:0;
   this.resultInputs[k]=s.x;this.resultInputs[k+1]=s.z;
 }this.cpuValid=true;this.resultTime=p.tSimSec;this.latency=clamp(p.ageSec,.005,.085);this.version++;}
}

export class BoatSystem{
 readonly model:any;
 readonly controller:any;
 readonly pier:Pier;
 readonly query=new HullQuery();
 readonly rigid:RAPIER.RigidBody;
 readonly deckBoxes:Box[];
 private crossing:Crossing|null=null;
 private readonly pointerRay=new Raycaster();
 private crossNoticeUntil=-Infinity;
 private modeNow:BoatMode='shore';
 get mode():BoatMode{return this.modeNow}
 private deckPos=new Vector3();
 private deckVel=new Vector3();
 private lastYaw=0;
 private packet:WaterProbePacket|null=null;
 private inFlight=false;
 private waterGeneration=0;
 private lastRequest=-Infinity;
 private floatPoint:XZ|null=null;
 private floatPointResult:FloatSample|null=null;
 private epoch=-1;
 private stats={accepted:0,rejected:0,stale:0,dry:0,errors:0,maxAge:0,maxReadMs:0,latestPoints:0,holdFrames:0,contacts:0,wakeEvents:0,boardCount:0,ashoreCount:0,waterExitCount:0,deckDistanceM:0};
 private readonly scratch=new Vector3();
 private readonly qInv=new Quaternion();
 private readonly fixedContacts: RAPIER.Collider[]=[];
 private readonly contactBall=new RAPIER.Ball(.25);
 private nextWake=0;
 exitProbePending=false;
 private readonly dock: {position:Vector3;heading:number};
 private trailSample:{x:number;z:number;dx:number;dz:number;strength:number;time:number}[]=[];
 constructor(private readonly app:App,private readonly probe:IslandWaterProbe,private readonly epochNow:()=>number){
  const a=app.world.scene.authored;if(!a)throw Error('Tidewater requires the authored island');
  this.pier=a.layout.pier;
  const [x,z]=this.pier.boatCenterXZ;
  this.dock={position:new Vector3(x,0,z),heading:0};
  this.model=new BoatModel();
  this.deckBoxes=this.model.colliders;
  // Existing static Rapier contacts only. No duplicate dock or terrain.
  for(const r of app.physics.engine.bodies)if(r&&r.fixed&&r.enabled)this.fixedContacts.push(r.collider);
  this.controller=new BoatController({model:this.model,query:this.query,dock:this.dock,
   terrain:{heightAt:(x:number,z:number)=>this.bedAt(x,z)},
   colliders:{resolveCapsule:(p:Vector3,r:number,h:number)=>this.resolveBoatContact(p,r,h)}});
  app.view.scene.add(this.model.group);
  app.view.roomLighting?.configureExterior(this.model.group,app.marineLights?.spots);
  app.view.roomShadows?.mount(this.model.group,'boat09');
  const rw=app.physics.engine.world;
  this.rigid=rw.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x,0,z));
  // The exact source hull's low-poly volume is convexed only for world blocking.
  // Original source deck collision boxes give the walkable interior; hull carries
  // other objects/swimmers but is not a second solver driving the boat.
  const hull=this.model.createHullVolumeGeometry(),attr=hull.getAttribute('position');
  const points=Float32Array.from(attr.array);
  const desc=RAPIER.ColliderDesc.convexHull(points);
  if(!desc)throw Error('Cannot make Tidewater hull collider');
  rw.createCollider(desc.setCollisionGroups(GROUPS.fixed).setFriction(.6),this.rigid);
  hull.dispose();
  for(const b of this.deckBoxes)if(b.tag!=='deck'){
   rw.createCollider(RAPIER.ColliderDesc.cuboid(b.half.x,b.half.y,b.half.z).setTranslation(b.center.x,b.center.y,b.center.z).setCollisionGroups(GROUPS.fixed),this.rigid);
  }
  this.syncPose();
 }
 setFloatProbe(point: XZ|null){if(point&&(!point.every(Number.isFinite)||point.some(v=>Math.abs(v)>159)))throw Error('Float probe outside authored basin');
  if(!point||!this.floatPoint||Math.hypot(point[0]-this.floatPoint[0],point[1]-this.floatPoint[1])>.3)this.floatPointResult=null;
  this.floatPoint=point?[...point]:null;
 }
 get floatSample():FloatSample|null{
  const p=this.floatPointResult;if(!p||!this.floatPoint||p.epoch!==this.epochNow()||Math.hypot(p.x-this.floatPoint[0],p.z-this.floatPoint[1])>.35)return null;
  const age=this.app.world.time-p.tSimSec;return age<=MAX_AGE&&age>=0?{...p,ageSec:age,fresh:true}:null;
 }
 get pos():Vector3{return this.controller.position}
 get speedMps():number{return Math.hypot(this.controller.velocity.x,this.controller.velocity.z)}
 get sampleFresh():boolean{return !!this.packet&&this.packet.epoch===this.epochNow()&&this.app.world.time-this.packet.tSimSec<=MAX_AGE&&this.app.world.time>=this.packet.tSimSec}
 private bedAt(x:number,z:number):number{
  const a=this.app.world.scene.authored!;
  const h=(x:number,z:number)=>{
   const m=Math.max(Math.abs(x),Math.abs(z)),near=m<36,n=near?1024:320,span=near?72:320,stride=near?2:1,arr=near?a.origin:a.far;
   const u=clamp((x/span+.5)*n-.5,0,n-1.001),v=clamp((z/span+.5)*n-.5,0,n-1.001),i=Math.floor(u),j=Math.floor(v),du=u-i,dv=v-j;
   const k=(j*n+i)*stride;
   return MathUtils.lerp(MathUtils.lerp(arr[k],arr[k+stride],du),MathUtils.lerp(arr[k+n*stride],arr[k+(n+1)*stride],du),dv);
  };
  let correction=0,dist=2.2;
  if(this.sampleFresh)for(let i=0;i<32;i++){const p=this.packet!.points[i],d=Math.hypot(x-p.x,z-p.z);if(d<dist){dist=d;correction=p.bedY-h(p.x,p.z);}}
  return h(x,z)+correction*Math.max(0,1-dist/2.2);
 }
 /** Contact with the real fixed scene surfaces. Use Rapier's signed shape contact;
  * ignore vertical normals: terrain and hydro already handle vertical loading.
  */
 private resolveBoatContact(p:Vector3,_r:number,h:number):boolean{
  const center=new Vector3(p.x,p.y+h*.5,p.z);
  // Cheap broadphase rejects everything outside the outline ball.
  const rw=this.app.physics.engine.world;
  let dx=0,dz=0;
  rw.intersectionsWithShape(center,{x:0,y:0,z:0,w:1},this.contactBall,(c)=>{
   if(!c.parent()?.isFixed()||!this.fixedContacts.includes(c))return true;
   const ct=c.contactShape(this.contactBall,center,{x:0,y:0,z:0,w:1},.001);
   if(ct&&ct.distance<0&&Math.hypot(ct.normal1.x,ct.normal1.z)>.5){dx+=ct.normal1.x*(-ct.distance);dz+=ct.normal1.z*(-ct.distance);}
   return true;
  },undefined,GROUPS.feeler,undefined,this.rigid);
  if(Math.hypot(dx,dz)<1e-5)return false;
  p.x+=clamp(dx,-.2,.2);p.z+=clamp(dz,-.2,.2);this.stats.contacts++;return true;
 }
 request(force=false){
  const t=this.app.world.time,e=this.epochNow();
  if(e!==this.epoch){this.epoch=e;this.packet=null;this.query.cpuValid=false;this.controller.hasWater=false;this.floatPointResult=null;this.lastRequest=-Infinity;}
  if(this.inFlight||(!force&&t-this.lastRequest<(this.mode!=='shore'||this.floatPoint!==null ? .025 : .06)))return;
  // A single 32+optional float packet; avoid adding any inactive bobber work.
  this.controller.queueQueries();
  const pts=this.query.points.map(p=>[...p] as XZ);if(this.floatPoint)pts.push([...this.floatPoint]);
  this.lastRequest=t;this.inFlight=true;const generation=this.waterGeneration;
  void this.probe.sample(pts).then(raw=>{
   if(generation!==this.waterGeneration)return;
   const p=raw as WaterProbePacket;
   if(!validateSwimPacket(pts,p,this.epochNow())||(this.packet&&p.tSimSec<this.packet.tSimSec)){this.stats.rejected++;return;}
   const age=this.app.world.time-p.tSimSec;
   if(age>MAX_AGE||age<0){this.stats.stale++;return;}
   this.packet=p;this.query.accept(p);
   this.stats.accepted++;this.stats.latestPoints=p.points.length;this.stats.dry=p.points.slice(0,32).filter(v=>!v.wet).length;
   this.stats.maxAge=Math.max(age,this.stats.maxAge);this.stats.maxReadMs=Math.max(p.readbackMs,this.stats.maxReadMs);
   if(p.points.length===33&&this.floatPoint&&Math.hypot(pts[32][0]-this.floatPoint[0],pts[32][1]-this.floatPoint[1])<=.35){this.floatPointResult={...p.points[32],epoch:p.epoch,simTick:p.simTick,tSimSec:p.tSimSec,ageSec:age,readbackMs:p.readbackMs};}
  }).catch(e=>{this.stats.errors++;if(this.stats.errors===1)console.warn('[boat] water probe',e)}).finally(()=>{if(generation===this.waterGeneration)this.inFlight=false});
 }
 /** Called before the live frame. No capping simulation time to make a stale wave look current. */
 frameReady(dt:number):boolean{
  if(this.mode==='shore')return true;
  this.request(!this.sampleFresh);
  if(this.crossing)return true; // let transition timeout advance even on stale water packets
  return this.sampleFresh&&this.app.world.time-this.packet!.tSimSec+Math.min(.05,dt)<=MAX_AGE;
 }
 tick(dt:number){
  this.request();
  if(!(dt>0))return;
  if(!this.sampleFresh){this.stats.holdFrames++;return;}
  this.controller.update(dt);
  const wind=this.app.physics.engine.wind,sky=this.app.view.sky;
  const windSpeed=Math.hypot(wind.x,wind.z);
  this.model.setLighting?.({time:this.app.world.time,windDir:windSpeed?[wind.x/windSpeed,wind.z/windSpeed]:[1,0],windSpeed,sunDirection:new Vector3(...sky.key.direction),skyIlluminance:10000*Math.max(...sky.ambient.horizontal),sunIlluminance:10000*Math.max(...sky.key.illuminance),night:1-clamp((sky.sun.direction[1]+.06)/.18,0,1)});
  this.model.update(dt);
  this.syncPose();
  this.emitWake(dt);
 }
 private syncPose(){
  const c=this.controller,b=this.rigid;
  // The host Engine takes multiple fixed steps. Keep colliders at the sole
  // integrated pose; no second Rapier integration or fake forward velocity.
  b.setTranslation(c.position,true);b.setRotation(c.quaternion,true);
  b.setNextKinematicTranslation(c.position);b.setNextKinematicRotation(c.quaternion);
  this.app.physics.engine.world.propagateModifiedBodyPositionsToColliders();
 }
 private emitWake(dt:number){
  const t=this.app.world.time,c=this.controller,s=this.speedMps;
  if(t>=this.nextWake){
   this.nextWake=t+.15;
   if(s>.65&&c.wetFraction>.15){const p=c.toWorld(new Vector3(0,0,-3.95),new Vector3()),f=c.forward(new Vector3());
    const strength=clamp(s/7,.08,1);
    this.trailSample.push({x:p.x,z:p.z,dx:f.x,dz:f.z,strength,time:t});this.stats.wakeEvents++;
    if(Math.max(Math.abs(p.x),Math.abs(p.z))<32.7)this.app.world.water.addImpulse({x:p.x,z:p.z,radius:1.25,pushX:-f.x*strength*.55,pushZ:-f.z*strength*.55,radial:strength*.4,foam:strength*.5});
    // Bow shoulders and prop wash use the existing spray pool; no second sea.
    for(const side of [-1,1]){const w=c.toWorld(new Vector3(side*.7,.05,2.65),new Vector3());
      w.y=c.sampleWaterAt(w)+.08;if(w.y<-10)continue;
      this.app.view.spray.burst({kind:'splash',position:w,direction:new Vector3(side*.8,.52,-.15).applyQuaternion(c.quaternion).normalize(),radius:.18,speed:1+s*.4,spread:.4,count:Math.round(8+strength*40),size:.0035});
    }
   }
   this.trailSample=this.trailSample.filter(p=>t-p.time<7);
   this.app.view.surfaces.boatWake.update(this.pos.x,this.pos.z,t,this.trailSample);
  }
 }
 private local(p:Vector3){return p.sub(this.pos).applyQuaternion(this.qInv.copy(this.controller.quaternion).invert())}
 private world(p:Vector3){return p.clone().applyQuaternion(this.controller.quaternion).add(this.pos)}
 private dockDistance(){return Math.hypot(this.pos.x-this.dock.position.x,this.pos.z-this.dock.position.z)}
 private fromWalker(w:Walker):Vector3{return new Vector3(w.eye.x,w.eye.y-w.stance.value,w.eye.z)}
 private pierSpot(p:Vector3):Vector3{
  const d=this.pier;return new Vector3(clamp(p.x,d.headX-d.berthDeckWidthM/2+.24,d.headX+d.berthDeckWidthM/2-.24),d.deckY,clamp(p.z,d.centerZ-d.berthLengthM/2+.24,d.centerZ+d.berthLengthM/2-.24))
 }
 /** Actual six Tidewater exit points; select only the adjacent pier-facing rail,
  * the full-height solid bulwark, and an unobstructed cockpit sole landing. */
 private validDeck(x:number,z:number,y=this.model.lines.deckY,margin=WIDTH):boolean{
  const deck=this.deckBoxes.find(b=>b.tag==='deck')!;
  if(Math.abs(x-deck.center.x)>deck.half.x-margin||Math.abs(z-deck.center.z)>deck.half.z-margin)return false;
  return !this.deckBoxes.some(b=>b.solid&&b.tag!=='roof'&&b.tag!=='deck'&&b.center.y+b.half.y>=y+.03&&b.center.y-b.half.y<=y+HEAD&&Math.abs(x-b.center.x)<b.half.x+margin&&Math.abs(z-b.center.z)<b.half.z+margin);
 }
 private pierContains(p:Vector3,margin=0):boolean{
  const d=this.pier;return Math.abs(p.x-d.headX)<=d.berthDeckWidthM/2-margin&&Math.abs(p.z-d.centerZ)<=d.berthLengthM/2-margin;
 }
 private clearDeckLine(a:Vector3,b:Vector3):boolean{
  if(!this.validDeck(a.x,a.z)||!this.validDeck(b.x,b.z))return false;
  // The convex cockpit floor bounds follow from endpoint validity. Intersect
  // each *open* expanded obstacle rectangle analytically; no sample can skip a corner.
  const y=this.model.lines.deckY;
  for(const box of this.deckBoxes){
   if(!box.solid||box.tag==='roof'||box.tag==='deck'||box.center.y+box.half.y<y+.03||box.center.y-box.half.y>y+HEAD)continue;
   let lo=0,hi=1;
   for(const axis of ['x','z'] as const){const start=a[axis],delta=b[axis]-start,min=box.center[axis]-box.half[axis]-WIDTH+1e-7,max=box.center[axis]+box.half[axis]+WIDTH-1e-7;
    if(Math.abs(delta)<1e-9){if(start<=min||start>=max){lo=2;break;}}
    else {const t0=(min-start)/delta,t1=(max-start)/delta;lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));}}
   if(lo<hi&&hi>0&&lo<1)return false;
  }
  return true;
 }
 /** Explicit Q/click may walk around equipment before reaching the real rail.
  * Visibility graph corners lie strictly OUTSIDE the same original expanded
  * solid boxes. Every edge has an analytic intersection check; no special exit magic coordinate. */
 private deckPathCache?:{x:number;z:number;paths:Map<string,Vector3[]|null>};
 private deckPath(from:Vector3,to:Vector3):Vector3[]|null{
  if(!this.deckPathCache||Math.abs(this.deckPathCache.x-from.x)>1e-7||Math.abs(this.deckPathCache.z-from.z)>1e-7)this.deckPathCache={x:from.x,z:from.z,paths:new Map()};
  const key=to.x+':'+to.z,cache=this.deckPathCache.paths;if(cache.has(key))return cache.get(key)??null;
  const route=this.findDeckPath(from,to);cache.set(key,route);return route;
 }
 private findDeckPath(from:Vector3,to:Vector3):Vector3[]|null{
  if(this.clearDeckLine(from,to))return [to.clone()];
  if(!this.validDeck(from.x,from.z)||!this.validDeck(to.x,to.z))return null;
  const nodes=[from.clone(),to.clone()],y=this.model.lines.deckY;
  for(const box of this.deckBoxes){if(!box.solid||box.tag==='roof'||box.tag==='deck'||box.center.y+box.half.y<y+.03||box.center.y-box.half.y>y+HEAD)continue;
   for(const sx of [-1,1])for(const sz of [-1,1]){const x=box.center.x+sx*(box.half.x+WIDTH+.018),z=box.center.z+sz*(box.half.z+WIDTH+.018);
    if(this.validDeck(x,z)&&!nodes.some(p=>Math.hypot(p.x-x,p.z-z)<.005))nodes.push(new Vector3(x,y,z));}}
  const distance=nodes.map(()=>Infinity),prev=nodes.map(()=>-1),done=nodes.map(()=>false);distance[0]=0;
  for(let it=0;it<nodes.length;it++){let k=-1;for(let j=0;j<nodes.length;j++)if(!done[j]&&(k<0||distance[j]<distance[k]))k=j;
   if(k<0||!Number.isFinite(distance[k])||distance[k]>8)break;if(k===1){const out:Vector3[]=[];for(let i=1;i>0;i=prev[i])out.unshift(nodes[i].clone());return out;}
   done[k]=true;for(let j=1;j<nodes.length;j++)if(!done[j]){const d=distance[k]+nodes[k].distanceTo(nodes[j]);if(d<distance[j]&&d<=8&&this.clearDeckLine(nodes[k],nodes[j])){distance[j]=d;prev[j]=k;}}}
  return null;
 }
 private gangway(from:Vector3|null=null,deck=false,waterOnly=false,allowDetour=false,pierLimit=1.25):Gangway|null{
  if(this.speedMps>.85||(!waterOnly&&this.dockDistance()>3.3)||!this.sampleFresh)return null;
  let result:Gangway|null=null,best=Infinity;
  for(const e of this.model.exitPoints as Vector3[]){
   const side=Math.sign(e.x),z=e.z;
   const boxes=this.deckBoxes.filter(b=>b.tag==='bulwark'&&Math.sign(b.center.x)===side&&Math.abs(z-b.center.z)<=b.half.z+.025);
   if(!boxes.length)continue;
   const railY=Math.max(e.y,...boxes.map(b=>b.center.y+b.half.y))+.07;
   const outerX=Math.max(...boxes.map(b=>Math.abs(b.center.x)+b.half.x));
   const innerX=Math.min(...boxes.map(b=>Math.abs(b.center.x)-b.half.x));
   const rail=new Vector3(side*outerX,railY,z),outer=new Vector3(side*(outerX+WIDTH+.05),railY,z);
   const over=new Vector3(side*(innerX-WIDTH-.05),railY,z),inner=new Vector3(over.x,this.model.lines.deckY,z);
   if(!this.validDeck(inner.x,inner.z))continue;
   // Rail must actually face the pier, not the starboard shoreline over the hull.
   const rw=this.world(rail),ow=this.world(outer),pier=this.pierSpot(ow);
   if(waterOnly){
    const score=from?.distanceTo(this.world(e))??Infinity; // original explicit swimmer reach
    if(score<1.35&&score<best){best=score;result={pier:ow.clone(),inner,outer,over,rail,waterOnly:true};}continue;
   }
   const delta=pier.clone().sub(rw),out=ow.clone().sub(rw);
   if(delta.x*out.x+delta.z*out.z<=0)continue;
   const gap=Math.hypot(pier.x-ow.x,pier.z-ow.z),rise=rw.y-pier.y;
   if(gap>.95||rise>1.35||rise<-.20||Math.abs(this.world(inner).y-pier.y)>1.35)continue;
   if(Math.abs(pier.x-rw.x)>1.40||!this.pierContains(pier,.15))continue;
   let deckPath:Vector3[]|undefined;
   if(from){if(deck){if(allowDetour){const path=this.deckPath(from,inner);if(!path)continue;deckPath=path;}else if(!this.clearDeckLine(from,inner))continue;}else if(Math.hypot(from.x-pier.x,from.z-pier.z)>pierLimit)continue;}
   const walking=deckPath?.reduce((sum,p,i)=>sum+p.distanceTo(i?deckPath![i-1]:from!),0)??(from?(deck?from.distanceTo(inner):Math.hypot(from.x-pier.x,from.z-pier.z)):0);
   const score=walking+gap*.4+Math.abs(rise)*.2;
   if(score<best){best=score;result={pier,inner,outer,over,rail,deckPath};}
  }
  return result;
 }
 private shoreTarget():Vector3|null{return this.gangway(this.mode==='deck'?this.deckPos:null,this.mode==='deck',false,true)?.pier??null;}
 /** Existing capsule at the swimmer's real feet, with fixed/heavy collision groups.
  * A rescue may only separate a pre-existing overlap, never add or deepen one. */
 private rescueContacts(eye:Vector3,height:number):Map<number,number>{
  const radius=.16,h=height+.22,centre={x:eye.x,y:eye.y-height+h*.5,z:eye.z},shape=new RAPIER.Capsule(Math.max(.005,h*.5-radius),radius),q={x:0,y:0,z:0,w:1},hits=new Map<number,number>();
  this.app.physics.engine.world.intersectionsWithShape(centre,q,shape,c=>{const t=c.contactShape(shape,centre,q,.006);if(t&&t.distance<-.005)hits.set(c.handle,-t.distance);return true;},undefined,GROUPS.feeler);
  return hits;
 }
 private rescueStep(a:Vector3,h0:number,b:Vector3,h1:number):boolean{
  const n=Math.max(1,Math.ceil(a.distanceTo(b)/.025));let before=this.rescueContacts(a,h0);
  for(let i=1;i<=n;i++){const t=i/n,after=this.rescueContacts(a.clone().lerp(b,t),MathUtils.lerp(h0,h1,t));for(const [id,penetration] of after)if(penetration>(before.get(id)??0)+.0006)return false;before=after;}
  return true;
 }
 private pierWalkClear(a:Vector3,b:Vector3):boolean{
  // Verify actual authored plank and clearance through real downward rays.
  const n=Math.max(1,Math.ceil(a.distanceTo(b)/.20));
  for(let i=0;i<=n;i++){const p=a.clone().lerp(b,i/n);for(const [dx,dz] of [[0,0],[.15,0],[-.15,0],[0,.15],[0,-.15]]){
   const hit=this.app.physics.pickBody({x:p.x+dx,y:this.pier.deckY+HEAD+.26,z:p.z+dz},{x:0,y:-1,z:0},HEAD+.40);
   if(!hit||Math.abs(hit.point.y-this.pier.deckY)>.075||!this.app.physics.engine.bodies[hit.body]?.fixed)return false;
  }}return true;
 }
 private rescueCache?:{key:string;route:Gangway|null};
 private pierEndRescue(w:Walker,force=false):Gangway|null{
  const eye=new Vector3(w.eye.x,w.eye.y,w.eye.z),d=this.pier,edge=d.headX+d.berthDeckWidthM/2,z0=d.centerZ-d.berthLengthM/2,z1=d.centerZ+d.berthLengthM/2;
  if(w.mode!=='swim'||w.depth<1.12||!this.sampleFresh||this.speedMps>.85||this.dockDistance()>3.3)return null;
  // This is specifically the narrow pier-side gap, within original reach of a real exit.
  if(eye.x<edge||eye.x>edge+.72||eye.z<z0-.35||eye.z>z1+.35||eye.y+.22>d.deckY-.125)return null;
  if(!(this.model.exitPoints as Vector3[]).some(e=>{const p=this.world(e);return p.x<this.pos.x&&p.distanceTo(eye)<1.35;}))return null;
  const sign=eye.z-d.centerZ<0?-1:1,end=sign<0?z0:z1;
  if(Math.abs(eye.z-end)>1.55)return null;
  const key=[eye.x,eye.y,eye.z,this.pos.x,this.pos.y,this.pos.z,...this.controller.quaternion.toArray()].map(v=>Math.round(v*80)).join(':');
  if(!force&&this.rescueCache?.key===key)return this.rescueCache.route;
  const cache=(route:Gangway|null)=>{this.rescueCache={key,route};return route;};
  // Escape the *existing* gap overlap under the actual plank; rise only beyond its real end.
  const centre=d.headX,rest=new Vector3(centre,d.deckY,end-sign*.24),route=this.gangway(rest,false,false,false,2.8);
  if(!route||!this.pierWalkClear(rest,route.pier))return cache(null);
  const top=d.deckY+.85+.12,points:CrossPoint[]=[{point:new Vector3(centre,eye.y,eye.z),local:false,height:.7},
   {point:new Vector3(centre,eye.y,end+sign*.24),local:false,height:.7},
   {point:new Vector3(centre,top,end+sign*.24),local:false,height:.7},
   {point:new Vector3(centre,top,rest.z),local:false,height:.7},
   {point:rest.clone().add(new Vector3(0,HEAD,0)),local:false,height:HEAD},
   {point:route.pier.clone().add(new Vector3(0,HEAD,0)),local:false,height:HEAD}];
  let prev=eye,h=.7,length=0;
  for(const target of points){length+=prev.distanceTo(target.point);if(length>8||!this.rescueStep(prev,h,target.point,target.height!))return cache(null);prev=target.point;h=target.height!;}
  route.rescue=points;return cache(route);
 }
 private boardRoute(w:Walker,explicit:boolean):Gangway|null{
  if(w.mode!=='walk'&&!(explicit&&w.mode==='swim'))return null;
  const p=this.fromWalker(w),route=this.gangway(p);
  if(w.mode==='walk')return route&&this.pierContains(p,-.035)&&Math.abs(p.y-route.pier.y)<.28?route:null;
  const eye=new Vector3(w.eye.x,w.eye.y,w.eye.z);
  if(route){const rail=this.world(route.rail);
   if(Math.hypot(eye.x-rail.x,eye.z-rail.z)<1.12&&Math.abs(eye.y-rail.y)<1.95&&Math.hypot(eye.x-route.pier.x,eye.z-route.pier.z)<1.35)return route;
  }
  if(this.dockDistance()>3.3)return this.gangway(eye,false,true);
  return this.pierEndRescue(w);
 }
 private canBoard(w:Walker):boolean{return !!this.boardRoute(w,true);}
 private crossingPoint(p:CrossPoint){return p.local?this.world(p.point):p.point.clone();}
 private startCross(c:Controls,boarding:boolean,route:Gangway):boolean{
  if(this.crossing||!c.enabled||c.paused||c.state.carrying!==null||this.app.fishing?.rod.equipped)return false;
  const w=c.roomWalker,fromWater=boarding&&w.mode==='swim';
  if(route.rescue){const verified=this.pierEndRescue(w,true);if(!verified)return false;route=verified;}
  const local=(v:Vector3):CrossPoint=>({point:v.clone().add(new Vector3(0,HEAD,0)),local:true});
  const pier:CrossPoint={point:route.pier.clone().add(new Vector3(0,HEAD,0)),local:false};
  const points=boarding?(fromWater?[...(route.rescue??[]),local(route.outer),local(route.over),local(route.inner)]:[pier,local(route.outer),local(route.over),local(route.inner)]):[(route.deckPath??[route.inner]).map(local),[local(route.over),local(route.outer),pier]].flat();
  this.crossing={boarding,route,points,index:0,elapsed:0,staleSec:0,fromWater,rescueHeight:route.rescue?.length ? .7:undefined};
  c.setBoatScope(true);c.boatHelm=false;this.modeNow='deck';this.lastYaw=this.controller.getYaw();this.deckVel.set(0,0,0);w.base=HEAD;
  this.controller.driven=false;this.controller.setInput(0,0,0);return true;
 }
 private finishCross(w:Walker,c:Controls,board:boolean):void{
  const x=this.crossing!;this.crossing=null;
  if(board){this.deckPos.copy(x.route.inner);this.modeNow='deck';this.stats.boardCount++;return;}
  w.halt();this.modeNow='shore';c.setBoatScope(false);this.stats.ashoreCount++;
 }
 private abortCross(w:Walker,c:Controls):void{
  // No coordinate jump: if no real support directly beneath the visitor,
  // release at the actual XY into the ordinary water/terrain Walker.
  const x=this.crossing!,p=this.fromWalker(w),local=this.local(p.clone());this.crossing=null;
  if(Math.abs(local.y-this.model.lines.deckY)<.14&&this.validDeck(local.x,local.z)){
   this.deckPos.set(local.x,this.model.lines.deckY,local.z);this.modeNow='deck';return;
  }
  this.modeNow='shore';c.setBoatScope(false);w.halt();
  if(this.pierContains(p,.12)&&Math.abs(p.y-this.pier.deckY)<.16){w.holdDeck(w.eye,this.pier.deckY,w.stance.value,this.pos.y,{x:0,y:0,z:0});return;}
  // Release gravity/water springs at the existing eye coordinate, not a guessed landing.
  w.releaseDeck();
 }
 private moveCross(w:Walker,dt:number):boolean{
  const x=this.crossing!,c=this.app.controls!;x.elapsed+=dt;
  x.staleSec=this.sampleFresh?0:x.staleSec+dt;if(x.staleSec>.65){this.abortCross(w,c);return true;}
  const rail=this.world(x.route.rail),out=this.world(x.route.outer),dx=x.route.pier.x-out.x,dz=x.route.pier.z-out.z;
  if(x.elapsed>7||this.speedMps>1.05||(!x.route.waterOnly&&(Math.hypot(dx,dz)>1.20||Math.abs(rail.y-x.route.pier.y)>1.55))){this.abortCross(w,c);return true;}
  if(!this.sampleFresh)return true; // briefly hold current pose; bounded stale timeout above
  let budget=Math.min(dt,.075)*1.65;
  const p=new Vector3(w.eye.x,w.eye.y,w.eye.z),old=p.clone();
  while(budget>0&&x.index<x.points.length){const step=x.points[x.index],target=this.crossingPoint(step),distance=p.distanceTo(target),fraction=distance<=budget?1:budget/distance,next=p.clone().lerp(target,fraction);
   if(step.height!==undefined){const h0=x.rescueHeight??.7,h1=MathUtils.lerp(h0,step.height,fraction);
    if(!this.rescueStep(p,h0,next,h1)){this.abortCross(w,c);return true;}x.rescueHeight=h1;}
   p.copy(next);if(fraction===1){budget-=distance;x.index++;}else budget=0;
  }
  const h=x.rescueHeight??MathUtils.lerp(w.stance.value,HEAD,Math.min(1,dt*6));
  this.putEye(w,p,old.distanceTo(p)/Math.max(dt,.001),x.index===x.points.length?HEAD:h);
  if(x.index===x.points.length)this.finishCross(w,c,x.boarding);
  return true;
 }
 /** Ray-tested short left clicks only. Near shore, a real hit on the boat or
  * pier plank invokes the same continuous route as keyboard movement. */
 pointerAction(c:Controls,camera:any,x:number,y:number):string|null{
  if(this.crossing||!c.enabled||c.paused||c.state.carrying!==null||this.app.fishing?.rod.equipped)return null;
  this.pointerRay.setFromCamera(new Vector2(x,y),camera);
  const ray=this.pointerRay.ray;
  if(this.mode==='shore'){
   if(!this.boardRoute(c.roomWalker,true))return null;
   const hit=this.pointerRay.intersectObject(this.model.group,true)[0];return hit&&hit.distance<5?'KeyE':null;
  }
  if(this.mode==='helm'&&this.speedMps>.85)return null;
  const route=this.gangway(this.mode==='deck'?this.deckPos:null,this.mode==='deck',false,true);if(!route||Math.abs(ray.direction.y)<1e-5)return null;
  const distance=(this.pier.deckY-ray.origin.y)/ray.direction.y;
  return distance>0&&distance<5&&this.pierContains(ray.at(distance,new Vector3()))&&!this.pointerRay.intersectObject(this.model.group,true).some(hit=>hit.distance<distance-.03)?'KeyQ':null;
 }
 private nearHelm():boolean{return Math.hypot(this.deckPos.x-this.model.helmEye.x,this.deckPos.z-this.model.helmEye.z)<1.05}
 prompt(c:Controls|null):string{
  if(!c)return '';
  if(this.app.world.time<this.crossNoticeUntil)return tr("请向靠岸一侧移动，等待船只低速后再下船","Move toward the pier side and wait until the boat slows before disembarking.");
  if(this.crossing)return this.crossing.boarding?tr("正在跨上甲板","Stepping onto the deck"):tr("正在跨回码头","Stepping back onto the pier");
  if(this.mode==='helm')return tr("W/S 油门 A/D 转舵 | E/Q 离舵 | ","W/S Throttle A/D Steering | E/Q Leave helm | ")+(this.speedMps*1.94384).toFixed(1)+' kn';
  if(this.mode==='deck')return (this.nearHelm()?tr("E 掌舵 | ","E Take helm | "):'')+tr("WASD 甲板 | Q ","WASD Walk on deck | Q ")+(this.shoreTarget()?tr("下船 / 点码头","Disembark / Click pier"):this.dockDistance()<3.3?tr("等待低速 / 靠岸","Wait for low speed / approach pier"):tr("下水","Enter water"))+(this.dockDistance()<3.3&&this.speedMps<.85?tr(" | H 系船"," | H Moor boat"):'');
  if(this.canBoard(c.roomWalker))return tr("WASD 登船 | E / 点击船","WASD Board | E / Click boat");
  const w=c.roomWalker,d=this.pier;
  if((w.mode==='swim'||w.mode==='dive')&&this.dockDistance()<3.3&&w.eye.x>=d.headX-.5&&w.eye.x<=d.headX+d.berthDeckWidthM/2+3&&Math.abs(w.eye.z-d.centerZ)<=d.berthLengthM/2+1.25)return tr("落水后先游回码头旁的沙滩，再沿木板登船","Swim back to the beach beside the pier, then walk along the pier to board.");
  return '';
 }
 action(key:string,c:Controls):boolean{
  const w=c.roomWalker;
  if(!c.enabled||c.paused)return false;
  if(this.crossing)return ['KeyE','KeyQ','KeyH'].includes(key);
  if(this.mode==='shore'){
   if(key!=='KeyE'||c.state.carrying!==null)return false;
   const route=this.boardRoute(w,true);return !!route&&this.startCross(c,true,route);
  }
  if(key==='KeyH'){
   if(this.mode==='deck'&&this.speedMps<.85&&this.dockDistance()<3.3){this.controller.moored=true;this.controller.mooring.anchor.copy(this.dock.position);this.controller.mooring.heading=this.dock.heading;}
   return true;
  }
  if((key==='KeyE'||key==='KeyQ')&&this.mode==='helm'){
   this.modeNow='deck';c.boatHelm=false;this.controller.driven=false;this.controller.throttle=0;this.controller.steer=0;
   this.deckPos.set(0,this.model.lines.deckY,this.model.helmEye.z-.65);this.deckVel.set(0,0,0);
   return true;
  }
  if(key==='KeyE'&&this.mode==='deck'){
   if(this.nearHelm()){
    this.modeNow='helm';this.exitProbePending=false;c.boatHelm=true;this.controller.driven=true;this.controller.moored=false;
    c.setBoatFacing(this.controller.getYaw()+Math.PI,0);this.lastYaw=this.controller.getYaw();
   }return true;
  }
  if(key==='KeyQ'){
   if(this.mode==='helm')return true;
   if(this.speedMps>1.6){this.crossNoticeUntil=this.app.world.time+2.5;return true;} // never throw a player out of an accelerating boat
   const route=this.gangway(this.deckPos,true,false,true);
   if(route){
    this.controller.moored=true;this.controller.mooring.anchor.copy(this.dock.position);this.controller.mooring.heading=this.dock.heading;
    return this.startCross(c,false,route);
   }else if(this.dockDistance()<3.3){this.crossNoticeUntil=this.app.world.time+2.5;return true; // no accidental plunge from an obstructed berth
   }else{
    const side=this.deckPos.x>=0?1:-1;
    const p=this.world(new Vector3(side*2.0,0,clamp(this.deckPos.z,-3,-1.2)));
    // Exit uses a real hull-water sample, not arbitrary dry landing.
    const eta=this.controller.sampleWaterAt(p);
    if(!this.sampleFresh||eta<-10)return true;
    if(Math.max(Math.abs(p.x),Math.abs(p.z))>=31.5&&!this.app.prepareBoatSwim(p.x,p.z)){this.exitProbePending=true;return true;}
    w.place({x:p.x,y:eta+.21,z:p.z},'swim');this.stats.waterExitCount++;
   }
   this.modeNow='shore';this.exitProbePending=false;c.boatHelm=false;c.setBoatScope(false);this.app.view.post.cut();this.app.view.under.cut();return true;
  }
  return false;
 }
 /** Borrow the original Controls input/look, same Walker/eye. Deck motion is local
  * to the source model's real hull/obstacles. No competing scene/camera/controller.
  */
 move(w:Walker,dt:number,yaw:number,_pitch:number,input:MoveInput):boolean{
  if(this.crossing)return this.moveCross(w,dt);
  const c=this.app.controls;
  if(this.mode==='shore'){
   if(c&&w.mode==='walk'&&c.state.carrying===null){const route=this.boardRoute(w,false);
    if(route){const p=this.fromWalker(w),r=this.world(route.rail),vx=-Math.sin(yaw)*input.forward+Math.cos(yaw)*input.right,vz=-Math.cos(yaw)*input.forward-Math.sin(yaw)*input.right;
     const facing=(r.x-p.x)*vx+(r.z-p.z)*vz;
     if(Math.abs(p.x-route.pier.x)<.23&&Math.abs(p.z-route.pier.z)<1.25&&facing>.15&&this.startCross(c,true,route))return true;}}
   return false;
  }
  const v=this.controller,theta=v.getYaw(),dy=wrap(theta-this.lastYaw);
  if(Math.abs(dy)>1e-7)this.app.controls?.shiftBoatFacing(dy);
  this.lastYaw=theta;
  if(this.mode==='helm'){
   v.setInput(input.forward,-input.right,dt);
   this.putEye(w,this.world(this.model.helmEye),0);return true;
  }
  v.setInput(0,0,dt);
  if(Math.abs(input.forward)+Math.abs(input.right)>.1)this.exitProbePending=false;
  const relative=yaw-theta;
  const dx=(-Math.sin(relative)*input.forward+Math.cos(relative)*input.right),dz=(-Math.cos(relative)*input.forward-Math.sin(relative)*input.right);
  const speed=1.5+input.pace*.75,k=1-Math.exp(-dt*13);
  this.deckVel.x+=(dx*speed-this.deckVel.x)*k;this.deckVel.z+=(dz*speed-this.deckVel.z)*k;
  const p=this.deckPos,start=p.clone();
  const route=this.gangway(p,true);
  if(c&&route&&Math.hypot(p.x-route.inner.x,p.z-route.inner.z)<.27&&Math.sign(route.inner.x)*dx>.25&&this.startCross(c,false,route))return true;
  const valid=(x:number,z:number)=>{
   const deck=this.deckBoxes.find(b=>b.tag==='deck')!;
   if(Math.abs(x-deck.center.x)>deck.half.x-WIDTH||z<deck.center.z-deck.half.z+WIDTH||z>deck.center.z+deck.half.z-WIDTH)return false;
   for(const b of this.deckBoxes){
    if(!b.solid||b.tag==='roof'||b.tag==='deck'||b.center.y+b.half.y<p.y+.03||b.center.y-b.half.y>p.y+HEAD)continue;
    if(Math.abs(x-b.center.x)<b.half.x+WIDTH&&Math.abs(z-b.center.z)<b.half.z+WIDTH)return false;
   }
   return true
  };
  if(valid(p.x+this.deckVel.x*dt,p.z))p.x+=this.deckVel.x*dt;else this.deckVel.x=0;
  if(valid(p.x,p.z+this.deckVel.z*dt))p.z+=this.deckVel.z*dt;else this.deckVel.z=0;
  const d=Math.hypot(p.x-start.x,p.z-start.z);this.stats.deckDistanceM+=d;
  const h=w.stance.step(input.up<0?.90:w.base,7,dt);
  this.putEye(w,this.world(p.clone().add(new Vector3(0,h,0))),d/dt,h);
  return true;
 }
 private putEye(w:Walker,p:Vector3,localSpeed:number,height=HEAD){
  const old=new Vector3(w.eye.x,w.eye.y,w.eye.z);
  
  
  // Boat's rigid world motion isn't the visitor running. Keep deck speed distinct.
  const delta=p.clone().sub(old);if(delta.length()>1e-6)delta.setLength(localSpeed);
  w.holdDeck(p,p.y-height,height,this.pos.y,{x:delta.x,y:0,z:delta.z});
 }
 /** Storage is independent of transient WebGPU samples, drive keys, and visual wake. */
 worldRecord(){
  if(this.crossing)throw Error(tr("正在登离船，请完成后再存档","Please finish boarding or disembarking before saving."));
  const c=this.controller;return {id:'tidewater:1',berth:'east-pier:1',mode:this.mode,position:[...c.position.toArray()] as number[],rotation:[...c.quaternion.toArray()] as number[],
   velocity:[...c.velocity.toArray()] as number[],angular:[...c.angular.toArray()] as number[],moored:!!c.moored,anchor:[...c.mooring.anchor.toArray()] as number[],mooringHeading:Number(c.mooring.heading),
   deckPosition:this.deckPos.toArray() as number[],deckVelocity:this.deckVel.toArray() as number[],lastYaw:this.lastYaw,remainder:Number(c._acc)};
 }
 checkWorld(s:ReturnType<BoatSystem['worldRecord']>,walker:ReturnType<Walker['worldRecord']>){
  if(s.moored&&Math.hypot(s.position[0]-s.anchor[0],s.position[2]-s.anchor[2])>8)throw Error(tr("系泊船超出原码头范围","Moored boat is outside its original berth."));
  if(this.dock.position.distanceTo(new Vector3().fromArray(s.anchor))>.002||Math.abs(wrap(s.mooringHeading-this.dock.heading))>.002)throw Error(tr("未知泊位","Unknown berth."));
  if(s.mode==='shore')return;
  const p=new Vector3().fromArray(s.deckPosition),deck=this.deckBoxes.find(b=>b.tag==='deck')!;
  const valid=Math.abs(p.y-this.model.lines.deckY)<.008&&Math.abs(p.x-deck.center.x)<=deck.half.x-WIDTH+.006&&Math.abs(p.z-deck.center.z)<=deck.half.z-WIDTH+.006&&!this.deckBoxes.some(b=>b.solid&&b.tag!=='roof'&&b.tag!=='deck'&&b.center.y+b.half.y>=p.y+.03&&b.center.y-b.half.y<=p.y+HEAD&&Math.abs(p.x-b.center.x)<b.half.x+WIDTH-.006&&Math.abs(p.z-b.center.z)<b.half.z+WIDTH-.006);
  if(!valid)throw Error(tr("甲板站位被原船体挡住","Deck position is obstructed by the original hull."));
  const e=s.mode==='helm'?this.model.helmEye.clone():p.add(new Vector3(0,walker.stance[0],0));
  e.applyQuaternion(new Quaternion().fromArray(s.rotation)).add(new Vector3().fromArray(s.position));
  if(walker.mode!=='walk'||e.distanceTo(new Vector3().fromArray(walker.eye))>.09)throw Error(tr("甲板局部与实际玩家位置不符","Deck-local position does not match the player’s actual position."));
 }
 restoreWorld(s:ReturnType<BoatSystem['worldRecord']>,controls:Controls){
  const c=this.controller;this.crossing=null;this.rescueCache=undefined;this.crossNoticeUntil=-Infinity;this.modeNow=s.mode;c.position.fromArray(s.position);c.quaternion.fromArray(s.rotation);c.velocity.fromArray(s.velocity);c.angular.fromArray(s.angular);
  c.moored=s.moored;c.mooring.anchor.fromArray(s.anchor);c.mooring.heading=s.mooringHeading;
  c.driven=s.mode==='helm';c.throttleTarget=c.throttle=c.steer=c.rpm=c.thrust=c.slam=0;c._acc=s.remainder;c._age=0;c._qTime=c._qVersion=undefined;
  c.speed=c.velocity.length();c.forwardSpeed=c.velocity.dot(c.forward(new Vector3()));c.wetFraction=0;c.hasWater=false;
  for(const a of [c.waterH,c.waterV,c.waterOff,c.hEff,c.qx,c.qz,c.gx,c.gz])a.fill(0);
  this.deckPos.fromArray(s.deckPosition);this.deckVel.fromArray(s.deckVelocity);this.lastYaw=s.lastYaw;
  this.waterGeneration++;this.epoch=this.epochNow();this.inFlight=false;this.packet=null;this.floatPoint=this.floatPointResult=null;
  this.query.cpuValid=false;this.query.cpu.fill(0);this.query.resultInputs.fill(0);this.query.wet.fill(0);this.query.resultTime=0;this.lastRequest=-Infinity;
  this.trailSample.length=0;this.nextWake=this.app.world.time;this.exitProbePending=false;
  this.app.view.surfaces.boatWake.update(this.pos.x,this.pos.z,this.nextWake,[]);
  this.fixedContacts.length=0;for(const r of this.app.physics.engine.bodies)if(r&&!r.removed&&r.enabled&&r.fixed)this.fixedContacts.push(r.collider);
  this.model.setThrottle(0);this.model.setSteering(0);c.apply();this.syncPose();
  controls.setBoatScope(s.mode!=='shore');controls.boatHelm=s.mode==='helm';
 }
 /** Single awaited request, no integrator/clock, no use of pre-load packets. */
 async primeWorldWater(){
  const c=this.controller;c.queueQueries();const pts=this.query.points.map(p=>[...p] as XZ),e=this.epochNow(),generation=this.waterGeneration;
  const eye=this.app.controls?.roomWalker.eye;if(eye&&this.mode==='shore')await this.app.physics.primeWorldSwimmer(eye,this.app.world.time,e);
  const p=await this.probe.sample(pts) as WaterProbePacket;
  if(generation!==this.waterGeneration||!validateSwimPacket(pts,p,e)||e!==this.epochNow()||Math.abs(this.app.world.time-p.tSimSec)>MAX_AGE)throw Error(tr("载入后无法校验船底32点水面","Unable to validate the 32 hull water samples after loading."));
  this.packet=p;this.query.accept(p);c.readQueries();this.lastRequest=this.app.world.time;this.stats.accepted++;this.stats.latestPoints=p.points.length;
  if(!c.hasWater)throw Error(tr("船舶水动力尚未准备","Boat hydrodynamics are not ready."));
 }
 snapshot(){
  const v=this.controller;
  return {crossing:this.crossing?{boarding:this.crossing.boarding,index:this.crossing.index,elapsed:this.crossing.elapsed}:null,mode:this.mode,position:v.position.toArray(),rotation:v.quaternion.toArray(),velocity:v.velocity.toArray(),angular:v.angular.toArray(),heading:v.getYaw(),speedMps:this.speedMps,forwardSpeedMps:v.forwardSpeed,throttle:v.throttle,steering:v.steer,rpm:v.rpm,driven:v.driven,moored:v.moored,dockDistanceM:this.dockDistance(),deckPosition:this.deckPos.toArray(),helmEye:this.world(this.model.helmEye).toArray(),sourceTriangles:this.model.triangleCount,massKg:v.mass,hullPoints:32,stepHz:120,integrationSteps:v.integrationSteps??0,resetCount:v.resetCount??0,waterEpoch:this.epoch,waterTick:this.packet?.simTick??null,tSimSec:this.packet?.tSimSec??null,waterAgeSec:this.packet?this.app.world.time-this.packet.tSimSec:null,waterFresh:this.sampleFresh,waterRange:this.packet?this.packet.points.slice(0,32).map(p=>p.etaY):[],waterSources:this.packet?Array.from(new Set(this.packet.points.slice(0,32).map(p=>p.source))):[],wetFraction:v.wetFraction,floatSample:this.floatSample,...this.stats,wakeSegments:this.trailSample.length};
 }
}







