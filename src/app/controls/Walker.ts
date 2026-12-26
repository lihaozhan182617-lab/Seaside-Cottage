/**
 * The visitor's body: walks, wades, floats, dives and flies. Height is one
 * spring in every medium, so a wave lifts the feet off the ground and sets them
 * down again without any visible switch.
 */
import { DOMAIN, GRAVITY, type InteractionWorld, type Vec3 } from '../contracts.ts';
import { approach, clamp, copy, Glide, lerp, put, smoothstep, Spring, vec } from './motion.ts';
import type { Mode } from './types.ts';

export const EYE_HEIGHT = 1.7;
export const LOWEST = 0.25;
/** Eyes of a visitor who squats down. */
export const CROUCHED = 0.9;
/** Eyes of a swimmer above the water, and the lowest part of his body below the eyes. */
const FLOAT = 0.21;
const SWIMMER = 0.7;
const RADIUS = 0.28;
const FOREHEAD = 0.12;
/** The ground may drop this far within one frame before the visitor falls. */
const STEP_DOWN = 0.36;

/** On foot in m/s: an unhurried walk on sand and a run (1.2 to 1.5 and 4 to 4.5). */
export const WALK = 1.5, RUN = 4.5;
const SWIM = 1.15, SWIM_FAST = 2.1;
const DIVE = 1.35, DIVE_FAST = 2.7;
const FLY = 6, FLY_FAST = 18;

/** The domain is left gently: the last metres feel like walking against a current. */
const SOFT = DOMAIN / 2 - 6, HARD = DOMAIN / 2 - 2.5;
const FLY_SOFT = 130, FLY_HARD = 170, CEILING_SOFT = 45, CEILING_HARD = 65;

export interface MoveInput {
  /** -1..1, at most unit length together. */
  forward: number;
  right: number;
  /** -1..1: rise and dive. */
  up: number;
  /** 0 walking .. 1 running. */
  pace: number;
  /** Metres the wheel asks for in this frame. */
  dolly: Vec3;
  /** Slow drift of the idle camera in m/s, leaves no footprints. */
  drift: Vec3;
  /** 0..1, how much the water carries a swimmer along. */
  carried: number;
}

export class Walker {
  /** Eye without step sway. */
  readonly eye = vec(0, EYE_HEIGHT, 0);
  readonly velocity = vec();
  mode: Mode = 'walk';
  /** Height of the eyes over the ground, and the height they return to. */
  readonly stance = new Spring(EYE_HEIGHT);
  base = EYE_HEIGHT;
  /** R188 room stance uses original 1.56m eyes / 1.78m body; outdoors and old scenes unchanged. */
  standingHeight = EYE_HEIGHT;
  private headroom = FOREHEAD;
  /** Ground under the feet: sand, or the top of a stone. */
  support = 0;
  onStone = false;
  /** Water over that ground, and its surface. */
  depth = 0;
  level = 0;
  /** Metres walked on the ground in this frame, and the way they went. */
  strode = 0;
  headingX = 0;
  headingZ = -1;
  /** Speed of an impact with the ground or the water in this frame, 0 otherwise. */
  landed = 0;
  plunged = 0;
  airborne = false;

  private readonly x = new Glide();
  private readonly y = new Glide();
  private readonly z = new Glide();
  private readonly vertical = new Spring(EYE_HEIGHT);
  /** A stone that lifts a diver or a drone does so over a few frames. */
  private readonly bump = new Spring();
  /** Wading drag and the name of the mode follow the mean depth, not every ripple. */
  private drag = 0;
  private mean = 0;
  /** 0 standing .. 1 carried by the water. */
  private lift = 0;
  /** Coming down from a flight, softly instead of falling. */
  private landing = false;
  /** The wheel has brought the eyes down; walking on raises them again. */
  private lowered = false;
  private sinking = false;
  /** Knees after a landing: 1 soft .. 0 normal. */
  private give = 0;
  private flowX = 0;
  private flowZ = 0;
  private slopeX = 0;
  private slopeZ = 0;
  private waterHolding=false;
  private terrainBlocked=false;
  private boundaryBlocked=false;
  private waterLevelKnown=true;
  /** Sand right below the eyes, and the highest sand around the feet. */
  private bed = 0;
  private rim = 0;
  private readonly from = vec();
  private readonly way = vec();
  private roomGuideStep:{dx:number;dz:number}|null=null;
  private roomGuideInterrupted=false;
  /** External guide submits one small real walking request, not a camera pose or teleport. */
  queueRoomGuideStep(dx:number,dz:number):void {if(!Number.isFinite(dx+dz)||Math.hypot(dx,dz)>.012001)throw Error('Guide step exceeds approved displacement');this.roomGuideStep={dx,dz}}
  clearRoomGuideStep():void {this.roomGuideStep=null;this.roomGuideInterrupted=false}
  takeRoomGuideInterruption():boolean {const q=this.roomGuideInterrupted;this.roomGuideInterrupted=false;return q}


