import {tr} from '../ui/locale.ts';
/** R188 stage 15 • local semantic identities and current, live component state. Rapier handles never cross sessions.
 * Absolute inputs and on-going tool transactions are deliberately not replayed. */
import type { BoatSystem } from '../marine/BoatSystem.ts';
import type { Physics } from '../physics/Physics.ts';
import type { Spawner } from '../app/spawn.ts';
import type { Controls } from '../app/controls/Controls.ts';
import { CAPACITY } from '../app/controls/Bucket.ts';
import { PAIL_MASS } from '../app/controls/pailWorld.ts';
import { TOOLS } from '../app/controls/tools.ts';
import { ensure as assert,keys,num,quat,tuple,uint,near,clipClock } from './entityFormat.ts';

export function assertEntitiesSafe(physics:Physics,controls:Controls){physics.assertWorldSafe();controls.assertWorldSafe()}
export function syncEntityLedger(controls:Controls){controls.syncWorldLedger()}
const actual=(p:Physics,sp:Spawner,c:Controls,b:BoatSystem)=>({schema:1,physics:p.worldRecord(),spawn:sp.worldRecord(),player:c.worldRecord(),boat:b.worldRecord()});
export type EntityWorldState=ReturnType<typeof actual>;
export function captureEntities(p:Physics,sp:Spawner,c:Controls,b:BoatSystem):EntityWorldState{
  assertEntitiesSafe(p,c);const s=actual(p,sp,c,b);validateEntities(s,p,sp,b);return s;
}
const bool=(v:unknown)=>typeof v==='boolean';
const modes=['walk','swim','dive','fly'];
const safePos=(p:unknown)=>tuple(p,3,-256,256);
function verifyRills(r:any){
  assert(keys(r,'time counter watched kept')&&clipClock(r.time)&&uint(r.counter)&&uint(r.watched,9)&&Array.isArray(r.kept)&&r.kept.length<=9,tr("沙沟索引","sand-channel index"));
  for(const t of r.kept){
    assert(keys(t,'nodes hx hz share seed arc ahead growing fan reach endX endZ rest cursor joined joinAt cut laid used')&&t.joined===null&&t.growing===false&&Array.isArray(t.nodes)&&t.nodes.length>=2&&t.nodes.length<=48,tr("沙沟结构","sand-channel structure"));
    assert(['hx','hz','share','seed','arc','ahead','fan','endX','endZ','rest','cut','laid','used'].every(k=>num(t[k]))&&uint(t.cursor,50)&&uint(t.reach,48)&&uint(t.joinAt,48),tr("沙沟参数","sand-channel parameters"));
    for(const n of t.nodes)assert(keys(n,'x z slope thirst cut due')&&['x','z','slope','thirst','cut','due'].every(k=>num(n[k]))&&n.due===0,tr("未结算沙沟","unsettled sand channel"));
  }
}
function verifyHands(h:any){
  assert(keys(h,'tool radii bucketAhead bucket orb')&&TOOLS.some(t=>t.id===h.tool)&&num(h.bucketAhead,.69,3.21)&&keys(h.radii,TOOLS.map(t=>t.id).join(' ')),tr("手持工具","held tools"));
  for(const t of TOOLS)assert(num(h.radii[t.id],t.min-1e-8,t.max+1e-8),tr("工具半径 ","tool radius ")+t.id);
  const b=h.bucket;
  assert(keys(b,'where water got returned poured stableBody weighed seen rills time at lip velocity accel felt swing slosh tilt fresh passing outAt immersed dripping top axis side surface level handle')&&['stowed','hand','ground'].includes(b.where),tr("桶的位置或动作","bucket location or action"));
  assert((b.where==='ground'?b.stableBody==='pail:1':b.stableBody===null)&&num(b.water,0,CAPACITY+1e-8)&&['got','returned','poured','seen','weighed','time','outAt','dripping'].every(k=>num(b[k],0,1e10)),tr("桶的水账与引用","bucket water ledger and reference"));
  assert(b.where!=='stowed'||b.water<1e-8,tr("未取出的桶不能含水","a stowed bucket cannot contain water"));
  assert(b.where!=='hand'||h.tool==='bucket',tr("手中的桶与所选工具不符","held bucket does not match selected tool"));
  assert(Math.abs(b.water+b.returned+b.poured-b.got)<2e-6*(1+b.got),tr("桶的水量不守恒","bucket water is not conserved"));
  assert(['fresh','passing','immersed'].every(k=>bool(b[k]))&&['at','top','velocity','accel','felt','lip','surface','axis','side'].every(k=>tuple(b[k],3,-1000,1000))&&tuple(b.swing,4)&&tuple(b.slosh,4)&&num(b.level,-1,1)&&num(b.tilt,-.001,3.2)&&num(b.handle,-3.2,3.2),tr("桶的姿态","bucket pose"));
  for(const v of [b.axis,b.side,b.surface])assert(Math.abs(Math.hypot(...v)-1)<.015,tr("桶的方向无效","invalid bucket orientation"));
  verifyRills(b.rills);
  const o=h.orb;assert(keys(o,'wanted got flooded ahead seen time')&&['wanted','got','flooded','seen','time'].every(k=>num(o[k],0,1e10))&&num(o.ahead,.1,30)&&o.flooded<=o.got+1e-5*(o.got+1),tr("水球的水账","water-orb ledger"));
}
function verifyPlayer(pl:any){
  assert(keys(pl,'view walker steps hands'),tr("玩家结构","player structure"));
  const v=pl.view,w=pl.walker,f=pl.steps;
  assert(keys(v,'position yaw pitch fov mode stance')&&safePos(v.position)&&num(v.yaw,-Math.PI-1e-5,Math.PI+1e-5)&&num(v.pitch,-Math.PI/2-.001,Math.PI/2+.001)&&num(v.fov,5,165)&&modes.includes(v.mode)&&num(v.stance,.249,1.701),tr("玩家视野","player view"));
  assert(keys(w,'eye velocity mode stance base standing headroom vertical bump movement support onStone depth level heading airborne landing lowered sinking give drag mean lift flow slope bed rim'),tr("行走物理字段","walker physics fields"));
  assert(safePos(w.eye)&&Math.max(Math.abs(w.eye[0]),Math.abs(w.eye[2]))<=159&&num(w.eye[1],-100,66)&&v.position.every((n:number,i:number)=>near(n,w.eye[i]))&&w.mode===v.mode&&near(w.base,v.stance),tr("玩家视野和物理位置不一致或超出已建海岛","player view and physical location differ or exceed the island bounds"));
  assert(tuple(w.velocity,3,-60,60)&&tuple(w.stance,2,-64,64)&&num(w.stance[0],.16,2.01)&&tuple(w.vertical,2,-160,160)&&tuple(w.bump,2,-128,128)&&Array.isArray(w.movement)&&w.movement.length===3&&w.movement.every((a:any)=>tuple(a,2,-500,500)),tr("玩家动态状态","player dynamics"));
  assert((near(w.standing,1.56)||near(w.standing,1.7))&&(near(w.headroom,.12)||near(w.headroom,.22))&&num(w.base,.249,w.standing+.001)&&['onStone','airborne','landing','lowered','sinking'].every(k=>bool(w[k])),tr("玩家站姿","player stance"));
  assert(['support','level','bed','rim'].every(k=>num(w[k],-130,130))&&num(w.depth,0,180)&&['give','drag','mean','lift'].every(k=>num(w[k],-.001,180))&&tuple(w.heading,2,-1.01,1.01)&&tuple(w.flow,2,-100,100)&&tuple(w.slope,2,-2000,2000),tr("玩家地形/水状态","player terrain/water state"));
  assert(keys(f,'phase next gait amount walked still facing turned yaw follow stroke left right sway')&&['phase','gait','amount','walked','still','facing','turned','yaw','follow','stroke'].every(k=>num(f[k]))&&[1,-1].includes(f.next)&&tuple(f.left,3,-1001,1001)&&tuple(f.right,3,-1001,1001)&&tuple(f.sway,3,-1,1),tr("脚步状态","footstep state"));
  verifyHands(pl.hands);
}
export function validateEntities(raw:unknown,physics:Physics,spawner:Spawner,boat:BoatSystem):asserts raw is EntityWorldState{
  assert(keys(raw,'schema physics spawn player boat')&&raw.schema===1,tr("不支持的实体存档格式","unsupported entity save format"));
  const {physics:p,spawn:s,player:pl,boat:b}=raw;
  verifyPlayer(pl);
  assert(keys(b,'id berth mode position rotation velocity angular moored anchor mooringHeading deckPosition deckVelocity lastYaw remainder')&&b.id==='tidewater:1'&&b.berth==='east-pier:1'&&['shore','deck','helm'].includes(b.mode),tr("船或泊位不存在","boat or berth does not exist"));
  assert(safePos(b.position)&&Math.max(Math.abs(b.position[0]),Math.abs(b.position[2]))<=159&&num(b.position[1],-15,15)&&quat(b.rotation)&&tuple(b.velocity,3,-85,85)&&tuple(b.angular,3,-45,45)&&bool(b.moored)&&safePos(b.anchor)&&num(b.mooringHeading,-Math.PI,Math.PI)&&tuple(b.deckPosition,3,-10,10)&&tuple(b.deckVelocity,3,-12,12)&&num(b.lastYaw,-Math.PI-.001,Math.PI+.001)&&num(b.remainder,-1e-9,1/120+.00001)&&!(b.mode==='helm'&&b.moored),tr("船的动力/甲板状态","boat dynamics/deck state"));
  boat.checkWorld(b as EntityWorldState['boat'],pl.walker);
  assert(keys(s,'serial list')&&uint(s.serial)&&Array.isArray(s.list)&&s.list.length<=100,tr("生成石头列表","spawned-rock list"));
  const recipes=new Map<string,{kind:string;scale:number;mass:number}>();let prev=-1;
  for(const r of s.list){
    assert(keys(r,'n kind asset')&&uint(r.n)&&r.n>prev&&r.n<s.serial&&typeof r.kind==='string'&&typeof r.asset==='string',tr("石头生成顺序","rock spawn order"));
    const d=spawner.worldRecipe(r.kind);assert(d&&d.asset===r.asset,tr("扫描石头资源不匹配","scanned-rock asset mismatch"));prev=r.n;recipes.set('spawn:'+r.n,{...d,kind:'rock'});
  }
  assert(keys(p,'clock bodies ballOrder sand')&&Array.isArray(p.bodies)&&p.bodies.length<=2048&&Array.isArray(p.ballOrder)&&p.ballOrder.length<=8,tr("刚体索引","rigid-body index"));
  const clock=p.clock;assert(keys(clock,'time spare frame serial')&&clipClock(clock.time)&&num(clock.spare,0,1/120+.00001)&&num(clock.frame,0,1)&&uint(clock.serial),tr("物理时钟","physics clock"));
  assert(keys(p.sand,'seed flightSeed formed placed lastPlacement')&&num(p.sand.seed,0,1)&&num(p.sand.flightSeed,0,1)&&uint(p.sand.formed)&&uint(p.sand.placed,p.sand.formed),tr("沙粒索引","sand-grain index"));
  const dep=p.sand.lastPlacement;
  if(dep===null)assert(p.sand.placed===0,tr("沙球入账记录缺失","missing sand-ball ledger entry"));else assert(p.sand.placed>0&&keys(dep,'id x z bottom radius volume mass packing moisture')&&typeof dep.id==='string'&&/^sand:[1-9][0-9]*$/.test(dep.id)&&uint(Number(dep.id.slice(5)),p.sand.formed)&&['x','z','bottom'].every(k=>num(dep[k],-128,128))&&num(dep.radius,.001,1)&&num(dep.volume,1e-10,4.2)&&num(dep.packing,0,1)&&num(dep.moisture,0,1)&&num(dep.mass,0,10000)&&near(dep.mass,1700*dep.volume),tr("沙球堆积收据","sand-ball deposit receipt"));
  const ids=new Set<string>(),balls=new Set<string>(p.ballOrder);
  assert(balls.size===p.ballOrder.length&&p.ballOrder.every((i:unknown)=>typeof i==='string'&&/^beachball:[0-7]$/.test(i)),tr("沙滩球槽位冲突","beach-ball slot conflict"));
  const base=new Map(physics.worldLayout().map(a=>[a.id,a]));const bucket=pl.hands.bucket;
  const wanted=new Set([...base.keys(),...recipes.keys(),...balls,...(bucket.where==='ground'?['pail:1']:[])]);
  assert(wanted.size===p.bodies.length,tr("缺失或多余的实体","missing or extra entities"));
  for(const x of p.bodies){
    assert(keys(x,'id kind fixed enabled asleep scale mass p q previousP previousQ v w rapierV rapierW home settled unsettled calm airborne thrown damp drenched dry soaked owed submerged wetness cut dipped sounded')&&typeof x.id==='string'&&wanted.has(x.id)&&!ids.has(x.id),tr("缺失、重复或未知实体","missing, duplicate or unknown entity"));
    ids.add(x.id);
    assert(['fixed','enabled','asleep','settled'].every(k=>bool(x[k]))&&num(x.mass,1e-9,1e9)&&num(x.scale,1e-9,1e6)&&safePos(x.p)&&safePos(x.previousP)&&quat(x.q)&&quat(x.previousQ)&&tuple(x.home,7,-256,256)&&quat(x.home.slice(3)),tr("刚体位置/质量","rigid-body position/mass"));
    for(const k of ['v','w','rapierV','rapierW'])assert(tuple(x[k],3,-2500,2500),tr("刚体速度 ","rigid-body velocity ")+x.id);
    assert(['unsettled','calm','airborne','damp','drenched','dry','soaked','owed','submerged','wetness'].every(k=>num(x[k],0,1e9))&&num(x.thrown,-.02,.51)&&tuple(x.cut,4,-2000,2000)&&tuple(x.dipped,4,-2000,2000)&&tuple(x.sounded,4,-1000,1e10),tr("材质/运动状态 ","material/motion state ")+x.id);
    const d=base.get(x.id),r=recipes.get(x.id);
    if(d){
      assert(x.kind===d.kind&&near(x.scale,d.scale)&&near(x.mass,d.mass)&&(d.loosens||x.fixed===d.initiallyFixed),tr("原始实体配方 ","original entity recipe ")+x.id);
      if(x.fixed)assert(x.p.every((n:number,i:number)=>near(n,d.p[i],.001))&&Math.abs(Math.abs(x.q.reduce((a:number,n:number,i:number)=>a+n*d.q[i],0))-1)<.001,tr("固定实体被移动","fixed entity was moved"));
    }else if(r){assert(x.enabled&&!x.fixed&&x.kind===r.kind&&near(x.scale,r.scale)&&near(x.mass,r.mass),tr("生成实体配方","spawned entity recipe"))}
    else if(balls.has(x.id)){assert(!x.fixed&&x.kind==='ball'&&near(x.mass,.13)&&near(x.scale,1),tr("沙滩球配方","beach-ball recipe"))}
    else{assert(x.id==='pail:1'&&x.enabled&&!x.fixed&&x.kind==='pail'&&near(x.scale,1)&&near(bucket.weighed,x.mass)&&Math.abs(x.mass-(PAIL_MASS+1000*bucket.water))<=.021+.011*x.mass,tr("实物桶与水账不一致","physical bucket and water ledger mismatch"))}
    if(x.asleep)assert(!x.fixed&&Math.hypot(...x.v,...x.w)<.001,tr("静止物体速度不为零","resting object has non-zero velocity"));
  }
}
export function restoreEntities(s:EntityWorldState,p:Physics,sp:Spawner,c:Controls,b:BoatSystem){
  validateEntities(s,p,sp,b);assertEntitiesSafe(p,c);
  // Unexpired driver keys, previous probe packets and hidden renderer instances do not span timelines.
  p.probes.invalidateWorld();sp.restoreWorld(s.spawn);p.restoreWorld(s.physics);b.restoreWorld(s.boat,c);
  c.restoreWorld(s.player,p.worldPail,p.worldBalls);
}
export async function primeEntityGround(physics:Physics,c:Controls,b:BoatSystem){
  const w=c.roomWalker;
  await physics.primeWorldGround(w.eye);await b.primeWorldWater();
  const onBoat=b.mode!=='shore',sw=w.swimStatus(),mid=w.mode==='dive'||w.mode==='fly';
  const sample=physics.sample(w.eye.x,w.eye.z),bottom=sw.bodyBottomY;
  if(!onBoat){
    assert(Number.isFinite(sample.sand)&&sample.waterAvailable!==false,tr("当前玩家海水/床面数据未就绪","current player water/bed data not ready"));
    if(w.mode!=='fly')assert(w.eye.y>sample.sand+.04,tr("玩家在真实恢复地表以下","player is below the restored terrain"));
    if(w.mode==='walk'&&!w.airborne&&!mid){
      const hard=physics.worldSupport(w.eye.x,w.support,w.eye.z),height=Number.isFinite(hard)?Math.max(sample.sand,hard):sample.sand;
      // Sole has a finite footprint and the real stairs are stepped, not a zero-area ray.
      assert(Math.abs(w.support-height)<=.36,tr("玩家脚下没有已存档支点","player has no saved support beneath the feet"));
    }
  }
  physics.engine.visitor.restoreWorldCapsule({x:w.eye.x,y:bottom,z:w.eye.z},.16,Math.max(.62,sw.bodyTopY-bottom),onBoat);
  c.refreshWorldPose();
}
