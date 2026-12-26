import {tr} from '../ui/locale.ts';
/**
 * The visitor as an upright capsule. Slides along rocks, steps onto low ones,
 * kicks light things aside, shoves a bucket along with the foot, and leans against heavy ones with limited force.
 * Sand is not part of this: the controls follow the ground with sample().
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import { GRAVITY, type Vec3 } from '../app/contracts.ts';
import type { Rigid } from './Rigid.ts';
import { GROUPS } from './groups.ts';
import { clamp } from './math.ts';

type Rapier = typeof RAPIER;

const STEP = 0.38;
const SKIN = 0.015;
/** Steepest ground a foot stands on, as the vertical part of its normal (52 degrees). */
const WALKABLE = Math.cos((52 * Math.PI) / 180);
/** Strength of a person leaning against a boulder, N. */
const PUSH = 650;
/**
 * A foot that meets a bucket shoves it along, a little faster than the step so that it gets out of the way,
 * at most at FOOT_SPEED m/s, FOOT_HEIGHT m above its bottom and with at most FOOT_FORCE times its weight: so
 * it slides over the sand, and tips over only where it sticks.
 */
const FOOT_SPEED = 1.3;
const FOOT_HEIGHT = 0.04;
const FOOT_FORCE = 1.6;
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const UP = { x: 0, y: 1, z: 0 };
/** Distances beyond the face of a rock where a foot may find a hold, metres. */
const FOOTHOLDS = [0.06, 0.12, 0.2];
const DOWN = { x: 0, y: -1, z: 0 };

export class Visitor {
  private readonly controller: RAPIER.KinematicCharacterController;
  private feeler: RAPIER.Collider;
  private readonly body: RAPIER.RigidBody;
  private shell: RAPIER.Collider;
  private radius = 0.25;
  private skin=SKIN;
  private defaultNudge:number;
  private height = 1.7;
  private readonly at: Vec3 = { x: 0, y: -50, z: 0 };
  private readonly next: Vec3 = { x: 0, y: -50, z: 0 };
  /** Frames since the visitor moved last; the capsule leaves the world when nobody uses it. */
  private idle = 1000;
  private readonly hit: RAPIER.CharacterCollision;
  private readonly probe: RAPIER.Ray;
  /** True when the last move ended on top of a rock. */
  onRock = false;

  private readonly R: Rapier;
  private readonly world: RAPIER.World;
  private readonly owner: (c: RAPIER.Collider) => Rigid | undefined;

  constructor(R: Rapier, world: RAPIER.World, owner: (c: RAPIER.Collider) => Rigid | undefined) {
    this.R = R;
    this.world = world;
    this.owner = owner;
    this.controller = world.createCharacterController(SKIN);
    this.defaultNudge=this.controller.normalNudgeFactor();
    // Rapier steps up only from ground it knows itself, and the sand is not part of its world:
    // climb() does the stepping instead.
    this.controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.controller.disableSnapToGround();
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.feeler = this.makeFeeler();
    this.shell = this.makeShell();
    this.hit = new R.CharacterCollision();
    this.probe = new R.Ray({ x: 0, y: 0, z: 0 }, DOWN);
  }

  private half(): number { return Math.max(0.02, this.height / 2 - this.radius); }
  private makeFeeler(): RAPIER.Collider {
    return this.world.createCollider(this.R.ColliderDesc.capsule(this.half(), this.radius).setSensor(true).setCollisionGroups(GROUPS.none).setTranslation(0, -60, 0));
  }
  private makeShell(): RAPIER.Collider {
    return this.world.createCollider(this.R.ColliderDesc.capsule(this.half(), this.radius).setCollisionGroups(GROUPS.visitor).setFriction(0.3).setRestitution(0.1).setDensity(0), this.body);
  }