  constructor(private readonly world: InteractionWorld) {}
  /** Real walker and terrain/hydrodynamic spring state; these are not camera transforms. */
  worldRecord(){
    const sp=(s:Spring)=>[s.value,s.velocity];
    return {eye:[this.eye.x,this.eye.y,this.eye.z],velocity:[this.velocity.x,this.velocity.y,this.velocity.z],mode:this.mode,
      stance:sp(this.stance),base:this.base,standing:this.standingHeight,headroom:this.headroom,vertical:sp(this.vertical),bump:sp(this.bump),
      movement:[this.x.worldRecord(),this.y.worldRecord(),this.z.worldRecord()],
      support:this.support,onStone:this.onStone,depth:this.depth,level:this.level,heading:[this.headingX,this.headingZ],airborne:this.airborne,
      landing:this.landing,lowered:this.lowered,sinking:this.sinking,give:this.give,drag:this.drag,mean:this.mean,lift:this.lift,
      flow:[this.flowX,this.flowZ],slope:[this.slopeX,this.slopeZ],bed:this.bed,rim:this.rim};
  }
  restoreWorld(s:ReturnType<Walker['worldRecord']>){
    this.clearRoomGuideStep();const load=(p:Spring,v:readonly number[])=>{p.value=v[0];p.velocity=v[1]};
    put(this.eye,s.eye[0],s.eye[1],s.eye[2]);put(this.velocity,s.velocity[0],s.velocity[1],s.velocity[2]);this.mode=s.mode;
    this.base=s.base;this.standingHeight=s.standing;this.headroom=s.headroom;load(this.stance,s.stance);load(this.vertical,s.vertical);load(this.bump,s.bump);
    this.x.restoreWorld(s.movement[0]);this.y.restoreWorld(s.movement[1]);this.z.restoreWorld(s.movement[2]);
    this.support=s.support;this.onStone=s.onStone;this.depth=s.depth;this.level=s.level;[this.headingX,this.headingZ]=s.heading;this.airborne=s.airborne;
    this.landing=s.landing;this.lowered=s.lowered;this.sinking=s.sinking;this.give=s.give;this.drag=s.drag;this.mean=s.mean;this.lift=s.lift;
    [this.flowX,this.flowZ]=s.flow;[this.slopeX,this.slopeZ]=s.slope;this.bed=s.bed;this.rim=s.rim;
    this.strode=this.landed=this.plunged=0;this.waterLevelKnown=false;this.waterHolding=this.terrainBlocked=this.boundaryBlocked=false;
  }

  /** Set by the single island app when crossing the actual grounded room threshold.
   * Changes only the standing target; the existing Springs perform the transition.
   * A crouched or deliberately lowered visitor keeps that pose. No camera or position snap.
   */
  setRoomStance(inside: boolean): void {
    const height=inside?1.56:EYE_HEIGHT, previous=this.standingHeight;
    if(Math.abs(previous-height)<1e-6)return;
    const standing=!this.lowered&&this.base>=previous-.05;
    this.standingHeight=height;this.headroom=inside?.22:FOREHEAD;
    if(standing||Math.abs(this.base-height)<.02){this.base=height;this.lowered=false}
    else this.base=Math.min(this.base,height);
  }
  get visitorHeight():number {return Math.max(2*RADIUS+.06,this.eye.y+this.headroom-this.support);}
  /** Puts the visitor somewhere without any motion left over. */
  place(eye: Vec3, mode: Mode, stance = this.standingHeight): void {
    this.clearRoomGuideStep();
    copy(this.eye, eye);
    this.mode = mode;
    this.base = clamp(stance, LOWEST, this.standingHeight);
    this.lowered = this.base < this.standingHeight - 0.02;
    this.stance.snap(this.base);
    this.halt();
    this.bump.snap(0);
    this.airborne = this.landing = this.onStone = false;
    this.support = this.sand(eye.x, eye.z);
    const top = Math.max(eye.y, this.support + 0.5);
    const hit = this.world.pickBody({ x: eye.x, y: top, z: eye.z }, { x: 0, y: -1, z: 0 }, top - this.support);
    if (hit && hit.mass > 3 && hit.body !== this.world.held) { this.support = Math.max(this.support, top - hit.distance); this.onStone = true; }
    this.probe();
    this.mean = this.drag = this.depth;
    if (mode === 'walk' || mode === 'swim') {
      this.mode = this.depth > 1.3 ? 'swim' : 'walk';
      this.eye.y = this.resting();
    }
    this.vertical.snap(this.eye.y);
  }

