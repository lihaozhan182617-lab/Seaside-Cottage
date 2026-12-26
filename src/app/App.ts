import {tr,onLanguageChange} from '../ui/locale.ts';
import { BoatSound } from '../audio/boatSound.ts';
import { RoomFoley } from '../audio/roomFoley.ts';
import type { SamplePose } from '../audio/spatialSamples.ts';
import { MarineLights } from '../render/MarineLights.ts';
/** Ties simulation, rendering, input, sound and UI together and runs the loop. */
import { Euler, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioBridge, ShoreMap } from '../audio/bridge.ts';
import type { AudioEngine } from '../audio/engine.ts';
import { createGpu, type Gpu } from '../gpu/device.ts';
import { holdStartup, reportLateCompiles } from '../gpu/kernel.ts';
import { downloadFloats } from '../gpu/download.ts';
import { Profiler } from '../gpu/profiler.ts';
import type { WaterEntry } from '../physics/Events.ts';
import { Physics } from '../physics/Physics.ts';
import { stoneSplash } from '../physics/splash.ts';
import { OrbLook } from '../render/Orb.ts';
import { Pail } from '../render/Pail.ts';
import { sandBalls } from '../render/sandball/SandBallLook.ts';
import { SolidSet } from '../render/Solids.ts';
import { dripBurst } from '../render/spray/splash.ts';
import { waterOptics, type WaterTint } from '../render/underwater/optics.ts';
import { View } from '../render/View.ts';
import { SurfSense } from '../sim/SurfSense.ts';
import { BoatSystem } from '../marine/BoatSystem.ts';
// @ts-ignore Pinned MIT reference JS host adapter.
import { FishingSystem } from '../fishing/FishingSystem.js';
import { IslandWaterProbe } from '../world/islandWaterProbe.ts';
import { SwimmerWaterCache, type WaterProbePacket } from '../world/swimmerWater.ts';
import { loadIslandStructures } from '../world/islandStructures.ts';
import {createIslandGulls} from '../world/flora/IslandGulls.ts';
import { loadIslandData } from '../world/scenes/island.ts';
import { World } from '../sim/World.ts';
import { Camp } from '../world/camp/Camp.ts';
import { Flora } from '../world/flora/Flora.ts';
import { Life } from '../world/life/Life.ts';
import { placeScenery, type Placed, type SolidAsset } from '../world/Scenery.ts';
import { rockAssets } from '../world/rocks/assets.ts';
import { RockLibrary } from '../world/rocks/RockLibrary.ts';
import { BEACH, type Scene } from '../world/scenes/index.ts';
import { standinStones } from '../world/standin.ts';
import { measureGpu, pickQuality } from './benchmark.ts';
import { PhotoMode } from './photo/PhotoMode.ts';
import { DOMAIN, type Vec3 } from './contracts.ts';
import { Controls, INPUT_MAP, type ControlEvents, type Mode, type SavedView } from './controls/index.ts';
import { EYE_HEIGHT, LOWEST } from './controls/Walker.ts';
import {RoomGuide} from './controls/roomNavigation.ts';
import { QUALITY, type QualityName } from './quality.ts';
import { FramePacer } from './pacer.ts';
import { ResolutionGovernor } from './resolution.ts';
import { Settings, type SettingKey } from './settings.ts';
import { WorldSession } from '../persistence/WorldSession.ts';
import { Spawner, type SpawnItem } from './spawn.ts';
import { moonAt, sunAt } from './sun.ts';

import { RoomLighting } from '../render/RoomLighting.ts';
import { RoomShadowRig } from '../render/RoomShadowRig.ts';
import { mountOptics17 } from '../room/stage17-optics.ts';
import { RoomVisibility } from '../render/RoomVisibility.ts';
import { mountHouseExterior } from '../world/houseExterior.ts';
import { mountRoom } from '../room/index.ts';
import { FISHING_BOOK_PROMPT,isFishingBookHit } from '../room/fishing-book.ts';
import { BeachShovel } from '../world/BeachShovel.ts';
import { BeachGuideSign, type BeachGuideLanguage } from '../world/BeachGuideSign.ts';
import { installRoomPhysics, roomMatrixFromLayout, type RoomPhysics } from '../world/roomPhysics.ts';
import { installRoomMotion, type RoomMotionPort } from '../room/physics-port.ts';

export interface AppOptions {
  settings?: Settings;
  /** Overrides the setting, for tests. */
  quality?: QualityName;
  profile?: boolean;
  /** The place to build, see world/scenes. Default the beach. */
  scene?: Scene;
  onProgress?: (fraction: number, stage: LoadStage) => void;
}
export type LoadStage = 'gpu' | 'world' | 'shaders' | 'waves';

export interface DriveOptions {
  /** Hooks of the interface: the tool ring and the spawn menu. */
  events?: Pick<ControlEvents, 'toolMenu' | 'toolChange' | 'spawnMenu' | 'undoSpawn'>;
  /** Hold the camera at the current view until the first real input, see App.pin(). */
  pinned?: boolean;
  /** Draw the cursor of the hands. Default true. */
  cursor?: boolean;
  /** Ego controls: a click captures the mouse, which then looks around. See ControlOptions.ego. */
  ego?: boolean;
}

const WATERS: Record<string, { absorption: [number, number, number]; tint: [number, number, number] }> = {
  lagoon: { absorption: [0.60, 0.10, 0.145], tint: [0.30, 0.74, 0.70] },
  atlantic: { absorption: [0.45, 0.10, 0.075], tint: [0.30, 0.58, 0.66] },
  emerald: { absorption: [0.46, 0.075, 0.115], tint: [0.36, 0.80, 0.58] },
};
const CHOICE_KEY = 'swash.quality.v1';
/** Seconds simulated behind the loading screen. */
const WARM_UP = 24;
/** Milliseconds the warm-up may take at most; an RTX 5090 needs about one second for all of it. */
const WARM_UP_BUDGET = 6000;
/** Profiler passes that move the world; every other pass draws the picture. */
const SIMULATION_PASSES = new Set(['water', 'surf', 'sand', 'sand.detail', 'sand.bodies', 'solids', 'probes', 'spray.sim', 'spray.landing', 'ocean', 'life']);
const BALL_RADIUS = 0.19;
/**
 * Metres between the camera's ground point and the middle of the fine sand relief at which the photo mode
 * moves the relief while time stands still. The window moves by tiles of 19 cm and keeps 2.5 tiles of slack
 * (DetailField.follow), so once there it lies within 56 cm: a wider margin cannot make it step forever.
 */
const RELIEF_SLACK = 0.75;
/**
 * The test hooks (App.debug) may run on a machine that is in use for other work: they draw at most TEST_FPS frames a
 * second and keep the graphics card busy at most TEST_DUTY of the time, measured per frame or batch of steps.
 * The world takes the same steps as without the rests; they only spread out in wall time.
 */
const TEST_FPS = 30;
const TEST_DUTY = 0.25;
/** Steps of 1/60 s that debug.advance() simulates between two rests. */
const TEST_BATCH = 30;

export class App {
  private studio: Awaited<ReturnType<typeof import('../studio/island.ts').installStudio>>|null=null;
  private studioPart(fresh=false){if(!this.studio||!this.roomMotion||!this.insideRoom())return '';if(fresh)this.roomMotion.focus(this.view.camera);return this.studio.part(this.roomMotion.studioHit)}
  readonly settings: Settings;
  readonly governor = new ResolutionGovernor();
  /** Lets frames through at the target frame rate, see start(). */
  readonly pacer = new FramePacer();
  readonly surf: SurfSense;
  /** The camera with lens, aperture and shutter, and the time that stands still for it; see src/app/photo. */
  readonly photoMode: PhotoMode;
  worldSaves:WorldSession|null=null;
  private worldIoHold=false;
  installWorldSaves(){
    const controls=this.controls,room=this.room,motion=this.roomMotion,boat=this.boat;
    if(this.worldSaves||!controls||!room||!motion||!boat||!this.fishing)return;
    this.worldSaves=new WorldSession(this,{controls,room,motion,boat,studio:this.studio,fishing:this.fishing,physics:this.physics,spawner:this.spawner,settings:this.settings,
      dayPreset:(i)=>{if(i!==undefined)this.roomDayPreset=i;return this.roomDayPreset},lapse:(v)=>{if(v!==undefined)this.lapse=v;return this.lapse},guided:()=>!!this.roomGuide?.active},
      {hold:on=>{this.worldIoHold=on;this.last=performance.now();this.pacer.reset()},
       panel:on=>{if(on)controls.paused=true;else if(!this.resting&&!this.inputBlocked())controls.paused=false;this.roomPromptAt=0;this.redraw()},
       invalidate:()=>{this.terrainEpoch++;this.physics.probes.invalidateWorld();this.surf.invalidateWorld();},
       settle:async()=>{this.pinned=false;this.woken=true;const w=controls.roomWalker;
         if(this.swimmerWater){const sample=await this.swimmerWater.prime(w.eye.x,w.eye.z,this.world.time,this.terrainEpoch,w.velocity);
           if(Math.max(Math.abs(w.eye.x),Math.abs(w.eye.z))>33.3&&(!sample||!sample.fresh))throw Error(tr("远海新一代真实水样尚未取得，请再载入。","The latest offshore water samples are unavailable. Please reload."))}
         this.syncRoomScope();this.syncMarineScope(false);this.view.post.cut();this.view.under.cut();this.roomPromptAt=0;
         this.updateRoomMotion(0);this.redraw();await this.gpu.device.queue.onSubmittedWorkDone();}
      });
  }
  paused = false;
  /** Called at the start of every frame with the time step. */
  onFrame: ((dt: number) => void) | null = null;
  /** The visitor's eyes and hands, once drive() was called. */
  controls: Controls | null = null;
  /** True while something else has the input, the settings or the start screen: the controls rest. */
  lock: (() => boolean) | null = null;
  /** Smoothed milliseconds of main thread work per frame, and frames drawn so far. */
  frameCpu = 0;
  frames = 0;
  private frozen = false;
  /** The pause menu is up: see rest(). Frames still to draw while resting. */
  private resting = false;
  private redraws = 0;
  private last = 0;
  private frameRequest=0;
  private loopStarted=false;
  private deviceFailed=false;
  get deviceLost(){return this.deviceFailed;}
  private readonly profiler: Profiler | undefined;
  /** Wind 10 m above the ground along x and z, m/s, as the settings have it. */
  private readonly wind: [number, number] = [0, 0];
  private readonly forward = new Vector3();
  private dropped = 0;
  /** The plants of the scene, if it has any. */
  flora: Flora | null = null;
  /** The campfire and the lights and animals of the night, if the scene has a mood. */
  camp: Camp | null = null;
  /** The bucket of the hands; made while loading, so that its pipelines are compiled with the others. */
  private pail: Pail | null = null;
  private islandStructureInfo: Awaited<ReturnType<typeof loadIslandStructures>> = null;
  private room: Awaited<ReturnType<typeof mountRoom>> | null = null;
  private beachShovel: BeachShovel|null=null;
  private beachToolsPending=true;
  private beachToolsReset=false;
  private beachToolsAttempts=0;
  private beachToolsNextAt=-Infinity;
  private beachToolsBlocked=false;
  private beachToolsMissing:string[]=[];
  /** A successful old/new F6 load queues one migration; never touch the saved generation. */
  scheduleBeachTools(reset=false){this.beachToolsPending=true;this.beachToolsReset=reset;this.beachToolsAttempts=0;this.beachToolsNextAt=-Infinity;this.beachToolsBlocked=false;this.beachToolsMissing=[];}
  private deployBeachTools(){
    if(!this.beachToolsPending||this.beachToolsBlocked||!this.beachShovel||!this.controls||this.paused||this.inputBlocked()||this.worldSaves?.busy||performance.now()<this.beachToolsNextAt)return;
    // If a restored visitor stands on the station, defer until they move away.
    const eye=this.controls.roomWalker.eye;if(Math.hypot(eye.x-9.15,eye.z-9.0)<.65||Math.hypot(eye.x-8.65,eye.z-10.1)<.65)return;
    this.beachToolsAttempts++;this.beachToolsNextAt=performance.now()+250;
    const ids=this.physics.ensureBeachBallAt(9.15,9.0);
    this.controls.deployBeachTools(ids,8.65,10.1,this.beachToolsReset&&this.physics.worldPail<0);
    const bucket=this.controls.beachBucketStatus(),bucketReady=bucket.where==='hand'||bucket.where==='lowering'||(bucket.where==='ground'&&this.physics.worldPail>=0);
    const missing:string[]=[];if(!ids.length)missing.push('ball');if(!bucketReady)missing.push('bucket');if(!this.beachShovel.snapshot().poseReady)missing.push('shovel');
    this.beachToolsMissing=missing;
    if(!missing.length){this.beachToolsPending=false;this.beachToolsReset=false;}
    // At most 20 attempts, spaced 250ms. Altered user terrain may no longer be a safe station.
    // Preserve it rather than manufacture support or respawn an already live item.
    else if(this.beachToolsAttempts>=20){this.beachToolsBlocked=true;console.warn('[beach tools] station unavailable',missing);}
  }
  beachToolsStatus(){return {pending:this.beachToolsPending,attempts:this.beachToolsAttempts,blocked:this.beachToolsBlocked,missing:[...this.beachToolsMissing],shovel:this.beachShovel?.snapshot()??null,bucket:this.controls?.beachBucketStatus()??null,balls:this.physics.beachBallStatus(),held:this.controls?.beachHeld()??null};}
  private beachGuideSign:BeachGuideSign|null=null;
  /** Common locale controller may call this without modifying world saves. */
  setBeachGuideLanguage(language:BeachGuideLanguage){return this.beachGuideSign?.setLanguage(language)??false;}
  private roomPhysics: RoomPhysics | null = null;
  private roomGuide:RoomGuide|null=null;
  private roomMotion: RoomMotionPort | null = null;
  private house: Awaited<ReturnType<typeof mountHouseExterior>> | null = null;
  private roomPrompt: HTMLElement | null = null;
  private roomAim: HTMLElement | null = null;
  private roomPromptAt=0;
  private roomScope=false;
  private roomCrossings:{frame:number;time:number;inside:boolean;point:number[]}[]=[];
  private roomPanel:any=null;
  roomPanelOpen=false;
  onRoomPanel:((open:boolean)=>void)|null=null;
  private roomInputCount=0;
  private roomBlockedCount=0;
  private roomNotice='';
  private languageRefresh=onLanguageChange(()=>{this.roomNotice='';this.roomNoticeFor=0;this.roomPromptAt=0;});
  private roomNoticeFor=0;
  private roomDayPreset=0;
  private roomProbe: {mode:string;ms:number;error?:string;capture?:unknown} | null = null;
  private terrainEpoch = 0;
  private islandProbe: IslandWaterProbe | null = null;
  boat:BoatSystem|null=null;
  readonly boatSound=new BoatSound(this);
  readonly roomFoley=new RoomFoley();
  marineLights:MarineLights|null=null;
  samplePose:SamplePose|null=null;
  fishing:FishingSystem|null=null;
  private swimmerWater:SwimmerWaterCache|null=null;
  private swimmerGate={frames:0,wallMs:0,active:false,longestMs:0,currentMs:0};
  private marineScope=false;
  private diveNoticeMode='';
  private diveEdgeNotice=false;
  /** The water orbs of the hands, made while loading for the same reason. */
  private orbs: OrbLook | null = null;
  /** Sound, once hear() was called; it stays silent until a gesture unlocks it. */
  private audio: AudioEngine | null = null;
  private ears: AudioBridge | null = null;
  /** The camera stays where it was put and the controls wait, until real input arrives (`woken`). See pin(). */
  private pinned = false;
  private woken = false;
  /** Hours of the time lapse not yet handed to the settings. */
  private lapse = 0;
  /** The controls draw their own cursor in place of the system's. */
  private drawnCursor = false;
  private systemCursor = false;