  /** Change only a collision *numerical gap*, never the physical capsule dimensions. */
  setNumericalPrecision(on:boolean):void {
    const skin=on?.00025:SKIN;if(skin===this.skin)return;
    this.skin=skin;this.controller.setOffset(skin);
    this.controller.setNormalNudgeFactor(on?Math.min(.00015,this.defaultNudge):this.defaultNudge);
  }
  collisionPrecision(){return {physicalRadiusM:this.radius,numericalOffsetM:this.skin,normalNudge:this.controller.normalNudgeFactor()}}
  /** `from` is the point between the feet. Returns the displacement that is free. */
  move(from: Vec3, d: Vec3, radius: number, height: number, dt: number, approvedRise = 0, levelRoom = false, aquatic = false): Vec3 {
    // The bottom stays at the feet whatever the height; a head that bobs by a centimetre is not
    // worth a new capsule every frame.
    const tall = Math.max(height, 2 * radius + 0.05);
    if (Math.abs(radius - this.radius) > 1e-4 || Math.abs(tall - this.height) > 0.02) {
      this.radius = radius;
      this.height = tall;
      this.world.removeCollider(this.feeler, false);
      this.world.removeCollider(this.shell, false);
      this.feeler = this.makeFeeler();
      this.shell = this.makeShell();
    }
    const centre = { x: from.x, y: from.y + this.height / 2, z: from.z };
    const out = { x: 0, y: 0, z: 0 };
    // A stone may have rolled into the visitor since the last move: back off first.
    const free = this.escape(centre);
    if(levelRoom)free.y=Math.min(free.y,.002); // tiny penetration recovery, never an assisted furniture step
    centre.x += free.x; centre.y += free.y; centre.z += free.z;
    const shape = this.feeler.shape;
    // Up, along, down: one combined move would let the downward wish of following the sand
    // press the rounded bottom against every edge and stall there.
    let y = 0;
    const lift = levelRoom ? 0 : Math.max(d.y, approvedRise);
    if (lift > 0) {
      // For approved steps the initial side contact may be separating in the upward direction. Rapier still blocks genuine overhead collisions.
      const roof = this.world.castShape(centre, IDENTITY, UP, shape, 0, lift, approvedRise <= 0, undefined, GROUPS.feeler);
      y = roof ? Math.max(0, roof.time_of_impact - this.skin) : lift;
    }
    const at = { x: centre.x, y: centre.y + y, z: centre.z };
    this.feeler.setTranslation(at);
    this.controller.computeColliderMovement(this.feeler, { x: d.x, y: 0, z: d.z }, undefined, GROUPS.feeler);
    this.controller.computedMovement(out);
    this.lean(d, dt);
    this.nudge(at, out, dt);
    if(levelRoom||aquatic){
      // Source R188 is a level-floor room. The rounded bottom of a capsule
      // can turn a furniture edge into an upward KCC slope; validate any
      // horizontal proposal at the *unchanged* feet elevation with actual
      // Rapier capsule shape casts instead of accepting that vertical rise.
      // Swimming/diving permits explicit vertical movement through the same Rapier up/down casts,
      // but horizontal motion must not silently auto-step up a rock or a pier.
      this.levelSlide(at,d,out);
    }else{
      this.stretch(at,d,out);
      if(d.y<.05)this.climb(at,d,out);
    }
    y += out.y;
    this.onRock = false;
    const fall = y - d.y;
    if (fall > 0) {
      const foot = { x: at.x + out.x, y: at.y + out.y, z: at.z + out.z };
      const floor = this.world.castShape(foot, IDENTITY, DOWN, shape, 0, fall + this.skin, true, undefined, GROUPS.feeler);
      if (floor && floor.time_of_impact - this.skin < fall) {
        y -= Math.max(0, floor.time_of_impact - this.skin);
        this.onRock = true;
      } else y = d.y;
    }
    out.x += free.x; out.y = y + free.y; out.z += free.z;
    const jump = Math.hypot(from.x - this.next.x, from.z - this.next.z) > 0.5 || this.idle > 20;
    if (jump) this.place(centre.x, centre.y, centre.z);
    this.next.x = from.x + out.x; this.next.y = from.y + out.y + this.height / 2; this.next.z = from.z + out.z;
    this.idle = 0;
    return out;
  }