  /** The existing visitor in a moving deck reference frame, not a second player.
   * Preserve actual support and stance, reset terrestrial springs before disembarking.
   */
  holdDeck(eye:Vec3,support:number,height:number,level:number,velocity:Vec3):void {
    copy(this.eye,eye);this.base=clamp(this.base,LOWEST,this.standingHeight);
    this.stance.snap(height);this.vertical.snap(eye.y);this.bump.snap(0);
    this.support=support;this.onStone=true;this.mode='walk';this.depth=this.drag=this.mean=this.lift=0;
    this.level=level;this.waterLevelKnown=true;this.waterHolding=false;this.airborne=this.landing=this.sinking=false;
    this.strode=this.landed=this.plunged=0;copy(this.velocity,velocity);
  }

  releaseDeck():void {
    this.halt();this.onStone=false;this.support=this.sand(this.eye.x,this.eye.z);this.probe();
    this.mode=this.depth>1.3?'swim':'walk';this.mean=this.drag=this.depth;this.airborne=true;
    this.vertical.snap(this.eye.y);this.bump.snap(0);
  }

  halt(): void {
    this.x.set(0); this.y.set(0); this.z.set(0);
    this.vertical.velocity = 0;
    put(this.velocity, 0, 0, 0);
  }

  /** Short press on the crouch key: stay down, or stand up again. */
  toggleCrouch(): void {
    this.base = this.base < this.standingHeight - 0.05 ? this.standingHeight : CROUCHED;
    this.lowered = false;
  }

  jump(): void {
    if (this.mode !== 'walk' || this.airborne || this.landing) return;
    if (this.base < this.standingHeight - 0.05) { this.base = this.standingHeight; this.lowered = false; return; }
    // R188's original indoor controls keep people on the physical level floor.
    // Space still stands up from crouching; the original outdoor jump is unchanged.
    if(this.standingHeight<1.60)return;
    if (this.drag > 0.9) return;
    this.airborne = true;
    this.vertical.velocity = 2.5 * (1 - 0.5 * smoothstep(0.1, 0.9, this.drag));
  }

  toggleFly(): void {
    if (this.mode === 'fly') {
      this.mode = this.depth > 1.3 ? 'swim' : 'walk';
      this.landing = true;
      this.airborne = false;
      this.base = this.standingHeight;
      this.lowered = false;
      this.stance.snap(this.standingHeight);
      this.vertical.value = this.eye.y;
      this.vertical.velocity = clamp(this.y.speed, -4, 4);
      return;
    }
    // A short hop upwards tells that the feet have left the ground.
    this.y.set(this.mode === 'dive' ? this.y.speed : Math.max(this.vertical.velocity, 2.6));
    this.mode = 'fly';
    this.airborne = this.landing = false;
  }

  /** Whether a landing would put the visitor beyond the simulated beach. */
  get outside(): boolean { return Math.max(Math.abs(this.eye.x),Math.abs(this.eye.z))>(this.world.swimmerBounds?.()?.hard??HARD); }
  private get marine(){return this.world.swimmerBounds?.()??null}
  private marineMove(dx:number,dz:number,dt:number,soft:number,hard:number):[number,number]{
    const {x,z}=this.eye;
    dx=bounded(x,dx,soft,hard,dt);dz=bounded(z,dz,soft,hard,dt);
    const can=this.world.swimmerCanMove;
    if(!this.marine||!can||can.call(this.world,x,z,x+dx,z+dz))return [dx,dz];
    // Stop at the last actually covered fresh terrain/water footprint. No far placebo
    // and no compulsory scene cut. An inward move remains possible with valid data.
    let a=0,b=1;
    for(let i=0;i<8;i++){const m=(a+b)*.5;if(can.call(this.world,x,z,x+dx*m,z+dz*m))a=m;else b=m}
    this.boundaryBlocked=true;this.x.set(0);this.z.set(0);return[dx*a,dz*a]
  }
  /** Physical body and eye-water crossing are independent; the visual short FFT waterline
   * is rendered separately by the same single sea renderer. */
  swimStatus(){
    const {eye}=this,marine=this.marine,wet=this.depth>.004;
    const bodyBottom=this.mode==='dive'||this.mode==='fly'?eye.y-RADIUS-.03:
      this.mode==='swim'?Math.max(eye.y-SWIMMER,this.support):this.support;
    const bodyTop=this.mode==='dive'||this.mode==='fly'?eye.y+RADIUS+.03:eye.y+this.headroom;
    const eyeDepth=wet?this.level-eye.y:null;
    const frac=wet?clamp((this.level-bodyBottom)/Math.max(.01,bodyTop-bodyBottom),0,1):0;
    return {mode:this.mode,eye:[eye.x,eye.y,eye.z],velocity:[this.velocity.x,this.velocity.y,this.velocity.z],bedY:this.bed,rimY:this.rim,waterY:wet?this.level:null,wet,depthM:this.depth,
      eyeDepthM:eyeDepth,eyeSubmersion:wet?smoothstep(-.04,.05,eyeDepth!):0,bodySubmersion:frac,bodyBottomY:bodyBottom,bodyTopY:bodyTop,
      support:this.support,physicalRadiusM:marine?.hard!==undefined?.16:RADIUS,bounds:marine,waterAvailable:this.waterLevelKnown,
      waterHolding:this.waterHolding,terrainBlocked:this.terrainBlocked,boundaryBlocked:this.boundaryBlocked,sample:this.world.swimmerWaterStatus?.(eye.x,eye.z)??null}
  }