  static async create(canvas: HTMLCanvasElement, options: AppOptions = {}): Promise<App> {
    const progress = options.onProgress ?? (() => undefined);
    const settings = options.settings ?? new Settings();
    progress(0.02, 'gpu');
    const gpu = await createGpu();
    const { device } = gpu;
    device.addEventListener('uncapturederror', (e) => console.error('[gpu]', (e as GPUUncapturedErrorEvent).error.message));
    // A device lost while loading ends the loading with that reason, instead of building on a dead device.
    let lost: GPUDeviceLostInfo | null = null;
    void device.lost.then((info) => { lost = info; });
    const alive = (): void => { if (lost) throw new Error('device-lost', { cause: lost.message }); };
    // The bakes of the constructors wait until their pipelines are compiled and then run one by one (gpu/kernel.ts).
    const hold = holdStartup(device);
    const name = options.quality ?? (settings.get('quality') === 'auto' ? await autoQuality(gpu, canvas) : (settings.get('quality') as QualityName));
    const quality = QUALITY[name];
    alive();
    progress(0.15, 'world');
    let scene = options.scene ?? BEACH;
    if (scene.id === 'island') scene = { ...scene, authored: await loadIslandData() };
    const world = new World(device, quality, scene);
    const view = await View.create(gpu, canvas, world, quality, true);
    // The stones load while the pipelines compile.
    const loading = stones(view, scene.scans ?? [], (f) => progress(0.15 + 0.4 * f, 'world'));
    await hold.settle();
    alive();
    const assets = await loading;
    const placed = await placeScenery(world, view, assets, scene.layout);
    // Seagrass and marram follow the water, the sand and the wind every frame. The seaweed on the fixed stones
    // (`{ rocks: placed }` as the fourth argument) waits until it looks less artificial.
    const life = new Life(view, world, quality.life);
    view.scene.add(life.group);
    view.extras.push(life);
    // Trees, shrubs and ferns of a scene that has them (the lagoon), placed on its ground.
    const flora = await Flora.create(view, world, quality.flora);
    if (flora) {
      view.scene.add(flora.group);
      view.extras.push(flora);
    }
    // The campfire, its wood and the small lights of the night, where the scene has a mood.
    const camp = await Camp.create(view, world);
    const physics = await Physics.create(device, world);
    for (const p of placed) {
      const fixed = p.placement.fixed ?? false;
      // Fixed rocks keep their exact surface, so feet and balls meet what is drawn. God mode takes them all the same,
      // every stone and boulder; the wood of the campfire and the bench stays where it lies.
      const loosens = fixed && p.placement.kind !== 'wood';
      physics.addBody({ kind: p.placement.kind === 'shell' ? 'shell' : 'rock', points: p.asset.hull, matrix: p.body.matrix, body: p.body, fixed, loosens, surface: fixed ? surfaceOf(p.asset.low) : undefined });
    }
    // Trunks by the beach and the campfire's wood stop the visitor and what is thrown.
    for (const t of [...(world.scene.authored ? [] : (flora?.trunks() ?? [])), ...(camp?.obstacles ?? [])]) physics.addObstacle(t.a, t.b, t.radius);
    // Send each entry straight to the spray and water pools, outside the smaller physics event budgets.
    const islandStructureInfo = await loadIslandStructures(view, world, physics, assets);
    if(world.scene.authored){ const gulls=createIslandGulls(view,world);view.scene.add(gulls.mesh);view.extras.push(gulls); }
    physics.events.stoneSplashes = false;
    // Everything the hands can bring into the world later exists now, so that view.compile() below compiles it:
    // the beach ball, the balls of sand and the bucket. Made at the first use instead, each one compiled its
    // pipelines synchronously in that frame (the bucket stopped the picture for 0.2 to 0.5 s).
    beachBalls(view, world, physics);
    sandBalls(view, physics);
    const pail = new Pail(view, device);
    const orbs = new OrbLook(view);
    // The stones of the spawn menu: their shapes and the sets that draw them (src/app/spawn.ts).
    const spawner = Spawner.prepare(world, view, physics, assets, placed);
    progress(0.6, 'shaders');
    const app = new App(gpu, view, world, physics, placed, spawner, canvas, settings, name, options);
    app.islandStructureInfo = islandStructureInfo;
    if(world.scene.authored){
      const lighting=view.roomLighting=new RoomLighting(view);
      app.room=await mountRoom({scene:view.scene,renderer:view.renderer,assetBase:'./room34/',sun:lighting.sun,camera:view.camera,enableStudioProbe:false} as any);
      app.house=await mountHouseExterior(view.scene,lighting);
      app.beachGuideSign=new BeachGuideSign(view,physics);
      app.beachShovel=new BeachShovel(view,physics);
      app.roomPhysics=installRoomPhysics(physics,app.room.model,app.room.collisionDef,roomMatrixFromLayout(world.scene.authored.layout));
      app.roomGuide=new RoomGuide(app.roomPhysics,physics);
      app.roomMotion=installRoomMotion(app.room.model,app.roomPhysics,{onVisualState:(state,phase,dt)=>app.room!.setRoomState(state,phase,dt),onMoved:()=>view.post.cut()});
      if('studio' in window){const {installStudio}=await import('../studio/island.ts');app.studio=await installStudio(app,app.room,app.roomMotion);}
      const shadows=view.roomShadows=new RoomShadowRig(world.pool);
      shadows.mount(app.room.model,'room34');shadows.mount(app.house.root,'exterior');
      view.roomVisibility=new RoomVisibility(app.room.model,()=>app.roomMotion!.phase.Door);
      app.room.update({dt:0,time:world.time,sunDirection:view.sky.key.direction,sunIlluminance:view.sky.key.illuminance,skyIlluminance:view.sky.ambient.horizontal,camera:view.camera},undefined);
    }
    if(world.scene.authored){
      app.islandProbe=new IslandWaterProbe(world,view,()=>app.terrainEpoch);
      app.swimmerWater=new SwimmerWaterCache(points=>app.islandProbe!.sample(points) as Promise<WaterProbePacket>);
      physics.setSwimmerWater(app.swimmerWater);
      app.marineLights=new MarineLights(app);app.boat=new BoatSystem(app,app.islandProbe,()=>app.terrainEpoch);
      app.fishing=new FishingSystem(app);
    }
    app.flora = flora;
    app.camp = camp;
    app.pail = pail;
    app.orbs = orbs;
    // Every pipeline compiled on the side before the first frame: the materials of three.js and what the parts
    // above asked for since.
    await Promise.all([view.compile(), hold.release()]);
    alive();
    app.world.advance(0.1);
    app.view.render(1 / 60);
    await device.queue.onSubmittedWorkDone();
    alive();
    if(app.room){
      const probeStart=performance.now();
      try{
        // One actual reflection-only snapshot of the source room meshes, using this same WebGPURenderer.
        // Do it during loading, never block the player's movement when changing view or weather.
        const {texture,...capture}=await app.room.captureRoomProbe({localPosition:[.80,1.18,-2.10],size:128,intensity:.92});
        await device.queue.onSubmittedWorkDone();
        const optics17=await mountOptics17(app.room,view,texture,()=>app.studio?.pc.active===true);
        view.roomOptics17=optics17;
        app.roomProbe={mode:'actual room PMREM and stage17 optics',ms:performance.now()-probeStart,capture:{...capture,optics:optics17.snapshot()}};
        await view.compile();
      }catch(e){
        console.warn('[room06] actual room reflection capture failed',e);
        app.roomProbe={mode:'fallback studio static PMREM',ms:performance.now()-probeStart,error:String(e)};
        await app.room.buildStudioProbe();
        await device.queue.onSubmittedWorkDone();
        await view.compile();
      }
    }
    progress(0.8, 'waves');
    // The edits of the sand run a kernel of their own (sand.touch) that a world nobody has touched never dispatches,
    // and its first dispatch costs the GPU about a frame. An edit outside the domain runs it once, here,
    // and changes nothing: the first footprint or ball of sand of the visitor then costs no more than any other.
    world.sand.mound({ x: 0, z: -DOMAIN, radius: 0.05, volume: 0 });
    // Long enough for the first waves to cross the bay, so the beach is alive in the first picture. A slow graphics
    // card stops earlier rather than keep the visitor waiting: the waves then come in while they look.
    const warming = performance.now();
    for (let i = 0; i < WARM_UP / 2 && performance.now() - warming < WARM_UP_BUDGET; i++) {
      app.world.advance(2);
      await device.queue.onSubmittedWorkDone();
      alive();
      progress(0.8 + (0.2 * (i + 1)) / (WARM_UP / 2), 'waves');
    }
    // world.advance() runs no physics: the loose stones still lie where they were put and find their rest now.
    await physics.settle(1.2);
    // Loaded: a pipeline still compiled synchronously from here on is a hitch in play, and is named in the console.
    reportLateCompiles(device);
    return app;
  }