  /** The real same-height capsule may translate and horizontally slide against
   * a cupboard, bed, chair or drawer; it cannot turn the front/rounded contact
   * into a slope to climb. Never ignore a fixed collider to reach past it.
   */
  private levelSlide(at:Vec3,wish:Vec3,out:Vec3):void{
    let dx=wish.x,dz=wish.z;
    const p={x:at.x,y:at.y,z:at.z},shape=this.feeler.shape;
    for(let i=0;i<3;i++){
      const len=Math.hypot(dx,dz);if(len<1e-7)break;
      const dir={x:dx/len,y:0,z:dz/len};
      // A tangent cast can hit the already supporting triangulated floor at
      // a microscopic TOI (real CPU evidence y-normal .9998, witness exactly
      // at floorY). Only that actual below-foot upward contact is filtered
      // in this horizontal query. All higher furniture/walls still block,
      // and the independent downward floor cast still sees the slab.
      const tangents=new Set<number>();
      let hit=this.world.castShape(p,IDENTITY,dir,shape,0,len+this.skin,false,undefined,GROUPS.feeler);
      for(let k=0;hit&&k<4;k++){
        if(hit.normal1.y<.96||hit.witness1.y>p.y-this.height/2+.003)break;
        tangents.add(hit.collider.handle);
        hit=this.world.castShape(p,IDENTITY,dir,shape,0,len+this.skin,false,undefined,GROUPS.feeler,undefined,undefined,c=>!tangents.has(c.handle));
      }
      if(!hit){p.x+=dx;p.z+=dz;break}
      const go=Math.max(0,Math.min(len,hit.time_of_impact-this.skin));
      p.x+=dir.x*go;p.z+=dir.z*go;
      const rest=len-go;if(rest<1e-7)break;
      const nx=hit.normal1.x,nz=hit.normal1.z,h=Math.hypot(nx,nz);
      if(h<1e-6)break;
      const ux=nx/h,uz=nz/h,against=dir.x*ux+dir.z*uz;
      if(against>=-1e-7)break;
      dx=(dir.x-ux*against)*rest;dz=(dir.z-uz*against)*rest;
    }
    out.x=p.x-at.x;out.z=p.z-at.z;out.y=0;
  }

  private place(x: number, y: number, z: number): void {
    this.at.x = x; this.at.y = y; this.at.z = z;
    this.body.setTranslation(this.at, true);
  }