  update(dt: number, yaw: number, pitch: number, input: MoveInput): void {
    const { x, y, z } = this.eye;
    if(this.roomGuideStep&&(this.mode!=='walk'||this.airborne||Math.abs(input.forward)+Math.abs(input.right)+Math.abs(input.up)>1e-6)){
     // Any actual movement command cancels the assisted request before movement.
     this.roomGuideStep=null;this.roomGuideInterrupted=true;
    }
    this.strode = this.landed = this.plunged = 0;
    this.waterHolding=this.terrainBlocked=this.boundaryBlocked=false;
    const marine=this.marine;
    if(marine&&Math.max(Math.abs(x),Math.abs(z))>=marine.cacheOnly&&this.world.swimmerCanMove&&!this.world.swimmerCanMove(x,z,x,z)){
      // The GPU has not yet returned (or is stale). Body and camera remain
      // at the last real pose; do not 'fall' to a guessed remote bed or fake sea.
      this.waterHolding=true;this.halt();this.roomGuideStep=null;this.waterLevelKnown=false;
      return
    }
    this.probe();
    this.drag += (this.depth - this.drag) * approach(5, dt);
    this.mean += (this.depth - this.mean) * approach(1.2, dt);
    if (this.mode === 'fly') this.fly(dt, yaw, pitch, input);
    else if (this.mode === 'dive') this.dive(dt, yaw, pitch, input);
    else this.upright(dt, yaw, pitch, input);
    put(this.velocity, (this.eye.x - x) / dt, (this.eye.y - y) / dt, (this.eye.z - z) / dt);
  }

  // --- On foot and at the surface -------------------------------------------

  private upright(dt: number, yaw: number, pitch: number, input: MoveInput): void {
    const { eye, vertical, stance } = this;
    if (this.mode === 'walk' && this.mean > 1.3) this.mode = 'swim';
    else if (this.mode === 'swim' && this.mean < 1.12) this.mode = 'walk';
    const afloat = this.lift > 0.5;
    const wet = smoothstep(0.2, 1.3, this.drag);

    // Height over the ground: crouching, standing, or what the wheel left behind.
    const { forward, right } = input;
    const steep = Math.max(0, forward) * smoothstep(0.45, 0.95, -pitch);
    this.sinking = input.up < -0.1 || (afloat && steep > 0.3);
    // In the real deep channel a standing spring must not pull the swimmer
    // directly toward a bed 28m below when C is pressed: enter neutral-buoyant
    // dive before disabling surface buoyancy. Same actual body and velocity.
    if(this.marine&&afloat&&this.sinking&&!this.airborne){this.submerge();this.dive(dt,yaw,pitch,input);return;}
    if (this.sinking && !this.airborne) stance.step(LOWEST, 3.8, dt);
    else stance.step(this.base, 7, dt);

    const low = lerp(0.3, 1, smoothstep(LOWEST, 1.5, stance.value));
    const walk = (lerp(WALK, RUN, input.pace) * low * this.slope(yaw, forward, right)) / Math.sqrt(1 + 5 * Math.max(0, this.drag) ** 1.3);
    const top = lerp(walk, lerp(SWIM, SWIM_FAST, input.pace), this.lift) * (forward < 0 ? 0.85 : 1);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    // Starting and stopping share one rate, so a short tap goes equally far at any frame rate.
    const rate = this.airborne ? 2 : lerp(15, 4, wet);
    const { dolly, drift } = input;
    const guidedStep=this.roomGuideStep;this.roomGuideStep=null;
    let dx:number,dz:number;
    if(guidedStep){
      // Millimetre-aligned guide request goes through the same stride/capsule,
      // without residual momentum or idle drift pushing the visitor off centre.
      this.x.set(0);this.z.set(0);dx=guidedStep.dx;dz=guidedStep.dz;
    }else{
      dx=this.x.step((-sin*forward+cos*right*.93)*top,rate,dt)+dolly.x;
      dz=this.z.step((-cos*forward-sin*right*.93)*top,rate,dt)+dolly.z;
    }
    const own=Math.hypot(dx,dz);
    if(!guidedStep){dx+=(this.flowX*input.carried*this.lift+drift.x)*dt;dz+=(this.flowZ*input.carried*this.lift+drift.z)*dt;}

    const flying = this.airborne || this.landing;
    const gone = flying ? this.sail(dx, dz, dt) : this.stride(dx, dz, dt, afloat);
    if (gone > 1e-6 && own > 1e-5) {
      const n = Math.hypot(dx, dz);
      this.headingX = dx / n;
      this.headingZ = dz / n;
      if (!afloat && !flying) this.strode = Math.min(gone, own);
      // Whoever walks off after a close look stands up on the way.
      if (this.lowered && !this.sinking) {
        this.base = Math.min(this.standingHeight, this.base + Math.max(0, own - Math.hypot(dolly.x, dolly.z)) * 0.8);
        if (this.base > this.standingHeight - 0.02) this.lowered = false;
      }
    }
    if (dolly.y && !flying) this.reach(dolly.y, afloat);

    if (!flying) {
      this.give *= Math.exp(-2.4 * dt);
      const height = vertical.step(this.resting(), lerp(lerp(11, 7, this.give), 7, this.lift), dt);
      const target=Math.max(height,this.bed+.17,this.rim+.07);
      if(this.marine&&this.mode==='swim'&&this.lift>.5&&this.world.moveSwimmer){
        const feet=Math.max(eye.y-SWIMMER,this.support),desired=target-eye.y;
        const dy=Math.max(desired,this.rim-feet);
        const moved=this.world.moveSwimmer(put(this.from,eye.x,feet,eye.z),put(this.way,0,dy,0),RADIUS,Math.max(.62,eye.y+this.headroom-feet));
        eye.x+=moved.x;eye.z+=moved.z;eye.y+=moved.y;vertical.value=eye.y;
        if(Math.abs(moved.y-dy)>.005)vertical.velocity=0;
      }else vertical.value=eye.y=target;
    }
    if (this.sinking && this.drag > 0.7 && (afloat || eye.y < this.level - 0.02)) this.submerge();
  }