  /** `scenery`: the stones as placed, with the instances that draw them; `spawner`: the stones of the spawn menu. */
  private constructor(readonly gpu: Gpu, readonly view: View, readonly world: World, readonly physics: Physics, readonly scenery: Placed[],
    private readonly spawner: Spawner, readonly canvas: HTMLCanvasElement, settings: Settings, readonly quality: QualityName, options: AppOptions) {
    this.settings = settings;
    this.surf = new SurfSense(gpu.device);
    this.profiler = gpu.timestamps || options.profile ? new Profiler(gpu.device, gpu.timestamps) : undefined;
    // The adaptive resolution judges raw GPU times per frame: one inflated frame stays one sample.
    if (this.profiler && gpu.timestamps) this.profiler.onFrame = (ms) => this.governor.measure(ms);
    view.camera.position.set(...world.scene.view.eye);
    view.camera.lookAt(...world.scene.view.target);
    this.fit();
    addEventListener('resize', () => this.fit());
    // Low cumulus where the place raises them (Scene.mood.cumulus).
    view.sky.update({ cumulus: world.scene.mood?.cumulus ?? (world.scene.authored ? settings.get('cumulus') : 0) });
    settings.on('*', (key) => this.apply(key), true);
    this.photoMode = new PhotoMode({
      view, canvas, settings, device: gpu.device, quality, ground: (x, z) => physics.sample(x, z),
      simulate: (seconds) => this.simulate(seconds), settle: () => physics.probes.settled(2), relief: () => this.relief(),
    });
  }

  private fit(): void {
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    // A new size clears the canvas: a resting picture has to be drawn again.
    this.redraw();
  }

  private apply(key: SettingKey): void {
    if(this.deviceFailed)return;
    const { settings: s, view, world } = this;
    switch (key) {
      case 'time': { const p = sunAt(s.get('time')); const m = moonAt(s.get('time')); this.setSun(p.elevation, p.azimuth, m.elevation, m.azimuth); break; }
      case 'haze': view.sky.update({ haze: s.get('haze') }); break;
      case 'clouds': view.sky.update({ clouds: s.get('clouds') }); break;
      case 'cumulus': if(world.scene.authored)view.sky.update({cumulus:s.get('cumulus')}); break;
      case 'exposure': view.post.ev = s.get('exposure'); break;
      case 'swellHeight': case 'swellPeriod': case 'swellAngle':
        world.swell.set({ height: s.get('swellHeight'), period: s.get('swellPeriod'), direction: Math.PI / 2 + (s.get('swellAngle') * Math.PI) / 180 });
        break;
      case 'wind': case 'windAngle': {
        const a = (s.get('windAngle') * Math.PI) / 180;
        world.waves.setWind({ speed: Math.max(0.5, s.get('wind')), direction: a });
        // Where the air goes, as for the waves: (cos a, sin a).
        this.wind[0] = this.physics.engine.wind.x = s.get('wind') * Math.cos(a);
        this.wind[1] = this.physics.engine.wind.z = s.get('wind') * Math.sin(a);
        break;
      }
      case 'tide': world.water.seaLevel = world.sand.seaLevel = s.get('tide'); break;
      case 'seaStyle': view.bottleSeaSurface = s.get('seaStyle') === 'bottle'; break;
      case 'clarity':
        view.look.scattering = 0.30 * Math.pow(1 - s.get('clarity'), 1.4) + 0.012;
        view.under.optics = waterOptics(s.get('tint') as WaterTint, s.get('clarity'));
        break;
      case 'tint':
        Object.assign(view.look, WATERS[s.get('tint')] ?? WATERS.lagoon);
        view.under.optics = waterOptics(s.get('tint') as WaterTint, s.get('clarity'));
        break;
      case 'foam': world.water.foamGain = s.get('foam'); break;
      case 'god': this.physics.god = s.get('god'); break;
      case 'caustics': view.look.caustics = view.under.causticGain = s.get('caustics'); break;
      case 'volume': this.audio?.setVolume(s.get('volume')); break;
      case 'sound': this.audio?.setMuted(!s.get('sound')); break;
      // While the controls drive the camera they ease to the new field of view themselves.
      case 'fov': if (!this.driving) view.camera.fov = s.get('fov'); break;
      case 'bloom': view.post.bloom = 0.06 * s.get('bloom'); break;
      case 'sharpen': view.post.sharpen = s.get('sharpen'); break;
      case 'fpsTarget': this.governor.target = this.pacer.target = s.get('fpsTarget') === 'display' ? 0 : Number(s.get('fpsTarget')); break;
      case 'resolution': case 'dynamicResolution':
        this.governor.enabled = s.get('dynamicResolution');
        view.scale = QUALITY[this.quality].scale * s.get('resolution') * this.governor.factor;
        break;
      // timelapse runs in update(); sensitivity, invertY and sway are read by the controls every frame;
      // quality is chosen while loading; stats is shown by the interface.
      default:
    }
  }

  /**
   * Lets the beach be heard through `audio`: the surf around the camera, the wind, the water at the
   * ears and the knocks and splashes of the physics. main.ts creates the engine and unlocks it on
   * the first gesture; until then nothing plays. The engine itself goes quiet while the tab is hidden.
   */
  hear(audio: AudioEngine): void {
    this.audio = audio;
    const ears = (this.ears = new AudioBridge(audio));
    const origin = this.world.sand.origin;
    // Height and distance to the mean shoreline, for how far the ears are from the water.
    void downloadFloats(this.gpu.device, origin, 2).then((texels) => { ears.shore = new ShoreMap(texels, origin.width); });
    this.apply('volume');
    this.apply('sound');
  }

  /**
   * Gives the camera to the visitor: walking, swimming, looking, the hands and their tools. The visitor
   * starts exactly in the current picture.
   */
  drive(options: DriveOptions = {}): Controls {
    if (this.controls) return this.controls;
    const { world, view, physics, canvas, settings } = this;
    this.drawnCursor = options.cursor !== false;
    const pail = this.pail ?? new Pail(view, this.gpu.device);
    this.pail = pail;
    const orbs = this.orbs ?? new OrbLook(view);
    this.orbs = orbs;
    // This capture listener must precede Controls.Keyboard. A consumed E/Q/keycap never also reaches Swash.
    if(this.roomPhysics)this.installRoomInput();
    this.controls = new Controls({
      element: canvas, camera: view.camera, world: physics, settings, throwLimit: (mass) => physics.throwLimit(mass), cursor: this.drawnCursor, ego: options.ego,
      events: {
        undoSpawn: () => { this.undoSpawn(); },
        ...options.events,
        brush: (b) => { if(this.allowsShoreTool(b.x,b.z,b.radius))world.sand.brush(b); },
        stamp: (s) => { if(this.allowsShoreTool(s.x,s.z,s.size/2))world.sand.stamp(s); },
        lump: (l) => { if(this.allowsShoreTool(l.x,l.z,l.radius))world.sand.lump(l); },
        waterImpulse: (i) => { if(this.allowsShoreTool(i.x,i.z,i.radius))world.water.addImpulse(i); },
        spray: (b) => view.spray.burst(b),
        audio: (e) => this.audio?.trigger(e),
        cut: () => { view.post.cut(); view.under.cut(); },
        waterSource: (s) => { if(this.allowsShoreTool(s.x,s.z,s.radius))world.water.addSource(s); },
        waterTaken: () => world.water.taken,
        waterSteps: () => world.water.stepsRun,
        pail: (p) => pail.show(p),
        waterDrawn: () => world.water.drawn,
        orbs: (poses) => orbs.show(poses, world.time),
      },
    });
    if(this.roomPhysics){
      const c=view.camera.position;
      this.controls.roomWalker.setRoomStance(this.roomPhysics.isInterior(c.x,c.y,c.z));
      this.syncRoomScope();
    }
    this.pin(true);
    if(this.boat)this.controls.boatMove=(...args)=>this.boat!.move(...args);
    this.pinned = options.pinned ?? false;
    // Real input lets a held camera go: a key of the controls, a press, the wheel, or the mouse moving over the picture.
    const bound = new Set(INPUT_MAP.flatMap((entry) => entry.keys));
    const wake = (): void => { if (this.pinned) this.woken = true; };
    canvas.addEventListener('pointerdown', wake);
    canvas.addEventListener('wheel', wake, { passive: true });
    canvas.addEventListener('pointermove', (e) => { if (e.movementX || e.movementY) wake(); });
    addEventListener('keydown', (e) => { if (!e.repeat && bound.has(e.code)) wake(); });
    return this.controls;
  }

  /** The controls move the camera in this frame. */
  get driving(): boolean { return this.controls !== null && !this.pinned; }

  /**
   * Holds the camera exactly where it is, for debug.look and captures: the controls stand still at that
   * spot (on foot, swimming, diving or in flight, whatever fits there) and take over from it with the
   * first real input. `false` hands the camera to the controls at once.
   */
  pin(on = true): void {
    const { controls } = this;
    this.woken = false;
    this.pinned = on;
    if (!controls || !on) return;
    const camera = this.view.camera;
    const position = camera.position.clone(), quaternion = camera.quaternion.clone(), fov = camera.fov;
    controls.applyView(this.standpoint(), { duration: 0 });
    // The controls put the eyes over the averaged ground, a few millimetres off; the picture stays as it was set.
    camera.position.copy(position);
    camera.quaternion.copy(quaternion);
    camera.fov = fov;
  }

  /** The camera as a place for the visitor: on foot within eye height of the ground, a diver under water, else in flight. */
  private standpoint(): SavedView {
    const camera = this.view.camera;
    const { x, y, z } = camera.position;
    // Same angles as the controls count them: yaw 0 looks towards -Z, pitch up is positive.
    const e = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    const g = this.physics.sample(x, z);
    let support=g.sand;
    if (this.world.scene.authored) { const hit=this.physics.pickBody({x,y,z},{x:0,y:-1,z:0},4); if(hit&&hit.mass>3)support=Math.max(support,hit.point.y); }
    const over = y - support;
    let mode: Mode = 'fly';
    if (g.depth > 0 && y < g.level - 0.05) mode = 'dive';
    else if (over >= LOWEST && over <= EYE_HEIGHT + 0.05 && g.depth < 1.1) mode = 'walk';
    return { position: [x, y, z], yaw: e.y, pitch: e.x, fov: camera.fov, mode, stance: Math.min(EYE_HEIGHT, Math.max(LOWEST, over)) };
  }