  /** Pushes heavy loose stones that stand in the way. */
  private lean(d: Vec3, dt: number): void {
    const walk = Math.hypot(d.x, d.z);
    if (walk < 1e-5 || dt <= 0) return;
    const speed = walk / dt;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const c = this.controller.computedCollision(i, this.hit);
      const b = c?.collider ? this.owner(c.collider) : undefined;
      if (!c || !b || b.fixed) continue;
      // Standing on a stone does not push it.
      if (Math.abs(c.normal1.y) > 0.75) continue;
      const s = b.shove;
      s.x = d.x / walk; s.z = d.z / walk;
      const fastest = clamp(62 / b.mass, 0.35, 1.6);
      const v = Math.min(speed, fastest);
      s.x *= v; s.z *= v;
      s.force = PUSH;
      // Hands reach above the middle, which makes boulders roll rather than slide.
      s.px = c.witness1.x; s.pz = c.witness1.z;
      s.py = Math.max(c.witness1.y, b.p[1] + 0.55 * b.shape.meanRadius);
      s.time = 0.06;
    }
  }

  /**
   * A bucket at the visitor's feet (GROUPS.pail: the capsule passes it) is pushed by the foot: away from the
   * visitor as far as the step goes that way, low and with limited force.
   */
  private nudge(at: Vec3, out: Vec3, dt: number): void {
    const walk = Math.hypot(out.x, out.z);
    if (walk < 1e-5 || dt <= 0) return;
    const dx = out.x / walk, dz = out.z / walk;
    const centre = { x: at.x + out.x, y: at.y, z: at.z + out.z };
    const b = this.pailAt(centre);
    if (!b) return;
    let ax = b.p[0] - centre.x, az = b.p[2] - centre.z;
    const l = Math.hypot(ax, az);
    if (l > 1e-4) { ax /= l; az /= l; } else { ax = dx; az = dz; }
    const along = ax * dx + az * dz;
    // Behind the foot, or passed by at the side: the step leaves it where it is.
    if (along < 0.1) return;
    const v = Math.min(FOOT_SPEED, 1.15 * along * (walk / dt));
    const s = b.shove;
    s.x = ax * v; s.z = az * v;
    s.force = FOOT_FORCE * b.mass * GRAVITY;
    s.px = b.p[0]; s.pz = b.p[2];
    s.py = b.p[1] + b.lowest() + FOOT_HEIGHT;
    s.time = 0.06;
    // The capsule does not touch it, so nothing else would wake it if it sleeps (Engine.step).
    b.body.wakeUp();
  }

  /**
   * The bucket set down where the capsule would stand at `centre`. Only found here: Rapier does not let a body
   * be changed from within a query (a wakeUp there is lost), so the caller acts on it afterwards.
   */
  private pailAt(centre: Vec3): Rigid | undefined {
    let found: Rigid | undefined;
    this.world.intersectionsWithShape(centre, IDENTITY, this.feeler.shape, (c) => {
      const o = this.owner(c);
      if (o && o.kind === 'pail' && o.enabled) found = o;
      return found === undefined;
    }, undefined, GROUPS.feet);
    return found;
  }

  /**
   * On walkable rock the controller turns a level wish into a climb along the slope and keeps
   * only the part of the way that lies in it, so every slope, and every edge the rounded bottom
   * rides over, would leave the walk short. The controls take a short walk for an obstacle and
   * stop; the missing part is added along the slope where it is free.
   */
  private stretch(at: Vec3, d: Vec3, out: Vec3): void {
    const walk = Math.hypot(d.x, d.z), got = Math.hypot(out.x, out.z);
    if (out.y <= 1e-6 || walk < 1e-5 || got >= walk || got < 0.5 * walk) return;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const c = this.controller.computedCollision(i, this.hit);
      if (c && c.normal1.y < WALKABLE) return;
    }
    const k = walk / got - 1;
    const len = Math.hypot(out.x, out.y, out.z) * k;
    const dir = { x: (out.x * k) / len, y: (out.y * k) / len, z: (out.z * k) / len };
    const end = { x: at.x + out.x, y: at.y + out.y, z: at.z + out.z };
    const hit = this.world.castShape(end, IDENTITY, dir, this.feeler.shape, 0, len + this.skin, true, undefined, GROUPS.feeler);
    const s = hit ? Math.max(0, hit.time_of_impact - this.skin) : len;
    out.x += dir.x * s; out.y += dir.y * s; out.z += dir.z * s;
  }

  /**
   * Steps onto a rock that stopped the capsule: a walkable top no higher than a step just beyond
   * the face, room to rise, and room to go on up there. Steep faces are not stairs, so nobody
   * walks up a boulder in small steps. The obstacle is looked for with a cast of its own: once
   * the controls have taken the speed out of a blocked direction, the wish is too short to touch.
   */
  private climb(at: Vec3, d: Vec3, out: Vec3): void {
    const walk = Math.hypot(d.x, d.z);
    if (walk < 1e-5 || out.x * d.x + out.z * d.z > 0.99 * walk * walk) return;
    const dx = d.x / walk, dz = d.z / walk;
    const shape = this.feeler.shape;
    const face = this.world.castShape(at, IDENTITY, { x: dx, y: 0, z: dz }, shape, 0, walk + this.skin + 0.005, true, undefined, GROUPS.feeler);
    if (!face || face.normal1.x * dx + face.normal1.z * dz > -0.2) return;
    const feet = at.y - this.height / 2;
    const start = STEP + 0.03;
    // A foot needs a hold somewhere within its length beyond the face; rock higher than a
    // step anywhere on the way means there is no step.
    let rise = -1;
    for (const beyond of FOOTHOLDS) {
      this.probe.origin = { x: face.witness1.x + dx * beyond, y: feet + start, z: face.witness1.z + dz * beyond };
      const top = this.world.castRayAndGetNormal(this.probe, start + 0.02, true, undefined, GROUPS.feeler);
      if (!top) continue;
      if (top.timeOfImpact < 1e-3) return;
      if (top.normal.y < WALKABLE) continue;
      rise = start - top.timeOfImpact + this.skin;
      break;
    }
    if (rise <= 0 || rise > STEP + this.skin) return;
    if (this.world.castShape(at, IDENTITY, UP, shape, 0, rise, true, undefined, GROUPS.feeler)) return;
    const raised = { x: at.x, y: at.y + rise, z: at.z };
    // A step is taken in one go: at least far enough to stand on the edge.
    const reach = Math.max(walk, face.time_of_impact + 0.005);
    this.feeler.setTranslation(raised);
    this.controller.computeColliderMovement(this.feeler, { x: dx * reach, y: 0, z: dz * reach }, undefined, GROUPS.feeler);
    const ahead = this.controller.computedMovement();
    this.feeler.setTranslation(at);
    if (ahead.x * dx + ahead.z * dz <= out.x * dx + out.z * dz + 1e-4) return;
    const foot = { x: raised.x + ahead.x, y: raised.y, z: raised.z + ahead.z };
    const below = this.world.castShape(foot, IDENTITY, DOWN, shape, 0, rise + 0.02, true, undefined, GROUPS.feeler);
    if (!below) return;
    out.x = ahead.x; out.y = rise - Math.max(0, below.time_of_impact - this.skin); out.z = ahead.z;
  }

  /** Shortest way out of everything that overlaps the capsule, at most a few centimetres per call. */
  private escape(centre: Vec3): Vec3 {
    const out = { x: 0, y: 0, z: 0 };
    const shape = this.feeler.shape;
    this.world.intersectionsWithShape(centre, IDENTITY, shape, (c) => {
      const k = c.contactShape(shape, centre, IDENTITY, 0);
      if (k && k.distance < -0.001) {
        const s = Math.min(-k.distance, 0.04);
        out.x += k.normal1.x * s; out.z += k.normal1.z * s;
        if (k.normal1.y > 0.5) out.y += k.normal1.y * s;
      }
      return true;
    }, undefined, GROUPS.feeler);
    return out;
  }

  /** Place the existing kinematic visitor directly; never step/nudge the world during restoration. */
  restoreWorldCapsule(feet:Vec3,radius:number,tall:number,boat:boolean){
    this.idle=0;this.onRock=false;
    if(boat){this.idle=1000;this.place(0,-50,0);Object.assign(this.next,this.at);this.body.setNextKinematicTranslation(this.at);return}
    if(Math.abs(radius-this.radius)>1e-5||Math.abs(tall-this.height)>.0001){
      this.radius=radius;this.height=Math.max(tall,2*radius+.05);
      this.world.removeCollider(this.feeler,false);this.world.removeCollider(this.shell,false);this.feeler=this.makeFeeler();this.shell=this.makeShell();
    }
    this.place(feet.x,feet.y+this.height*.5,feet.z);Object.assign(this.next,this.at);this.body.setNextKinematicTranslation(this.at);
    this.world.propagateModifiedBodyPositionsToColliders();
    const centre=this.at,shape=this.feeler.shape;let overlap=0;
    // Query individual current shapes. A restored shape can be absent from the broadphase until its first physics step.
    this.world.forEachCollider(c=>{const g=c.collisionGroups();
      if(!c.isEnabled()||!c.parent()?.isEnabled()||c.isSensor()||!((g>>>16)&3)||!(g&32))return;
      const k=c.contactShape(shape,centre,IDENTITY,0);if(k)overlap=Math.max(overlap,-k.distance);
    });
    if(overlap>.026)throw Error(tr("玩家胶囊在真实碰撞体内部：","Player capsule intersects a physical collider:")+overlap.toFixed(3)+' m');
  }
  /** Moves the capsule that light things bounce off; `share` of the way is done after this sub-step. */
  advance(share: number): void {
    if (this.idle > 20) return;
    const { at, next } = this;
    this.body.setNextKinematicTranslation({ x: at.x + (next.x - at.x) * share, y: at.y + (next.y - at.y) * share, z: at.z + (next.z - at.z) * share });
  }

  endFrame(): void {
    if (this.idle <= 20) { this.at.x = this.next.x; this.at.y = this.next.y; this.at.z = this.next.z; }
    if (++this.idle === 21) this.place(0, -50, 0);
  }
}