  /** Where the eyes settle: over the feet, or over the water once it carries the body. */
  private resting(): number {
    const stand = this.support + this.stance.value;
    const carried = this.sinking ? 0 : smoothstep(0.95, 1.2, this.depth);
    const over = this.level + FLOAT - stand;
    this.lift = carried * smoothstep(-0.05, 0.1, over);
    return stand + carried * 0.5 * (over + Math.hypot(over, 0.07));
  }

  /** On the ground or swimming. Stones hold the feet, lift them or send the visitor around. Returns the distance covered. */
  private stride(dx: number, dz: number, dt: number, afloat: boolean): number {
    const { eye, from, way } = this;
    const bounds=this.marine;[dx,dz]=this.marineMove(dx,dz,dt,bounds?.soft??SOFT,bounds?.hard??HARD);
    const feet = afloat ? Math.max(eye.y - SWIMMER, this.support) : this.support;
    // The capsule follows the sand; a stone in between stops it and becomes the ground.
    const dy = afloat ? 0 : clamp(this.sand(eye.x + dx, eye.z + dz) - feet, -STEP_DOWN, STEP_DOWN);
    const motion=afloat&&this.marine&&this.world.moveSwimmer?this.world.moveSwimmer.bind(this.world):this.world.moveVisitor.bind(this.world);
    const moved=motion(put(from,eye.x,feet,eye.z),put(way,dx,dy,dz),RADIUS,Math.max(2*RADIUS+.06,eye.y+this.headroom-feet));
    this.yieldTo(dx - moved.x, dz - moved.z);
    eye.x += moved.x;
    eye.z += moved.z;
    const reached = feet + moved.y;
    const sand = this.sand(eye.x, eye.z);
    this.onStone = moved.y > dy + 0.002 && reached > sand + 0.03;
    this.support = this.onStone ? reached : sand;
    // Nothing within reach of the foot: that was an edge, unless a stone kept the visitor from getting there.
    const free = Math.abs(moved.x - dx) + Math.abs(moved.z - dz) < 1e-3;
    if (!afloat && free && !this.onStone && reached > sand + 0.06 && this.depth < 0.95) { this.airborne = true; this.support = sand; }
    return Math.hypot(moved.x, moved.z);
  }