  /** What the spawn menu offers: stones from a pebble to a boulder, with their weight. */
  get spawns(): SpawnItem[] { return this.spawner.items; }

  /**
   * Drops a stone of the spawn menu (src/app/spawn.ts) in front of the camera: where the view meets the ground when
   * that is near, otherwise a little ahead. Returns its body number, -1 for an unknown kind.
   */
  spawn(id: string): number {
    if(this.deviceFailed)return -1;
    if(this.marineScope||(this.boat&&this.boat.mode!=='shore'))return -1;
    const camera = this.view.camera;
    return this.spawner.spawn(id, camera.position, camera.getWorldDirection(this.forward));
  }

  /** Takes the stone spawned last away again; false when there is none. */
  undoSpawn(): boolean { return this.spawner.undo(); }

  /** Spawned stones that are still there. */
  get spawned(): number { return this.spawner.count; }

  /** Sand, stones and balls back to the beginning, spawned stones gone; the sea keeps running and the visitor stays. */
  reset(): void {
    if(this.deviceFailed)return;
    this.controls?.orb.clear();
    this.spawner.clear();
    this.physics.reset();
    this.scheduleBeachTools(true);
    // Also lets the stones lie down again without pushing up a rim.
    this.world.sand.reset();
    if(this.world.scene.authored){
      this.terrainEpoch++;this.world.water.reset();this.world.water.swellGain=0;
      const e=this.gpu.device.createCommandEncoder({label:'authored terrain reset water at same bed'});
      this.world.pool.flush();this.world.solids.encode(e);this.world.water.step(e,0.0001);this.gpu.device.queue.submit([e.finish()]);
    }
    this.view.spray.clear();
    this.updateSwimmerWater();
  }

  /** The picture as shown, as PNG, without the interface. In the photo mode the camera takes it. */
  photo(): Promise<Blob | null> {
    if(this.deviceFailed)return Promise.resolve(null);
    if (this.photoMode.active) return this.photoMode.capture();
    // Drawn once more and read in the same task, whatever the browser keeps of the last frame.
    this.view.render(1e-4);
    return new Promise((done) => this.canvas.toBlob(done, 'image/png'));
  }

  /** Degrees above the horizon, and angle in the xz plane (0 = +X, 90 = +Z). */
  setSun(elevation: number, azimuth: number, moonElevation = -30, moonAzimuth = 300): void {
    const rad = Math.PI / 180;
    this.view.sky.update({ sunElevation: elevation * rad, sunAzimuth: azimuth * rad, moonElevation: moonElevation * rad, moonAzimuth: moonAzimuth * rad });
  }

  /**
   * Runs the loop. The browser calls it at every refresh of the display; the pacer (pacer.ts) lets a frame through
   * only when the target frame rate allows one, so a 240 Hz display draws 60 frames a second when 60 are set. The
   * refreshes in between, at which nothing was drawn, tell the adaptive resolution what the display can show.
   * While the app rests (rest()), nothing is simulated or drawn, except a frame that redraw() asks for.
   */
  start(): void {
    if(this.deviceFailed||this.loopStarted)return;
    this.loopStarted=true;
    let skipped = false, call = -Infinity;
    const tick = (now: number): void => {
      if(this.deviceFailed){this.frameRequest=0;return;}
      this.frameRequest=requestAnimationFrame(tick);
      if (skipped) this.governor.refreshed(now - call);
      skipped = false;
      call = now;
      if(this.worldIoHold||this.worldSaves?.panel){this.last=now;this.pacer.reset();return;}
      if (this.resting) {
        this.last = now;
        this.pacer.reset();
        if (this.redraws > 0 && !this.photoMode.busy) { this.redraws--; this.view.render(1e-4); }
        return;
      }
      // While a photo is taken it draws its own frames.
      if (this.frozen || this.photoMode.busy) { this.last = now; return; }
      if (!this.pacer.due(now)) { skipped = true; return; }
      const interval = now - this.last;
      this.last = now;
      if (interval <= 0) return;
      // Near the exterior of the SWE patch, wait for the one real water/bed batch if
      // the GPU queue is temporarily behind. No second clock, guessed wave, new render
      // submission or player integration is advanced while waiting. Never catch up
      // with a position jump. Ordinary high-performance frames never take this branch.
      if(!this.paused&&!this.photoMode.active&&this.boat&&!this.boat.frameReady(Math.min(.05,interval/1000)))return;
      if(this.boat?.mode!=='helm'&&this.boat?.mode!=='deck'&&!this.swimmerFrameReady(Math.min(.05,interval/1000),interval))return;
      // After a hitch or a hidden tab the world simply continues where it was.
      const cpu = this.update(Math.min(0.05, interval / 1000));
      if (this.governor.update(interval, cpu)) this.apply('resolution');
    };
    this.frameRequest=requestAnimationFrame((now) => { if(this.deviceFailed){this.frameRequest=0;return;}this.last = now;this.frameRequest=requestAnimationFrame(tick); });
  }

  /**
   * Rests, for the pause menu: the world stands still, nothing is drawn and the sound fades out; the picture on
   * the screen stays as it was, without the cursor of the hands. With `false` it goes on where it stopped.
   */
  rest(on: boolean): void {
    if (on === this.resting) return;
    if (on) {
      // The controls see that something else has the input, and the cursor of the hands leaves at once.
      this.move(0);
      this.controls?.hideCursor();
      this.resting = true;
      void this.audio?.suspend();
    } else {
      this.resting = false;
      this.redraws = 0;
      if (!this.paused) void this.audio?.resume();
    }
  }

  /** A lost WebGPU device is not a resumable pause. Preserve disk checkpoints and stop submitting frames. */
  haltAfterDeviceLoss(): void {
    if(this.deviceFailed)return;
    this.deviceFailed=true;this.loopStarted=false;
    if(this.frameRequest)cancelAnimationFrame(this.frameRequest);
    this.frameRequest=0;this.frozen=true;this.resting=true;this.paused=true;this.redraws=0;
    if(this.controls)this.controls.paused=true;
    if(this.worldSaves){this.worldSaves.cancel();this.worldSaves.compromised=true;}
    try{this.studio?.music.stop()}catch{/* emergency stop cannot prevent reporting the device failure */}
    try{(window as any).pc?.send('close')}catch{/* no native guest in browser build */}
    try{document.querySelector('#pc')?.setAttribute('hidden','');document.querySelector('#r188-pc-shield')?.setAttribute('hidden','')}catch{}
    if(document.pointerLockElement)void document.exitPointerLock();
    void this.audio?.suspend().catch(()=>{});
  }
  get rests(): boolean { return this.resting; }

  /** Draws the frozen picture again while resting, for example after the window changed its size. */
  redraw(): void { if (this.resting) this.redraws = Math.max(this.redraws, 2); }

  /** Smoothed GPU milliseconds per frame, if the device can measure it. */
  get gpuTime(): number | undefined {
    const ms = this.profiler?.ms;
    if (!ms?.size) return undefined;
    let sum = 0;
    for (const v of ms.values()) sum += v;
    return sum;
  }

  /** The GPU time split into the simulation (SIMULATION_PASSES) and the picture (all other passes), smoothed ms. */
  get gpuSplit(): { simulation: number; picture: number } | undefined {
    const ms = this.profiler?.ms;
    if (!ms?.size) return undefined;
    let simulation = 0, picture = 0;
    for (const [label, v] of ms) {
      if (SIMULATION_PASSES.has(label)) simulation += v;
      else picture += v;
    }
    return { simulation, picture };
  }

  /** One frame: the visitor, the world and the picture. Returns the main thread's milliseconds for it. */
  private update(dt: number): number {
    if(this.deviceFailed)return 0;
    const t = performance.now();
    this.onFrame?.(dt);
    this.updateSwimmerWater();
    this.deployBeachTools();
    this.updateRoomMotion(dt);
    if(!this.paused&&!this.photoMode.active)this.boat?.tick(dt);
    // The visitor first: the physics has to know what the hands do in this frame.
    this.move(dt);
    this.studio?.tick(dt);
    this.syncRoomScope();
    this.syncMarineScope();
    this.beachGuideSign?.update(dt);
    this.beachShovel?.update(this.controls,this.shovelShoreContext(),dt);
    this.fishing?.tick(this.paused?0:dt);
    this.updateRoomPrompt(dt);
    // The photo mode keeps its own time: standing still, slow, or one frame at a time.
    const step = this.photoMode.active ? this.photoMode.update(dt) : dt;
    if (!this.paused && step > 0) {
      this.passTime(step);
      if(this.photoMode.active)this.boat?.tick(step);
      this.simulate(step);
    } else if (this.photoMode.active) this.relief();
    this.view.sky.update({ time: this.world.time });
    const windowLight=(this.room as any)?.lightMix?.windowDirect?.();
    if(windowLight)this.view.roomLighting?.setWindowLight(windowLight.weight,windowLight.rgbMultiplier);
    this.view.roomLighting?.setDoorAngle(this.roomMotion?.door.rotation.y??0);
    this.room?.update({dt:step,time:this.world.time,sunDirection:this.view.sky.key.direction,sunIlluminance:this.view.sky.key.illuminance,cloudDirect:this.view.cloudShadow.roomT,skyIlluminance:this.view.sky.ambient.horizontal,camera:this.view.camera},undefined);
    this.lightCamp(step);
    this.listen(dt, step);this.marineLights?.update();
    this.view.render(dt, this.profiler, step);
    this.frames++;
    const cpu = performance.now() - t;
    this.frameCpu += (cpu - this.frameCpu) * 0.05;
    return cpu;
  }

