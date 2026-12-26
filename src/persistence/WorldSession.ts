import {tr} from '../ui/locale.ts';
import type { App } from '../app/App.ts';
import { layoutGpu, gpuBoundary, prepareGpu, validateGpuMeta, saveGpu, restoreGpu } from '../world/WorldGpu.ts';
import { worldStorage as storage, WORLD_KEY, SCHEMA } from './worldStorage.ts';
import { ready, journalSettled, captureGame, validateGame, prepareLegacyRoomRestore, applyWeather, restoreGame, type GameContext } from './gameplay.ts';
import { mountWorldMenu } from './WorldMenu.ts';
import { exportWorldFile, importWorldFile } from './WorldFile.ts';

type Slot='1'|'2'|'3'; type Progress=(s:{phase:string,done:number,total:number})=>void;
const ensureSlot=(s:string):Slot=>{if(s!=='1'&&s!=='2'&&s!=='3')throw Error(tr("未知存档槽","Unknown save slot."));return s};
export class WorldSession{
 busy=false;panel=false;compromised=false;last:any=null;private mutation=false;private controller:AbortController|null=null;
 onProgress:Progress=()=>{};openMenu:()=>void=()=>{};
 constructor(readonly app:App,readonly game:GameContext,private hooks:{hold:(on:boolean)=>void,invalidate:()=>void,settle:()=>Promise<void>,panel:(on:boolean)=>void}){
  this.openMenu=mountWorldMenu(this);
 }
 get quality(){return this.app.quality}
 setPanel(on:boolean){this.panel=on;this.hooks.panel(on)}
 async list(slot:string){return storage.list(ensureSlot(slot))}
 cancel(){if(this.busy&&!this.mutation)this.controller?.abort()}
 private check(){if(this.controller?.signal.aborted)throw new DOMException(tr("已取消，之前的存档未改动。","Cancelled. Previous saves are unchanged."),'AbortError')}
 private progress=(done:number,total:number,phase='save')=>{if(!this.mutation)this.check();this.onProgress({phase,done,total})};
 private async run<T>(op:string,slot:string,work:(s:Slot)=>Promise<T>):Promise<T>{
  if(this.app.deviceLost)throw Error(tr("图形设备已停止，不能使用存档操作。请重启；原有存档不会被覆盖。","The graphics device stopped. Save operations are unavailable. Restart; existing saves will not be overwritten."));
  if(this.busy)throw Error(tr("另一个存档操作正在进行","Another save operation is in progress."));const s=ensureSlot(slot);
  if(this.compromised&&op!=='load')throw Error(tr("世界尚未完整恢复，请重新载入完整存档或重启；当前世界不能覆盖已有档。","World restoration is incomplete. Reload a complete save or restart; this world cannot overwrite existing saves."));
  this.busy=true;this.controller=new AbortController();this.mutation=false;const start=performance.now();
  try{if(this.app.photoMode.active||this.app.photoMode.busy)throw Error(tr("请先退出拍照模式。","Exit photo mode first."));
   this.hooks.hold(true);await this.app.gpu.device.queue.onSubmittedWorkDone();this.check();
   const value=await work(s);this.last={op,slot,ok:true,ms:performance.now()-start,value};return value;
  }catch(e){if(this.mutation&&op==='load')this.compromised=true;
   this.last={op,slot,ok:false,ms:performance.now()-start,message:String(e)};throw e;
  }finally{this.busy=false;this.controller=null;this.mutation=false;this.hooks.hold(this.compromised)}
 }
 async save(slot:string){
  return this.run('save',slot,async s=>{
   ready(this.game);const boundary=gpuBoundary(this.app.world);if(boundary)throw Error(tr("请让世界运行一帧，在工具动作结束后再保存：","Let the world run a frame and finish tool actions before saving: ")+boundary);
   const gpu=await prepareGpu(this.app.world), game=await captureGame(this.game);validateGame(game,this.game);validateGpuMeta(gpu);
   const meta={schema:SCHEMA,worldKey:WORLD_KEY,scene:'island',quality:this.quality,time:this.app.world.time,gpu,game};
   this.progress(0,layoutGpu(this.quality).bytes,'open');
   this.validateEnvelope(meta);if(gpuBoundary(this.app.world))throw Error(tr("请等最后的水量结算完毕，再保存。","Wait for the remaining water to settle before saving."));
   const tx=await storage.begin(s,meta);try{
    await saveGpu(this.app.world,this.quality,async(id,offset,bytes)=>{this.check();return storage.push(tx.id,id,offset,bytes)},this.progress);
    this.check();this.mutation=true;
    this.onProgress({phase:'commit',done:0,total:1});const out=await storage.commit(tx.id);
    return {...out,time:meta.time,quality:meta.quality,parts:layoutGpu(this.quality).parts.length,warning:tx.warning};
   }catch(e){await storage.abort(tx.id).catch(()=>{});throw e;}
  });
 }
 validateEnvelope(raw:any){
  if(!raw||typeof raw!=='object'||raw.schema!==SCHEMA||raw.worldKey!==WORLD_KEY||raw.scene!=='island'||!['low','medium','high','ultra'].includes(raw.quality)||!Number.isFinite(raw.time)||raw.time<0||raw.time>1e10)throw Error(tr("非本海岛的有效存档。","Not a valid save for this island."));
  validateGpuMeta(raw.gpu);validateGame(raw.game,this.game);
  if(raw.game.entities.player.hands.bucket.seen!==raw.gpu.water.taken||raw.game.entities.player.hands.orb.seen!==raw.gpu.water.drawn)throw Error(tr("手持工具与求解器水量账本不一致。","The held-tool and water-solver ledgers do not match."));
  if(raw.time!==raw.gpu.water.time)throw Error(tr("世界与海面时钟不一致。","World and ocean clocks do not match."));
 }
 async load(slot:string){
  return this.run('load',slot,async s=>{
   // In a healthy world don't silently discard a cast or an uncommitted bucket/hand transaction.
   if(!this.compromised)ready(this.game);await journalSettled(this.game);
   this.onProgress({phase:'open',done:0,total:1});const rd=await storage.open(s);
   try{const m=rd.meta;this.validateEnvelope(m);
    if(m.quality!==this.quality)throw Error(tr("这个存档使用 ","This save uses ")+m.quality+tr(" 网格，当前是 "," terrain grid; current quality is ")+this.quality+tr("。请选择相同画质并重启；不会缩减或重采样沙水。",". Select the same quality and restart. Sand and water will not be reduced or resampled."));
    if(layoutGpu(this.quality).bytes!==rd.layout.bytes)throw Error(tr("网格尺寸不一致","Terrain grid size mismatch."));
    const prepared=prepareLegacyRoomRestore(this.game,m.game);const time=m.time;await restoreGpu(this.app.world,this.quality,m.gpu,(id,off,size)=>storage.pull(rd.id,id,off,size),this.progress,()=>{
      this.check();this.mutation=true;this.hooks.invalidate();applyWeather(this.game,prepared.game);
    });
    await restoreGame(this.game,prepared.game);
    if(prepared.migrated){const w=this.game.controls.roomWalker;if(this.game.motion.physics.hitVisitor({x:w.eye.x,y:w.support,z:w.eye.z,radius:.16,height:w.visitorHeight}))throw Error(tr("旧椅存档安全位置复核失败；原档未改动。","Could not verify a safe position for the older chair save; the original save is unchanged."));}
    await this.hooks.settle();
    this.compromised=false;
    this.app.scheduleBeachTools(); // migration only after successful full GPU/entity restore and settle
    return {generation:rd.generation,bytes:rd.layout.bytes,parts:rd.layout.parts.length,time,quality:m.quality,warning:[rd.warning,prepared.warning].filter(Boolean).join('；')||undefined};
   }finally{await storage.close(rd.id).catch(()=>{})}
  });
 }
 async exportFile(slot:string,handle?:any){return this.run('export',slot,s=>exportWorldFile(s,handle,this.progress,()=>this.check()))}
 async importFile(slot:string,file:Blob){return this.run('import',slot,s=>importWorldFile(s,file,m=>this.validateEnvelope(m),this.progress,()=>this.check(),()=>{this.mutation=true}))}
}