  /** In the air: a jump, a fall from an edge, or the descent after a flight. */
  private sail(dx: number, dz: number, dt: number): number {
    const { eye, from, way, vertical } = this;
    const bounds=this.marine;[dx,dz]=this.marineMove(dx,dz,dt,bounds?.soft??SOFT,bounds?.hard??HARD);
    const before = vertical.value;
    const target = this.resting();
    let speed = vertical.velocity;
    if (this.landing) vertical.step(Math.max(target, before - clamp(0.35 * (before - target), 4, 16)), 2.7, dt);
    else {
      speed = Math.max(vertical.velocity - GRAVITY * dt, -22);
      vertical.value += (vertical.velocity + speed) * 0.5 * dt;
      vertical.velocity = speed;
    }
    const dy = vertical.value - before;
    const feet = before - this.stance.value;
    const moved = this.world.moveVisitor(put(from, eye.x, feet, eye.z), put(way, dx, dy, dz), RADIUS, this.stance.value + this.headroom);
    this.yieldTo(dx - moved.x, dz - moved.z);
    eye.x += moved.x;
    eye.z += moved.z;
    const reached = feet + moved.y;
    const sand = this.sand(eye.x, eye.z);
    const covered = Math.hypot(moved.x, moved.z);
    this.onStone = dy < 0 && moved.y > dy + 0.002 && reached > sand + 0.03;
    this.support = this.onStone ? reached : sand;
    if (dy > 0 && moved.y < dy - 0.002) vertical.velocity = 0;
    if (this.landing) {
      if (this.onStone || (Math.abs(vertical.value - target) < 0.06 && Math.abs(vertical.velocity) < 0.3)) this.landing = false;
      eye.y = vertical.value;
      return covered;
    }
    const water = this.depth > 0.95 && vertical.value < this.level + FLOAT;
    if ((this.onStone || water || reached <= sand) && speed <= 0) {
      this.airborne = false;
      if (water) this.plunged = -speed;
      else this.landed = -speed;
      // The knees give way and take the speed over the next moments.
      this.give = 1;
    }
    eye.y = vertical.value = Math.max(vertical.value, this.bed + 0.17);
    return covered;
  }

  /** The wheel brings the eyes down to what they look at, and back up. */
  private reach(dy: number, afloat: boolean): void {
    if (afloat) { if (dy < 0) this.submerge(); return; }
    const before = this.stance.value;
    this.stance.value = clamp(before + dy, LOWEST, this.standingHeight);
    this.base = clamp(this.base + dy, LOWEST, this.standingHeight);
    this.lowered = this.base < this.standingHeight - 0.02;
    this.vertical.value += this.stance.value - before;
  }

  // --- Under water ------------------------------------------------------------

  private submerge(): void {
    this.mode = 'dive';
    if(this.marine){this.onStone=false;this.bump.snap(0)}
    this.airborne = this.landing = this.lowered = false;
    this.y.set(this.marine?clamp(this.vertical.velocity,-1.2,0):Math.min(this.vertical.velocity,0));
    this.base = this.standingHeight;
  }

  private dive(dt: number, yaw: number, pitch: number, input: MoveInput): void {
    const { eye } = this;
    const top = lerp(DIVE, DIVE_FAST, input.pace);
    const { forward, right, up, dolly, drift, carried } = input;
    const sin = Math.sin(yaw), cos = Math.cos(yaw), flat = Math.cos(pitch);
    const downwards = up < -0.1 || (forward > 0.1 && Math.sin(pitch) < -0.3);
    const rate = 3.6;
    // Lungs full of air: weightless in the deep, drawn up close to the surface.
    const buoyancy = downwards ? 0 : 0.3 * (1 - smoothstep(0.1, 0.45, this.level - eye.y));
    // Keep the measured depth-mean GPU flow and the original .6 diver advection.
    const dx=this.x.step((-sin*flat*forward+cos*right*.9)*top,rate,dt)+dolly.x+(this.flowX*carried*.6+drift.x)*dt;
    const dz=this.z.step((-cos*flat*forward-sin*right*.9)*top,rate,dt)+dolly.z+(this.flowZ*carried*.6+drift.z)*dt;
    const dy=this.y.step((Math.sin(pitch)*forward+up*.9)*top+buoyancy,rate,dt)+dolly.y;
    const bounds=this.marine;
    if(bounds&&this.world.moveSwimmer)this.diveThrough(dx,dy,dz,dt,bounds.soft,bounds.hard);
    else this.glideThrough(dx,dy,dz,dt,.24,SOFT,HARD);
    this.support=this.sand(eye.x,eye.z);
    if(bounds)this.probe();
    const surfacing = eye.y > this.level - 0.07 && !downwards && this.y.speed > -0.05;
    if (!surfacing && this.depth > 0.55) return;
    const height = clamp(eye.y - this.support, LOWEST, this.standingHeight);
    this.mode = this.mean > 1.2 ? 'swim' : 'walk';
    this.stance.snap(height);
    // Drifting into the shallows the diver keeps low until he walks or stands up.
    this.base = surfacing ? this.standingHeight : height;
    this.lowered = !surfacing;
    this.lift = surfacing ? 1 : 0;
  }