  /** Original room actions within this same controller and frame; leave outdoor stone controls intact. */
  private visitorInRoom(){
    const w=this.controls?.roomWalker,p=this.view.camera.position;
    if(!w)return {x:p.x,y:p.y-1.56,z:p.z,height:1.78,radius:.16};
    return {x:w.eye.x,y:w.support,z:w.eye.z,height:w.visitorHeight,radius:.16};
  }
  private insideRoom():boolean{
    const p=this.controls?.roomWalker.eye??this.view.camera.position;
    return !!this.roomPhysics?.isInterior(p.x,p.y,p.z);
  }
  private inputBlocked():boolean{return this.deviceFailed||!!(this.worldIoHold||this.worldSaves?.panel||this.studio?.pc.active||this.photoMode.active||this.lock?.()||this.roomPanelOpen||this.fishing?.journalOpen)}
  /** Context gating keeps the original hand-tool scope and all room/marine/rod actions. */
  private shovelShoreContext():boolean{
    const c=this.controls;return !!c&&c.roomWalker.mode==='walk'&&!this.insideRoom()&&!this.marineScope&&this.boat?.mode==='shore'&&!this.fishing?.rod.equipped&&!this.photoMode.active;
  }
  private canUseBeachShovel():boolean{
    const c=this.controls;return !!this.beachShovel&&!!c&&c.enabled&&!c.paused&&c.state.carrying===null&&!this.paused&&!this.inputBlocked()&&this.shovelShoreContext();
  }
  private shovelPointer(e:PointerEvent):[number,number]{
    if(this.controls?.captured)return [0,0];
    const r=this.canvas.getBoundingClientRect();
    return [((e.clientX-r.left)/Math.max(1,r.width))*2-1,1-((e.clientY-r.top)/Math.max(1,r.height))*2];
  }
  private beachTarget(px=0,py=0):'shovel'|'ball'|'bucket'|null{
    if(!this.canUseBeachShovel()||!this.controls||!this.beachShovel||this.controls.beachHeld())return null;
    return this.beachShovel.canPick(this.controls,true,this.view.camera,px,py)?'shovel':this.controls.beachFocus(px,py);
  }
  private useBeachTarget(kind:'key'|'click',px=0,py=0,expected?:'shovel'|'ball'|'bucket'):boolean{
    if(!this.canUseBeachShovel()||!this.controls)return false;
    // E first returns a held shovel; click is never an implicit return.
    if(!expected&&kind==='key'&&this.beachShovel?.snapshot().held)return this.useBeachShovel(kind,px,py);
    const target=this.beachTarget(px,py);if(!target||(expected&&target!==expected))return false;
    if(target==='shovel')return this.useBeachShovel(kind,px,py);
    if(!this.controls.takeBeach(target,px,py))return false;
    this.woken=true;this.roomPromptAt=0;this.announceRoom(target==='ball'?tr("已拾取排球 | 左键/G 按住释放抛球","Beach ball picked up | Hold and release left click / G to throw"):tr("已拾取水桶 | 左键盛水/倒水 | G 放下","Bucket picked up | Left click to scoop/pour | G to set down"));return true;
  }
  private useBeachShovel(kind:'key'|'click',px=0,py=0):boolean{
    if(!this.canUseBeachShovel()||!this.controls||!this.beachShovel)return false;
    if(!this.beachShovel.act(this.controls,true,kind,this.view.camera,px,py))return false;
    this.woken=true;this.roomPromptAt=0;
    this.announceRoom(this.beachShovel.snapshot().held?tr("已拾起沙铲 · 左键挖沙，Alt+左键堆沙，E 归还","Shovel picked up · Left click to dig, Alt + left click to heap, E to return"):tr("沙铲已归还原沙滩位置","Shovel returned to its beach spot"));
    return true;
  }
  private announceRoom(text:string){this.roomNotice=text;this.roomNoticeFor=1.5;this.roomPromptAt=0}
  private roomAction(alt:boolean):boolean{
    const motion=this.roomMotion,room=this.room;if(!motion||!room||this.inputBlocked())return false;
    const camera=this.view.camera,inside=this.insideRoom();
    if(inside&&this.fishing&&this.controls){
      motion.focus(camera);
      if(isFishingBookHit(motion.studioHit)){
        if(!alt){this.fishing.showJournal(true);this.roomInputCount++;this.roomPromptAt=0;}
        return true;
      }
    }
    if(inside&&room.input?.prompt?.(camera)&&room.input.act(alt,camera)){
      this.roomInputCount++;this.roomPromptAt=0;return true
    }
    if(inside&&this.studio&&motion.focus(camera)==='Record'){this.studio.music.command(alt?'next':'toggle');this.roomInputCount++;return true}
    const hit=motion.act(camera,alt,this.visitorInRoom());
    if(hit.handled){this.roomInputCount++;if(hit.blocked)this.roomBlockedCount++;this.roomPromptAt=0;}
    return hit.handled;
  }
  private setRoomPanelOpen(on:boolean){
    if(on===this.roomPanelOpen)return;
    this.roomPanelOpen=on;this.roomPromptAt=0;
    if(on){if(this.roomGuide?.active&&this.controls)this.roomGuide.cancel(this.controls.roomWalker,'light-panel');if(this.controls)this.controls.paused=true;if(document.pointerLockElement)document.exitPointerLock();this.roomPrompt?.style.setProperty('display','none');}
    this.onRoomPanel?.(on);
  }
  private installRoomInput():void{
    const motion=this.roomMotion,room=this.room,rp=this.roomPhysics;if(!motion||!room||!rp)return;
    const node=document.createElement('div');node.id='room07-prompt';node.setAttribute('role','status');node.style.cssText='position:fixed;bottom:6%;left:50%;transform:translateX(-50%);max-width:80vw;z-index:8;pointer-events:none;background:rgba(16,22,26,.74);color:#f4f1e6;padding:7px 12px;border:1px solid #ffffff30;border-radius:6px;font:14px system-ui;display:none';document.body.append(node);this.roomPrompt=node;
    const aim=document.createElement('div');aim.id='room07-aim';aim.setAttribute('aria-hidden','true');aim.style.cssText='position:fixed;left:50%;top:50%;z-index:8;pointer-events:none;width:5px;height:5px;border-radius:50%;background:#fff;box-shadow:0 0 2px #000;transform:translate(-50%,-50%);display:none';document.body.append(aim);this.roomAim=aim;
    this.roomPanel=(room as any).mountLightControls?.(document.body,{onOpenChange:(on:boolean)=>this.setRoomPanelOpen(on)})??null;
    const stop=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation()};
    const closePanel=()=>{this.roomPanel?.show(false);this.setRoomPanelOpen(false)};
    const openPanel=()=>{if(this.roomPanel){this.setRoomPanelOpen(true);this.roomPanel.show(true)}};
    const panelKeys=new Set(['Escape','KeyM']);
    const textField=(e:KeyboardEvent)=>e.target instanceof Element&&!!e.target.closest('input,textarea,select,button,[contenteditable]');
    addEventListener('keydown',(e)=>{
      if(this.studio?.pc.active){
        // Capturing on the desktop's ancestors still permits input/edit shortcuts at their actual target.
        if(!(e.target instanceof Element&&e.target.closest('#pc'))){if(!e.ctrlKey)stop(e)}return
      }
      if(this.roomPanelOpen){if(!e.repeat&&panelKeys.has(e.code)){stop(e);closePanel()}return}
      if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||textField(e)||this.inputBlocked())return;
      const inside=this.insideRoom(),code=e.code;
      if(!inside&&this.marineLights&&!this.paused&&this.controls){
        if(code==='KeyO'&&this.boat&&this.boat.mode!=='shore'){stop(e);if(!e.repeat){this.marineLights.boatOn=!this.marineLights.boatOn;this.announceRoom(this.marineLights.boatOn?tr("船灯开启","Boat lights on"):tr("船灯关闭","Boat lights off"));this.woken=true}return}
        if(code==='KeyU'&&this.controls.roomWalker.mode==='dive'){stop(e);if(!e.repeat){this.marineLights.flashOn=!this.marineLights.flashOn;this.announceRoom(this.marineLights.flashOn?tr("潜水手电开启","Dive light on"):tr("潜水手电关闭","Dive light off"));this.woken=true}return}
      }
      if(!inside&&this.boat&&this.controls&&['KeyE','KeyQ','KeyH'].includes(code)){if(!e.repeat&&this.boat.action(code,this.controls)){stop(e);this.woken=true;this.roomPromptAt=0;return;}if(e.repeat&&this.boat.mode!=='shore'){stop(e);return;}}
      if(inside&&this.studio&&e.shiftKey&&code==='KeyM'){stop(e);if(!e.repeat)this.studio.music.open();return}
      if(inside&&this.studio&&e.shiftKey&&code==='KeyE'){const part=this.studioPart(true);if(part){stop(e);if(!e.repeat)this.studio.act(part,false);return}}
      if(inside&&['F9','F10','Digit0','Digit1','Digit2','Numpad0','Numpad1','Numpad2'].includes(code)){
        stop(e);if(!e.repeat){room.setVariant(code==='F9'||code==='Digit0'||code==='Digit1'||code==='Numpad0'||code==='Numpad1'?1:2);this.view.post.cut();this.announceRoom(tr("已切换房间配色 ","Room colour scheme ")+(code==='F9'||code==='Digit0'||code==='Digit1'||code==='Numpad0'||code==='Numpad1'?'1':'2'));this.roomInputCount++}return
      }
      if(this.roomGuide?.active&&['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyC','ControlLeft','ControlRight','Space','Escape','KeyE','KeyQ','KeyR','KeyF'].includes(code)&&this.controls){this.roomGuide.cancel(this.controls.roomWalker,'manual-key');this.roomPromptAt=0;}
      if(inside&&code==='KeyG'&&this.roomGuide&&this.controls){stop(e);if(!e.repeat){this.controls.prepareRoomGuide();this.woken=true;const g=this.roomGuide.request(this.controls.roomWalker,this.controls.state.carrying!==null);this.announceRoom(g.notice)}return}
      if(inside&&code==='KeyR'){stop(e);if(!e.repeat){const ok=motion.reset(this.visitorInRoom());if(ok)this.studio?.music.command('stop');this.announceRoom(ok?tr("已恢复房内家具与开关，不移动玩家","Room furniture and switches restored. Player position unchanged."):tr("请让出家具活动空间再恢复","Please clear the furniture’s movement area before resetting."));if(ok)this.roomInputCount++;this.view.post.cut()}return}
      if(inside&&code==='KeyF'&&this.controls){stop(e);if(!e.repeat){let target=this.world.scene.view.target;this.controls.faceRoomTarget({x:target[0],y:target[1],z:target[2]});this.woken=true}return}
      if(inside&&code==='KeyL'){stop(e);if(!e.repeat){this.roomDayPreset=(this.roomDayPreset+1)%3;this.settings.set('time',[12.44,18.2,23][this.roomDayPreset]);this.announceRoom([tr("白天","Day"),tr("黄昏","Dusk"),tr("夜间","Night")][this.roomDayPreset]+tr(" · 室内外共享时间"," · Shared indoor/outdoor time"))}return}
      if(inside&&code==='KeyM'&&this.roomPanel){stop(e);if(!e.repeat)openPanel();return}
      if(code==='KeyE'||code==='KeyQ'||(inside&&code==='Enter')){
        const handled=!e.repeat&&this.roomAction(code==='KeyQ');
        if(!inside&&!handled&&!e.repeat&&code==='KeyE'&&this.useBeachTarget('key')){stop(e);return;}
        if(inside||handled)stop(e);
        return
      }
      if(inside&&(/^(Digit|Numpad)[3-8]$/.test(code)||['KeyB','KeyZ','KeyF','Tab','KeyR','BracketLeft','BracketRight','Equal','Minus','Slash','NumpadAdd','NumpadSubtract'].includes(code))){
        // Shift-Tab and actual UI text fields retain normal navigation.
        if(code==='Tab'&&e.shiftKey)return;
        stop(e);if(!e.repeat&&/^(Digit|Numpad)[3-8]$/.test(code))this.announceRoom(tr("沙滩工具请到室外使用","Beach tools are for outdoor use."));return
      }
    },true);
    // First click in ego mode is solely a real capture request. A later short click acts, a drag only looks.
    // No mouse action can also invoke sand physics. Outside, retain the original pointer tools (E opens doors).
    let press:{id:number;button:number;x:number;y:number;travel:number;at:number}|null=null;
    let boatPress:{id:number;x:number;y:number;travel:number;at:number;key:string}|null=null;
    let shovelPress:{id:number;x:number;y:number;travel:number;at:number;target:'shovel'|'ball'|'bucket'}|null=null;
    this.canvas.addEventListener('wheel',(e)=>{if(!this.inputBlocked()&&this.studio&&this.studioPart(true)==='volume'){stop(e);this.studio.deck.act('volume',-Math.sign(e.deltaY))}},{capture:true,passive:false});
    this.canvas.addEventListener('pointerdown',(e)=>{
      if(!this.insideRoom()&&e.button===0&&!this.inputBlocked()&&!this.paused&&this.controls&&this.controls.enabled&&!this.controls.paused&&!this.fishing?.rod.equipped&&!(this.controls.ego&&!this.controls.captured)){
        const [x,y]=this.shovelPointer(e),key=this.boat?.pointerAction(this.controls,this.view.camera,x,y);
        if(key){boatPress={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0,at:performance.now(),key};stop(e);return;}
      }
      if(!this.insideRoom()&&e.button===0&&this.canUseBeachShovel()&&this.controls&&this.beachShovel&&!(this.controls.ego&&!this.controls.captured)){
        const [x,y]=this.shovelPointer(e);
        const target=this.beachTarget(x,y);if(target){
          shovelPress={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0,at:performance.now(),target};stop(e);return;
        }
      }
      if(!this.insideRoom()||this.inputBlocked()||(this.controls?.ego&&!this.controls.captured))return;
      if(e.button!==0&&e.button!==2)return;
      if(!this.controls?.captured){
        if(e.button===2)return;
        if(!room.input?.prompt?.(this.view.camera)&&!motion.focus(this.view.camera)&&!isFishingBookHit(motion.studioHit)&&!this.studioPart())return;
      }
      press={id:e.pointerId,button:e.button,x:e.clientX,y:e.clientY,travel:0,at:performance.now()};stop(e);
    },true);
    this.canvas.addEventListener('pointermove',(e)=>{
      if(boatPress?.id===e.pointerId)boatPress.travel+=Math.hypot(e.movementX||e.clientX-boatPress.x,e.movementY||e.clientY-boatPress.y);
      if(shovelPress?.id===e.pointerId)shovelPress.travel+=Math.hypot(e.movementX||e.clientX-shovelPress.x,e.movementY||e.clientY-shovelPress.y);
      if(press?.id===e.pointerId)press.travel+=Math.hypot(e.movementX||e.clientX-press.x,e.movementY||e.clientY-press.y);
    },true);
    this.canvas.addEventListener('pointerup',(e)=>{
      if(boatPress?.id===e.pointerId&&e.button===0){
        const saved=boatPress;boatPress=null;stop(e);
        if(saved.travel<9&&performance.now()-saved.at<700&&!this.insideRoom()&&!this.inputBlocked()&&!this.paused&&this.controls&&this.controls.enabled&&!this.controls.paused&&!this.fishing?.rod.equipped){
          const [x,y]=this.shovelPointer(e),key=this.boat?.pointerAction(this.controls,this.view.camera,x,y);
          if(key===saved.key&&this.boat?.action(key,this.controls)){this.woken=true;this.roomPromptAt=0;}}
        return;
      }
      if(shovelPress?.id===e.pointerId&&e.button===0){
        const saved=shovelPress;shovelPress=null;stop(e);
        if(saved.travel<9&&performance.now()-saved.at<700){const [x,y]=this.shovelPointer(e);this.useBeachTarget('click',x,y,saved.target);}
        return;
      }
      if(press?.id!==e.pointerId||press.button!==e.button)return;
      const saved=press;press=null;stop(e);
      if(this.insideRoom()&&!this.inputBlocked()&&saved.travel<9&&performance.now()-saved.at<700){const part=this.studioPart(true);if(!part||!this.studio?.act(part,e.button===2))this.roomAction(e.button===2);}
    },true);
    const clearPress=()=>{press=null;shovelPress=null;boatPress=null};
    this.canvas.addEventListener('pointercancel',clearPress,true);
    addEventListener('blur',()=>{clearPress();if(this.roomGuide?.active&&this.controls)this.roomGuide.cancel(this.controls.roomWalker,'blur');if(document.pointerLockElement===this.canvas)document.exitPointerLock()});
    document.addEventListener('visibilitychange',()=>{if(document.hidden){clearPress();if(document.pointerLockElement===this.canvas)document.exitPointerLock()}});
    document.addEventListener('pointerlockchange',()=>{clearPress();if(!document.pointerLockElement&&this.roomGuide?.active&&this.controls)this.roomGuide.cancel(this.controls.roomWalker,'lock-lost')});
  }
  private syncRoomScope():void{
    if(!this.roomPhysics)return;
    const inside=this.insideRoom(),walker=this.controls?.roomWalker;
    walker?.setRoomStance(inside);
    if(inside!==this.roomScope){
      this.roomScope=inside;this.roomPromptAt=0;this.roomCrossings.push({frame:this.frames,time:this.world.time,inside,point:[this.view.camera.position.x,this.view.camera.position.y,this.view.camera.position.z]});
      if(this.roomCrossings.length>64)this.roomCrossings.shift();
    }
    this.controls?.setRoomScope(inside);
  }
  private updateRoomMotion(dt:number):void{
    if(!this.roomPhysics||!this.roomMotion)return;
    this.syncRoomScope();
    this.roomMotion.tick(dt,this.visitorInRoom(),this.view.camera);
  }
  private updateRoomPrompt(dt:number):void{
    if(!this.roomPrompt||!this.roomMotion)return;
    this.roomNoticeFor=Math.max(0,this.roomNoticeFor-dt);
    if(this.inputBlocked()){
      this.roomPrompt.style.display='none';if(this.roomAim)this.roomAim.style.display='none';return;
    }
    this.roomPromptAt-=dt;if(this.roomPromptAt>0)return;this.roomPromptAt=.10;
    const inside=this.insideRoom(),small=inside&&this.room?.input?.prompt?.(this.view.camera);
    let action=small?small.title+' · '+small.action:(this.marineScope?'':this.roomMotion.prompt());
    if(!inside){const boatPrompt=this.boat?.prompt(this.controls);if(this.controls?.roomWalker.mode==='dive'&&this.marineLights)action=tr("U 潜水手电 · ","U Dive light · ")+(this.marineLights.flashOn?tr("开","On"):tr("关","Off"));if(boatPrompt)action=boatPrompt+(this.boat?.mode!=='shore'?tr(" · O 船灯"," · O Boat lights"):'');else if(!action&&this.fishing?.canFish()&&!this.fishing.rod.equipped)action=tr("Y 鱼竿 · N 海钓图鉴","Y Fishing rod · N Field guide");}
    if(!inside&&this.canUseBeachShovel()&&this.controls&&this.roomMotion.hover!=='Door'&&!this.boat?.prompt(this.controls)){
      const shovel=this.beachShovel?.prompt(this.controls,this.view.camera);if(shovel)action=shovel;
      else {const target=this.controls.beachFocus();if(target)action=target==='ball'?tr("E / 左键 拾取排球","E / Left click: Pick up beach ball"):tr("E / 左键 拾取水桶","E / Left click: Pick up bucket");}
    }
    const part=this.studioPart();if(part)action=this.studio!.prompt(part);
    if(inside&&isFishingBookHit(this.roomMotion.studioHit))action=FISHING_BOOK_PROMPT();
    if(!inside&&!this.marineScope&&this.boat?.mode==='shore'&&!this.fishing?.rod.equipped&&this.controls&&!this.boat?.prompt(this.controls)){
      const held=this.controls.beachHeld();if(held==='ball')action=tr("排球 | 左键/G 按住再释放抛出","Beach ball | Hold and release left click / G to throw");else if(held==='bucket')action=tr("水桶 | 对水按住左键盛水 / 对沙按住倒水 | G 放下","Bucket | Hold left click over water to scoop / over sand to pour | G to set down");
    }
    const g=this.roomGuide,w=this.controls?.roomWalker;
    if(g?.active)action=g.notice;
    else if(!action&&inside&&g&&w&&[g.original[0],g.original.at(-1)!].some(p=>Math.hypot(p[0]-w.eye.x,p[1]-w.eye.z)<.42))action=tr("G：通过椅子与床之间的狭道","G: Walk through the narrow aisle between chair and bed");
    const text=this.roomNoticeFor>0?this.roomNotice:action;
    this.roomPrompt.textContent=text;this.roomPrompt.style.display=text?'block':'none';
    if(this.roomAim)this.roomAim.style.display=action?'block':'none';
  }

  /** Prime/poll the actual common GPU water field asynchronously; never wait inside the main frame. */
  prepareBoatSwim(x:number,z:number):boolean {
    const cache=this.swimmerWater;if(!cache)return false;
    const s=cache.sample(x,z);
    if(s?.fresh&&cache.permits(x,z)&&s.wet)return true;
    cache.update(x,z,this.world.time,this.terrainEpoch,undefined,true);return false;
  }
  private updateSwimmerWater():void{
    if(this.boat?.mode==='deck'&&this.boat.exitProbePending)return;
    if(!this.swimmerWater)return;
    if(this.boat?.mode==='helm')return;
    const w=this.controls?.roomWalker,p=this.driving&&w?w.eye:this.view.camera.position;
    this.swimmerWater.update(p.x,p.z,this.world.time,this.terrainEpoch,this.driving?w?.velocity:undefined);
  }

  /** Drain GPU backpressure instead of making the asynchronous .12s validity window impossible. */
  private swimmerFrameReady(dt:number,wallMs:number):boolean{
    const c=this.controls,w=c?.roomWalker,water=this.swimmerWater,g=this.swimmerGate;
    if(!water||!w||!this.driving||this.paused||this.inputBlocked()||Math.max(Math.abs(w.eye.x),Math.abs(w.eye.z))<32.4){g.active=false;g.currentMs=0;return true;}
    this.updateSwimmerWater();
    const s=water.sample(w.eye.x,w.eye.z);
    // The next frame can use real measured/limited prediction only inside its original
    // certified age and body-footprint cover. A late GPU must not make the world outrun its readback.
    if(s?.fresh&&water.permits(w.eye.x,w.eye.z)&&s.ageSec+Math.min(.02,dt)<=.12){g.active=false;g.currentMs=0;return true;}
    // In an invalid/rejected or previous-epoch packet the global time is intentionally
    // frozen, so bypass the simulation-time interval for retry. Cache enforces one in-flight request.
    water.update(w.eye.x,w.eye.z,this.world.time,this.terrainEpoch,w.velocity,true);
    g.frames++;g.wallMs+=wallMs;g.currentMs+=wallMs;g.longestMs=Math.max(g.currentMs,g.longestMs);g.active=true;
    return false;
  }

  /** Near-field sand and water only: never paint a far-bed pixel or a protected house foundation. */
  private allowsShoreTool(x:number,z:number,radius=0):boolean{
    return !this.roomPhysics?.isProtectedSand(x,z,radius)&&(!this.world.scene.authored||Math.max(Math.abs(x),Math.abs(z))+Math.max(0,radius)<=DOMAIN/2);
  }

  private syncMarineScope(notice=true):void{
    const c=this.controls;if(!c||!this.world.scene.authored)return;
    const w=c.roomWalker,p=w.eye,d=Math.max(Math.abs(p.x),Math.abs(p.z));
    // 33m is the full-strength SWE interior; the 33–36m rim is a conservative transition.
    const remote=this.marineScope?d>32.5:d>33.3;
    if(remote!==this.marineScope){this.marineScope=remote;c.setMarineScope(remote);if(notice&&this.driving&&!this.inputBlocked())this.announceRoom(remote?tr("进入外海 · C潜水 / 空格上浮；水沙工具留在近岸","Offshore · C to dive / Space to surface; sand and water tools stay near shore"):tr("已回到近岸 · 沙水工具可用","Back near shore · Sand and water tools available"));}
    const mode=c.state.mode;
    if(notice&&mode!==this.diveNoticeMode&&this.driving&&!this.inputBlocked()){if(mode==='swim')this.announceRoom(tr("游泳 · C潜水 / 空格上浮","Swimming · C to dive / Space to surface"));else if(mode==='dive')this.announceRoom(tr("潜水 · 按住C下潜 / 空格上浮","Diving · Hold C to descend / Space to surface"));}
    this.diveNoticeMode=mode;
    if(notice&&d>=152&&!this.diveEdgeNotice&&this.driving&&!this.inputBlocked()){this.announceRoom(tr("已到可探索海域边缘 · 转向岛屿即可返回","Exploration boundary reached · Turn back toward the island"));this.diveEdgeNotice=true;}
    if(d<149)this.diveEdgeNotice=false;
  }

  private move(dt: number): void {
    const { controls } = this;
    if (!controls) return;
    const locked = this.worldIoHold || !!this.worldSaves?.panel || (this.lock?.() ?? false) || this.photoMode.active || this.roomPanelOpen || !!this.studio?.pc.active || !!this.fishing?.journalOpen;
    if (locked !== controls.paused) controls.paused = locked;
    // A panel only pauses the hands: a stone in them stays there. The interface needs the system's cursor meanwhile,
    // and so does a mouse that ego controls have not captured yet: it shows where a click will take it. With the drawn
    // cursor turned off (the setting 'cursor') a free mouse keeps the system's, so it is never lost; a captured one has none.
    const shown = locked || (controls.ego && !controls.captured) || !this.settings.get('cursor');
    if (this.drawnCursor && shown !== this.systemCursor) {
      this.systemCursor = shown;
      this.canvas.style.cursor = shown ? '' : 'none';
    }
    if (this.studio?.pc.active) return; // Desktop owns camera; do not advance the visitor behind it.
    if (this.pinned) {
      if (!this.woken) return;
      this.pinned = this.woken = false;
    }
    this.syncMarineScope(false);
    this.roomGuide?.update(controls.roomWalker,dt,locked,controls.state.carrying!==null);
    controls.update(dt);
  }

  /** The time lapse moves the time of day: the settings carry it, so sun, panel and glass follow. */
  private passTime(dt: number): void {
    const rate = this.settings.get('timelapse');
    if (rate <= 0) { this.lapse = 0; return; }
    this.lapse += (rate / 60) * dt;
    // Fine enough for a smooth sun, and the settings are not written at every frame of a slow lapse.
    if (this.lapse < 0.002) return;
    this.settings.set('time', (this.settings.get('time') + this.lapse) % 24);
    this.lapse = 0;
  }

  /** The fire, the lights of the night and the warmth of the picture for the hour; `step` seconds of world time. */
  private lightCamp(step: number): void {
    const { camp, view } = this;
    if (!camp) return;
    const e = view.sky.params.sunElevation;
    camp.update(step, e);
    view.post.grade = camp.grade(e);
  }

  /** Once per frame after the camera has moved. `world`: seconds of world time in this frame. */
  /** One physical listener. PC's borrowed view is not a second visitor position.
   * Photo mode intentionally retains the actual photo camera listener. */
  private hearingPosition():Vec3 {
    if(!this.photoMode.active&&this.studio?.pc.active&&this.controls)return this.controls.roomWalker.eye;
    return this.view.camera.position;
  }
  private listen(dt: number, world = dt): void {
    const { ears, view } = this;
    const { camera, under } = view;
    // Spray of a wave breaking next to the head lands on the lens: a few bursts a second.
    if (!this.paused && world > 0 && under.state.depth > -0.8 && under.state.depth < 0.05) {
      let close = 0;
      for (const s of this.surf.sectors) if (s.distance < 4) close = Math.max(close, s.breaking);
      if (Math.random() < Math.min(1, 3 * close) * 4 * world) under.addSpray(Math.min(1, close));
    }
    if (!ears) return;
    const camp = this.camp?.sound;
    const head = {
      daylight: camp?.daylight, fauna: camp?.fauna, fire: camp?.fire,
      dt, position: this.hearingPosition(), forward: camera.getWorldDirection(this.forward), sectors: this.surf.sectors,
      roomAcoustics: this.world.scene.authored&&this.roomMotion?{
        doorRad:this.roomMotion.door.rotation.y,
        railM:this.roomMotion.rail.position.y,
        slatRad:this.roomMotion.slats[0].node.rotation.x,
      }:undefined,
      // The distant surf is as loud as the sea is high, and as near as the scene has it.
      swellHeight: this.settings.get('swellHeight') * this.world.scene.distantSurf, wind: this.settings.get('wind'), seaLevel: this.world.water.seaLevel,
      // The visitor's own head when the controls drive, the same measure that makes them dive and surface.
      // A held camera and the photo camera hear from 0.25 m below the surface as the water view measures it, waves included.
      submersion: this.driving && !this.photoMode.active ? this.controls!.state.submersion : smooth(under.state.depth / 0.25),
      paused: this.paused || world === 0,
    };
    ears.update(head);this.samplePose=head;this.boatSound.update(head,dt,head.paused,this.audio?.sampleBus()??null);this.fishing?.sound.update(head,!head.paused);
    this.roomFoley.update(head,!head.paused,this.audio?.sampleBus()??null,this.room?.model);
  }

  /** Air that a body drags into the water, seen when the camera is under water close by. */
  private bubbles(e: WaterEntry): void {
    const { under, camera } = this.view;
    const { position: p, velocity: v, radius: r } = e;
    if (!under.wet || e.depth < 0.15 || Math.hypot(p.x - camera.position.x, p.z - camera.position.z) > 12) return;
    const speed = Math.min(Math.hypot(v.x, v.y, v.z), 6);
    under.addBubbles({
      x: p.x, y: p.y - 0.5 * r, z: p.z, radius: Math.max(0.06, 1.2 * r), count: Math.round(Math.min(600, 60 + 900 * r * speed)),
      vx: 0.3 * v.x, vy: -Math.min(Math.abs(v.y), 4) * 0.4, vz: 0.3 * v.z, spread: 0.3,
    });
  }

  /** Water running off the stone in the hand, from its underside, for as long as it drips. */
  private drip(dt: number): void {
    const id = this.driving ? this.controls!.state.carrying : null;
    if (id === null) return;
    const b = this.physics.bodyState(id);
    if (b.drenched <= 0 || b.submerged > 0.02 || b.dry > 8) return;
    const { position: p, radius: r } = b;
    // A stone that was only half in the water has less to lose: the same law over a smaller wet area.
    const burst = dripBurst({ x: p.x, y: p.y - 0.6 * r, z: p.z }, b.velocity, r * Math.min(1, b.drenched) ** 0.625, b.dry, dt);
    if (burst) this.view.spray.burst(burst);
  }

  /** Physics, then water, sand and spray in one encoder, as src/physics/Physics.ts describes. */
  private simulate(dt: number): void {
    const { physics, world, view, profiler } = this;
    const { device } = this.gpu;
    const { spray } = view;
    physics.update(dt);
    const events = physics.events;
    for (const i of events.impulses) world.water.addImpulse(i);
    for (const b of events.sprays) spray.burst(b);
    for (const e of events.entries) {
      this.bubbles(e);
      // Balls make their own small splash in the physics.
      if (e.kind === 'ball') continue;
      const s = stoneSplash(e);
      spray.burst(s.burst);
      world.water.addImpulse(s.impulse);
    }
    this.drip(dt);
    // Knocks on sand and stone and the splashes of stones: their sound comes from the physics even though
    // the drops come from stoneSplash() above. The engine drops them while nothing is audible.
    if (this.audio) for (const e of events.impacts) this.audio.trigger(e);

    const camera = view.camera;
    camera.getWorldDirection(this.forward);
    // The fine sand relief follows the eye: where the hands are, when that is close, otherwise the feet.
    const s = this.driving && !this.photoMode.active ? this.controls!.state : null;
    if (s) {
      const near = s.hover.kind !== 'sky' && s.hover.distance < 6;
      world.sand.focus(near ? s.hover.point.x : s.position.x, near ? s.hover.point.z : s.position.z);
    } else {
      // A held camera: the ground under the view centre when it is close, otherwise below the camera.
      const ground = physics.pickGround(camera.position, this.forward, 4);
      world.sand.focus(ground ? ground.point.x : camera.position.x, ground ? ground.point.z : camera.position.z);
    }
    const enc = device.createCommandEncoder({ label: 'sim' });
    world.step(enc, dt, profiler);
    const done = physics.encode(enc, profiler);
    const after = spray.step(enc, dt, {
      water: world.water, sandHeight: world.sand.height.read, sandState: world.sand.state.read, solids: world.solids.texture,
      time: world.time, wind: this.wind, eye: camera.position, forward: camera.getWorldDirection(this.forward),
    }, profiler);
    const listen = this.surf.encode(enc, world.water.textures, this.hearingPosition());
    device.queue.submit([enc.finish()]);
    listen();
    done?.();
    after();
  }

  /**
   * The fine relief of the sand follows the camera of the photo mode also while time stands still: a step
   * of the sand that lasts no time moves its window and changes nothing else, since all its rates scale with
   * the step. Aimed as simulate() aims it for a held camera. One step per call; false once the window is there.
   */
  private relief(): boolean {
    const { world, physics, view } = this;
    const camera = view.camera;
    const ground = physics.pickGround(camera.position, camera.getWorldDirection(this.forward), 4);
    const x = ground ? ground.point.x : camera.position.x;
    const z = ground ? ground.point.z : camera.position.z;
    world.sand.focus(x, z);
    const w = world.sand.detail.window;
    if (Math.max(Math.abs(x - w[0]), Math.abs(z - w[1])) < RELIEF_SLACK) return false;
    const encoder = this.gpu.device.createCommandEncoder({ label: 'sand.relief' });
    world.pool.flush();
    world.sand.step(encoder, 0, { water: world.water.textures, solids: world.solids.texture, bodies: world.pool }, this.profiler);
    this.gpu.device.queue.submit([encoder.finish()]);
    return true;
  }

  /** Test hook: a new loose stone, `size` metres along its longest side, that looks like one of the beach. */
  private drop(at: Vec3, size: number, velocity?: Vec3): number {
    const loose = this.scenery.filter((p) => !p.placement.fixed && p.placement.kind !== 'shell');
    const misfit = (p: Placed): number => Math.abs(Math.log(p.placement.size / size));
    const like = loose.reduce((a, b) => (misfit(b) < misfit(a) ? b : a));
    const scale = size / like.asset.size;
    const n = this.dropped++;
    const turn = new Quaternion().setFromEuler(new Euler(0.4 + 0.7 * n, 2.3 * n, 0.3));
    const matrix = new Matrix4().compose(new Vector3(at.x, at.y, at.z), turn, new Vector3(scale, scale, scale));
    const body = this.world.pool.addBody(like.shape, matrix);
    like.set.add(body, [(0.37 * n) % 1, scale, size, 0]);
    const id = this.physics.addBody({ kind: 'rock', points: like.asset.hull, matrix, body });
    if (velocity && (velocity.x || velocity.y || velocity.z)) this.physics.moveBody(id, this.physics.bodyState(id).position, velocity);
    return id;
  }

  /**
   * Waits after a frame or a batch of steps that began at `since` (performance.now()): until the GPU has done it,
   * then so long that the frames come at most every `interval` ms and the card works at most TEST_DUTY of the time.
   */
  private async breathe(since: number, interval: number): Promise<void> {
    await this.gpu.device.queue.onSubmittedWorkDone();
    const busy = performance.now() - since;
    const wait = Math.max(interval - busy, busy * (1 / TEST_DUTY - 1));
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  }

  /**
   * Test access, see tools/shot.mjs. Under automation (navigator.webdriver) the page shows the bare
   * scene: no interface unless the address asks for it with ?ui, and the camera held at the start view
   * until real input or pin(false). look() holds it at the given view in the same way.
   *
   * Captures may share the machine with other work: advance() and play() are throttled (TEST_FPS frames a
   * second at most, the GPU busy TEST_DUTY of the time at most) and simulate exactly the same steps as
   * unthrottled, they just take longer in wall time. Both freeze the page's own loop: afterwards nothing moves or
   * draws until the next call, freeze(false) or a photo. For a picture: advance(s, 1) to fast-forward (it also lights
   * the campfire), look(), advance(0.02, 1), photo(). play() only where the visitor's frame matters (the physics
   * of thrown and carried things, spray, the lens under water), and briefly: every second of it is 60 drawn frames.
   */
  get debug(): Record<string, unknown> {
    const app = this;
    const device = app.gpu.device;
    return {
      app,
      /** The visitor's controls, null with ?still. */
      get controls() { return app.controls; },
      freeze: (on = true) => { app.frozen = on; },
      /**
       * Runs the simulation without drawing, in steps of 1/60 s and batches with rests between them; then the
       * sky's clock and the campfire follow the jump, and `frames` frames of the frozen world are drawn. The
       * plants take the state of the moment after the jump (Life.encode). Returns the world time.
       */
      advance: async (seconds: number, frames = 24) => {
        app.frozen = true;
        const batch = TEST_BATCH / 60;
        for (let left = seconds; left > 1e-6; left -= batch) {
          const since = performance.now();
          app.world.advance(Math.min(left, batch));
          await app.breathe(since, 0);
        }
        app.view.sky.update({ time: app.world.time });
        app.lightCamp(seconds);
        for (let i = 0; i < frames; i++) {
          const since = performance.now();
          app.view.render(1e-4, app.profiler);
          await app.breathe(since, 1000 / TEST_FPS);
        }
        await device.queue.onSubmittedWorkDone();
        return app.world.time;
      },
      /**
       * Runs simulation and drawing together, frame by frame as a visitor sees it: `seconds` of world time in
       * steps of `dt`, each one drawn. Throttled to TEST_FPS frames a second of wall time. Returns the world time.
       */
      play: async (seconds: number, dt = 1 / 60) => {
        app.frozen = true;
        for (let t = 0; t < seconds; t += dt) {
          const since = performance.now();
          app.update(dt);
          // As in a running page the GPU stays at most a few frames behind, and its answers reach the physics.
          await app.physics.probes.settled(2);
          await app.breathe(since, 1000 / TEST_FPS);
        }
        await device.queue.onSubmittedWorkDone();
        return app.world.time;
      },
      /** Drops a loose stone, `size` m along its longest side, at x, y, z; optional velocity. Returns its body number. */
      drop: (x: number, y: number, z: number, size = 0.25, vx = 0, vy = 0, vz = 0) => app.drop({ x, y, z }, size, { x: vx, y: vy, z: vz }),
      /** A stone of the spawn menu in front of the camera, see spawn(); spawns() lists the kinds. Returns its body number. */
      spawn: (id: string) => app.spawn(id),
      spawns: () => app.spawns,
      undoSpawn: () => app.undoSpawn(),
      /** Position, velocity, sinking and rest of a body, see Physics.bodyState. */
      body: (id: number) => app.physics.bodyState(id),
      /** Puts the camera there and holds it, see pin(). */
      look: (p: [number, number, number], t: [number, number, number], fov = 60) => {
        app.view.camera.position.set(...p);
        app.view.camera.fov = fov;
        app.view.camera.lookAt(new Vector3(...t));
        app.pin(true);
        app.view.post.cut();
        app.view.under.cut();
        app.photoMode.sync();
      },
      /** true holds the camera where it is, false lets the controls move it from there. */
      pin: (on = true) => app.pin(on),
      reset: () => app.reset(),
      resetTerrain: async () => { app.frozen=true; app.reset(); await device.queue.onSubmittedWorkDone(); return { epoch:app.terrainEpoch,tSimSec:app.world.time }; },
      islandStructureInfo: app.islandStructureInfo,
      get room() { return app.room; },
      get roomMotion() {return app.roomMotion;},
      get roomPhysics() {return app.roomPhysics;},
      get roomGuide(){return app.roomGuide},
      roomInputStatus:()=>({guide:app.roomGuide?.snapshot(),inside:app.roomScope,scope:app.controls?.inRoomScope,crossings:app.roomCrossings.slice(),inputCount:app.roomInputCount,blockedCount:app.roomBlockedCount,panel:app.roomPanelOpen,prompt:app.roomPrompt?.textContent,tool:app.controls?.state.tool,locked:app.controls?.captured}),
      roomMetrics: () => ({room:app.room?.metrics(),physics:app.roomPhysics?.info,house:app.house?.metrics,shadow:app.view.roomShadows?.snapshot(),state:app.roomMotion?.snapshot(),probe:app.roomProbe,visibility:app.view.roomVisibility?.snapshot()}),
      sampleWater: (points: [number,number][]) => app.islandProbe?.sample(points),
      boatStatus:()=>app.boat?.snapshot(),
      fishingStatus:()=>app.fishing?.snapshot(),
      beachGuideSignStatus:()=>app.beachGuideSign?.snapshot(),
      beachShovelStatus:()=>app.beachShovel?.snapshot(),
 beachToolsStatus:()=>app.beachToolsStatus(),
      diveStatus:()=>({remoteToolsStowed:app.marineScope,mode:app.controls?.state.mode,eye:app.controls?.roomWalker.eye,velocity:app.controls?.roomWalker.velocity,support:app.controls?.roomWalker.support,swimmer:app.controls?.roomWalker.swimStatus?.(),waterline:app.view.under.state,submersion:app.controls?.state.submersion,depthAtFeet:app.controls?.state.depthAtFeet,epoch:app.terrainEpoch,time:app.world.time,world:app.world.scene.id,cache:app.swimmerWater?.snapshot(app.controls?.roomWalker.eye.x,app.controls?.roomWalker.eye.z)??null,queueGate:{...app.swimmerGate}}),
      /** Only dev/test fixtures may prime an arbitrary camera inspection point. Normal player motion makes its own requests. */
      primeDive:async()=>{const p=app.view.camera.position;return app.swimmerWater?.prime(p.x,p.z,app.world.time,app.terrainEpoch)},
      photo: () => app.photo(),
      sun: (e: number, a: number) => app.setSun(e, a),
      set: (values: Record<string, never>) => app.settings.apply(values),
      stats: () => ({
        scene: app.world.scene.id, quality: app.quality, scale: app.view.scale, gpu: app.gpuTime, time: app.world.time, steps: app.world.water.steps,
        ms: Object.fromEntries([...(app.profiler?.ms ?? [])].map(([k, v]) => [k, +v.toFixed(3)])),
        // cpu: ms of the last physics update and encode; latency: age of the GPU answers it works with, s.
        physics: { bodies: app.physics.bodyCount, awake: app.physics.activeCount, cpu: +app.physics.cpu.toFixed(3), latency: +app.physics.engine.latency.toFixed(3) },
        spray: { alive: app.view.spray.alive },
        // Sand in the air: shares of handfuls let go of, and their m³.
        sand: app.physics.sandBalls && { flying: app.physics.sandBalls.flight.flying, volume: app.physics.sandBalls.flight.volume },
        flora: app.flora?.stats(),
        under: { ...app.view.under.state, wet: app.view.under.wet, lens: app.view.under.lens.wet },
        audio: app.audio?.state ?? 'none',
        // The picture: internal size and how the adaptive resolution stands; sharpen 0..1.
        picture: {
          ...app.view.pixels, scale: +app.view.scale.toFixed(4), sharpen: app.view.post.sharpen, split: app.gpuSplit,
          governor: { on: app.governor.enabled, factor: app.governor.factor, target: app.governor.target, budget: +app.governor.budget.toFixed(3), display: +app.governor.refresh.toFixed(3), load: +app.governor.load.toFixed(3) },
        },
        visitor: app.controls && {
          driving: app.driving, mode: app.controls.state.mode, tool: app.controls.state.tool, carrying: app.controls.state.carrying,
          enabled: app.controls.enabled, paused: app.controls.paused, submersion: +app.controls.state.submersion.toFixed(3),
        },
        cpu: +app.frameCpu.toFixed(3),
      }),
    };
  }
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/** Triangles of a mesh, for the exact collision surface of a fixed rock. */
function surfaceOf(g: BufferGeometry): { vertices: ArrayLike<number>; indices: ArrayLike<number> } {
  const vertices = g.getAttribute('position').array;
  const index = g.getIndex();
  return { vertices, indices: index ? index.array : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i) };
}

/**
 * Beach balls as the ball tool makes them: a skin of six coloured gores with white caps, the shape for
 * the physics, and the instances that draw every ball the physics spawns.
 */
function beachBalls(view: View, world: World, physics: Physics): void {
  const skin = view.surfaces.solid({
    name: 'app_ball', params: '', args: {}, call: '',
    code: `fn app_ball(local: vec3f, p: vec3f, n: vec3f, data: vec4f, wet: f32, pixel: vec4f) -> Solid {
  let gore = u32(floor(fract(atan2(local.z, local.x) / 6.2831853 + 1.0) * 6.0)) % 6u;
  var colour = vec3f(0.78, 0.76, 0.70);
  if (gore == 0u) { colour = vec3f(0.62, 0.05, 0.04); }
  if (gore == 2u) { colour = vec3f(0.06, 0.16, 0.52); }
  if (gore == 4u) { colour = vec3f(0.75, 0.52, 0.06); }
  colour = mix(colour, vec3f(0.78, 0.76, 0.70), step(0.93, abs(local.y) / ${BALL_RADIUS.toFixed(2)}));
  return Solid(colour, n, mix(0.34, 0.12, wet), 0.04, 1.0);
}`,
  });
  const sphere = (w: number, h: number): SphereGeometry => new SphereGeometry(BALL_RADIUS, w, h);
  const lods = [mergeVertices(sphere(64, 40)), mergeVertices(sphere(28, 18))];
  physics.setBallShape(world.pool.addShape(lods, mergeVertices(new IcosahedronGeometry(BALL_RADIUS, 3).deleteAttribute('normal').deleteAttribute('uv'))));
  const balls = view.solids.add(new SolidSet(lods, skin, BALL_RADIUS, 16));
  physics.onSpawn = (_, body) => balls.add(body, [0, 1, 2 * BALL_RADIUS, 0]);
}