  // --- In the air ---------------------------------------------------------------

  private fly(dt: number, yaw: number, pitch: number, input: MoveInput): void {
    const { eye } = this;
    const { forward, right, up, dolly, drift } = input;
    // Close to the ground a drone flies slowly, high up it covers distance.
    const over = Math.abs(eye.y - Math.max(this.bed, this.level));
    const top = lerp(FLY, FLY_FAST, input.pace) * lerp(0.32, 1, smoothstep(0.3, 5, over));
    const sin = Math.sin(yaw), cos = Math.cos(yaw), flat = Math.cos(pitch);
    const rate = 4.2;
    const dx = this.x.step((-sin * flat * forward + cos * right) * top, rate, dt) + dolly.x + drift.x * dt;
    const dz = this.z.step((-cos * flat * forward - sin * right) * top, rate, dt) + dolly.z + drift.z * dt;
    let dy = this.y.step((Math.sin(pitch) * forward + up * 0.8) * top, rate, dt) + dolly.y + drift.y * dt;
    if (dy > 0) dy *= 1 - smoothstep(CEILING_SOFT, CEILING_HARD, eye.y);
    const bounds=this.marine;this.glideThrough(dx,dy,dz,dt,.3,bounds?.soft??FLY_SOFT,bounds?.hard??FLY_HARD);
    this.support = this.bed;
  }

  /** Source bed beneath the *whole* actual diving footprint (not a plane at y=0).
   * Offset values follow original sole samples. A tiny numerical gap remains between body and bed.
   */
  private marineRim(x:number,z:number):number{
    let y=this.world.sample(x,z).sand;
    for(const [rx,rz] of SOLE)y=Math.max(y,this.world.sample(x+rx,z+rz).sand);
    return y
  }
  private diveThrough(dx:number,dy:number,dz:number,dt:number,soft:number,hard:number):void{
    [dx,dz]=this.marineMove(dx,dz,dt,soft,hard);
    const {eye,from,way}=this,motion=this.world.moveSwimmer!;
    const half=RADIUS+.03,height=half*2,clearance=half+.018;
    const currentFloor=this.marineRim(eye.x,eye.z)+clearance;
    // An uphill bed may guide a swimmer slightly up, but never teleport upward
    // or move horizontally into a rock/bed too steep for this explicit step.
    const maximum=eye.y+Math.max(0,dy)+Math.min(.036,dt*.72);
    const floorAt=(t:number)=>this.marineRim(eye.x+dx*t,eye.z+dz*t)+clearance;
    let targetFloor=floorAt(1);
    if(targetFloor>maximum){
      let a=0,b=1;for(let i=0;i<8;i++){const m=(a+b)*.5;if(floorAt(m)<=maximum)a=m;else b=m}
      dx*=a;dz*=a;targetFloor=this.marineRim(eye.x+dx,eye.z+dz)+clearance;
      this.terrainBlocked=true;
    }
    const wantY=Math.max(eye.y+dy,targetFloor);
    let moved=motion.call(this.world,put(from,eye.x,eye.y-half,eye.z),put(way,dx,wantY-eye.y,dz),RADIUS,height);
    let endFloor=this.marineRim(eye.x+moved.x,eye.z+moved.z)+clearance;
    if(eye.y+moved.y+1e-5<endFloor){
      // A real collider slid the body toward a new, steeper bit of terrain.
      // Reject that horizontal displacement and retry only real vertical recovery.
      // The requested Y is limited to this physical motion, not a camera teleport.
      moved=motion.call(this.world,put(from,eye.x,eye.y-half,eye.z),put(way,0,Math.max(dy,currentFloor-eye.y),0),RADIUS,height);
      endFloor=currentFloor;this.terrainBlocked=true;
    }
    if(eye.y+moved.y+1e-5<endFloor){
      // Real ceiling/rock can prevent recovery. Do not push an eye through a
      // ceiling or force a higher coordinate. Hold horizontal until a safe path.
      this.terrainBlocked=true;
      this.x.set(0);this.z.set(0);this.y.set(0);
    }
    this.yieldTo(dx-moved.x,dz-moved.z);
    if(Math.abs(moved.y-dy)>.004&&this.y.speed<0)this.y.set(Math.max(0,moved.y/dt));
    // Last safeguard for a new dynamic bed rise next to a real wall: if an
    // unexpected second slide leaves the body under a bed that was not
    // requested, try an actual zero-horizontal safe pose before publication.
    endFloor=this.marineRim(eye.x+moved.x,eye.z+moved.z)+clearance;
    if(eye.y+moved.y+1e-5<endFloor&&eye.y>=currentFloor-1e-5){
      const safe=motion.call(this.world,put(from,eye.x,eye.y-half,eye.z),put(way,0,Math.max(0,currentFloor-eye.y),0),RADIUS,height);
      if(eye.y+safe.y>=this.marineRim(eye.x+safe.x,eye.z+safe.z)+clearance-1e-5)moved=safe;
    }
    eye.x+=moved.x;eye.z+=moved.z;eye.y+=moved.y;
    // The physical swept body and eye are the same pose; no delayed bumper-smoothed eye through a rock.
    this.bump.snap(0);this.vertical.value=eye.y;this.vertical.velocity=this.y.speed;
  }