/** Scanned stones; the procedural stand-ins only if the files cannot be loaded. */
async function stones(view: View, scans: string[], onProgress: (fraction: number) => void): Promise<SolidAsset[]> {
  try {
    // Shells and wood only where the place names them (Scene.scans).
    const only = RockLibrary.ids.filter((id) => !/^(shell_|driftwood|branch_)/.test(id) || scans.includes(id));
    return rockAssets(await RockLibrary.load(view.renderer, { only: [...only, 'pebbles'], onProgress }), view.surfaces);
  } catch (e) {
    console.warn('[rocks] using stand-in stones:', e);
    return standinStones(view.surfaces);
  }
}

/** Measured once per graphics card and remembered, so the level does not change from visit to visit. */
async function autoQuality(gpu: Gpu, canvas: HTMLCanvasElement): Promise<QualityName> {
  const i = gpu.info;
  const card = [i.vendor, i.architecture, i.device, i.description].join('|');
  try {
    const saved = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null') as { card: string; name: QualityName } | null;
    if (saved && saved.card === card && saved.name in QUALITY) return saved.name;
  } catch { /* measure again */ }
  const dpr = Math.min(devicePixelRatio, 2);
  const software = /swiftshader|llvmpipe|basic render/i.test(card);
  const name = pickQuality(await measureGpu(gpu.device), canvas.clientWidth * canvas.clientHeight * dpr * dpr, software);
  try { localStorage.setItem(CHOICE_KEY, JSON.stringify({ card, name })); } catch { /* private mode */ }
  return name;
}