  /** Free movement in three dimensions with a soft floor, used by divers and drones. */
  private glideThrough(dx: number, dy: number, dz: number, dt: number, clearance: number, soft: number, hard: number): void {
    const { eye, from, way, bump } = this;
    [dx,dz]=this.marineMove(dx,dz,dt,soft,hard);
    // The body is where the eye would be without the smoothing.
    let y = eye.y + bump.value;
    const moved = this.world.moveVisitor(put(from, eye.x, y - RADIUS - 0.03, eye.z), put(way, dx, dy, dz), RADIUS, 2 * RADIUS + 0.06);
    this.yieldTo(dx - moved.x, dz - moved.z);
    const lifted = moved.y - dy;
    if (Math.abs(lifted) > 1e-4 && lifted * this.y.speed < 0) this.y.set(this.y.speed * 0.5);
    if (lifted > 0.01) bump.value += lifted;
    eye.x += moved.x;
    eye.z += moved.z;
    let rise = moved.y;
    const gap = y - this.floor(eye.x, eye.z) - clearance;
    if (gap < 0) { rise = Math.max(rise, -gap * approach(12, dt)); if (this.y.speed < 0) this.y.set(0); }
    else if (rise < 0) rise = Math.max(rise, -gap * approach(8, dt));
    y = Math.max(y + rise, this.rim + 0.12);
    bump.step(0, 11, dt);
    this.vertical.value = eye.y = Math.max(y - bump.value, this.rim + 0.12);
    this.vertical.velocity = this.y.speed;
  }

  // --- Shared -------------------------------------------------------------------

  /** Water and slope where the visitor is. */
  private probe(): void {
    const s = this.world.sample(this.eye.x, this.eye.z);
    this.waterLevelKnown=s.waterAvailable!==false;
    this.level = s.depth > 0 ? s.level : Math.min(s.level, s.sand);
    this.depth = Math.max(0, s.depth > 0 ? s.level - Math.max(s.sand, this.onStone ? this.support : -Infinity) : 0);
    this.flowX = s.flowX;
    this.flowZ = s.flowZ;
    this.slopeX = s.slopeX;
    this.slopeZ = s.slopeZ;
    this.bed = s.sand;
  }

  /** Uphill costs a little, downhill helps a little. */
  private slope(yaw: number, forward: number, right: number): number {
    const n = Math.hypot(forward, right);
    if (n < 0.01 || this.onStone) return 1;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const x = (-sin * forward + cos * right) / n, z = (-cos * forward - sin * right) / n;
    return clamp(1 - 0.8 * (this.slopeX * x + this.slopeZ * z), 0.55, 1.1);
  }

  /** Takes the speed out of the direction in which something was in the way. */
  private yieldTo(bx: number, bz: number): void {
    const n = Math.hypot(bx, bz);
    if (n < 1e-5) return;
    const into = (this.x.speed * bx + this.z.speed * bz) / n;
    if (into <= 0) return;
    this.x.set(this.x.speed - (into * bx) / n);
    this.z.set(this.z.speed - (into * bz) / n);
  }

  /** Sand as the feet feel it: averaged over a footprint, so ripples and prints do not shake the view. */
  private sand(x: number, z: number): number {
    const { world } = this;
    const centre = world.sample(x, z).sand;
    let sum = 0.4 * centre, rim = centre;
    for (const [rx, rz] of SOLE) {
      const s = world.sample(x + rx, z + rz).sand;
      sum += 0.15 * s;
      rim = Math.max(rim, s);
    }
    this.bed = centre;
    this.rim = rim;
    return sum;
  }

  /** Highest sand around a point, so neither bumps nor the walls of a hole cut into the picture. */
  private floor(x: number, z: number): number {
    this.sand(x, z);
    return this.rim;
  }
}

const SOLE = [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const;

/** Slows outward movement to a stop between `soft` and `hard` and leads back whoever is beyond. */
function bounded(p: number, d: number, soft: number, hard: number, dt: number): number {
  const out = Math.sign(p), a = Math.abs(p);
  if (a <= soft) return d;
  if (a > hard) return (d * p > 0 ? 0 : d) - out * Math.min((a - hard) * approach(2, dt), 4 * dt);
  return d * p > 0 ? d * (1 - smoothstep(soft, hard, a)) : d;
}

