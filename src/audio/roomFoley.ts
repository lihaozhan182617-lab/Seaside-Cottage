/** Real CC0 room recordings. One already-unlocked AudioEngine master; no recorder,
 * no stored keystrokes, no second listener or music path. See public/audio/room-foley/CREDITS.md. */
import { SpatialSample, type SamplePose } from './spatialSamples.ts';
import { FixedSampleBank } from './fixedSampleBank.ts';
import type { Vec3 } from '../app/contracts.ts';
import type { Object3D } from 'three/webgpu';
import { Vector3 } from 'three/webgpu';

const files=['drawer-open','drawer-close','chair-out','chair-in','key1','key2','key3','key4'] as const;
type File=typeof files[number];
type Bus={context:AudioContext;master:AudioNode};
type Shot={name:File;id:string;source:AudioBufferSourceNode;gain:GainNode;spatial:SpatialSample};
const valid=(p:unknown):p is Vec3=>!!p&&typeof p==='object'&&['x','y','z'].every(k=>Number.isFinite((p as Record<string,unknown>)[k]));
export class RoomFoley {
 private bus?:Bus;private pose?:SamplePose;private enabled=false;
 private buffers:Partial<Record<File,AudioBuffer>>={};
 private keyboard?:Object3D;private keyboardPos=new Vector3();
 private mix?:GainNode;private meter?:AnalyserNode;private timeData=new Float32Array(256);
 private active=new Set<Shot>();private lastKey=-Infinity;private nextKey=0;
 private counters:Record<string,number>={drawerOpen:0,drawerClose:0,chairOut:0,chairIn:0,key:0};
 private peak=0;private errors:string[]=[];private disposed=false;
 private readonly bank=new FixedSampleBank(files,'./audio/room-foley/',(id,status)=>this.errors.push(id+': '+status));
 private readonly onDrawer=(e:Event)=>this.slide(e,false);
 private readonly onChair=(e:Event)=>this.slide(e,true);
 private readonly onKey=()=>this.key();
 constructor(){
  if(typeof window==='undefined')return;
  window.addEventListener('r188:drawer-slide',this.onDrawer);
  window.addEventListener('r188:chair-slide',this.onChair);
  window.addEventListener('r188:keyboard-tap',this.onKey);
  window.addEventListener('pagehide',()=>this.dispose(),{once:true});
 }
 private cleanup(shot:Shot){if(!this.active.delete(shot))return;shot.source.onended=null;shot.source.disconnect();shot.gain.disconnect();shot.spatial.dispose()}
 private stop(shot:Shot){try{shot.source.stop()}catch{}this.cleanup(shot)}
 private clear(){for(const s of [...this.active])this.stop(s)}
 private release(){this.bank.release();this.clear();this.mix?.disconnect();this.meter?.disconnect();this.mix=undefined;this.meter=undefined;this.bus=undefined;this.buffers={};}
 private dispose(){if(this.disposed)return;this.disposed=true;this.enabled=false;
  if(typeof window!=='undefined'){window.removeEventListener('r188:drawer-slide',this.onDrawer);window.removeEventListener('r188:chair-slide',this.onChair);window.removeEventListener('r188:keyboard-tap',this.onKey)}this.release();
 }
 private bind(bus:Bus){
  if(this.bus?.context===bus.context&&this.bus.master===bus.master)return;
  this.release();this.bus=bus;
  const c=bus.context;this.mix=c.createGain();this.meter=c.createAnalyser();this.meter.fftSize=256;
  this.mix.connect(this.meter);this.meter.connect(bus.master);
  this.buffers=this.bank.bind(c);this.bank.poll(true,true);
 }
 update(p:SamplePose,enabled:boolean,bus:Bus|null,model?:Object3D){
  if(this.disposed)return;
  this.pose=p;this.enabled=enabled&&!!bus&&bus.context.state==='running';
  if(!this.keyboard&&model){this.keyboard=model.getObjectByName('Keyboard27');this.keyboard?.getWorldPosition(this.keyboardPos);}
  if(!bus){if(this.bus)this.release();return;}
  if(bus.context.state==='running')this.bind(bus);
  else if(this.bus&&this.bus.context!==bus.context)this.release();
  if(!this.enabled){this.clear();return}
  const near=!!this.keyboard&&Math.hypot(p.position.x-this.keyboardPos.x,p.position.y-this.keyboardPos.y,p.position.z-this.keyboardPos.z)<18;
  this.bank.poll(near||this.active.size>0);
  for(const shot of this.active)shot.spatial.update(p,true);
  if(this.active.size&&this.meter){
   this.meter.getFloatTimeDomainData(this.timeData);for(const v of this.timeData)this.peak=Math.max(this.peak,Math.abs(v));
  }
 }
 private play(name:File,id:string,p:Vec3,level:number,counter:string){
  const bus=this.bus, pose=this.pose, b=this.buffers[name];
  if(!this.enabled||!bus||!pose||!this.mix||bus.context.state!=='running'||!valid(p))return;
  if(!b){this.bank.poll(true,true);return;} // no delayed replay after a missing sound
  const key=id==='keyboard';
  if(key){if([...this.active].filter(s=>s.id===id).length>=3)return}
  else for(const s of [...this.active])if(s.id===id)this.stop(s);
  if(this.active.size>=7)return;
  const c=bus.context,source=c.createBufferSource(), gain=c.createGain(), spatial=new SpatialSample(c,this.mix,key ? .85 : 1.25);
  source.buffer=b;source.loop=false;gain.gain.value=level;
  spatial.at(p).update(pose,true,false,true); // the original portal/distance/underwater listener
  const shot={name,id,source,gain,spatial};this.active.add(shot);
  source.connect(gain).connect(spatial.input);source.onended=()=>this.cleanup(shot);
  try{source.start();this.counters[counter]++}catch{this.cleanup(shot);this.errors.push(name+': start failed')}
 }
 private slide(e:Event,chair:boolean){
  const d=(e as CustomEvent).detail;
  if(!d||!valid(d.position)||!['out','in'].includes(d.direction))return;
  const out=d.direction==='out';
  if(chair){this.play(out?'chair-out':'chair-in','chair',d.position,.43,out?'chairOut':'chairIn');return}
  if(typeof d.id!=='string'||!/^Drawer[1-4]$/.test(d.id))return;
  this.play(out?'drawer-open':'drawer-close',d.id,d.position,.67,out?'drawerOpen':'drawerClose');
 }
 private key(){
  const at=performance.now();if(at-this.lastKey<65||!this.keyboard)return;this.lastKey=at;
  this.keyboard.getWorldPosition(this.keyboardPos);
  const names=['key1','key2','key3','key4'] as const, name=names[this.nextKey++%names.length];
  this.play(name,'keyboard',this.keyboardPos,.22,'key');
 }
 snapshot(){return {decoded:Object.fromEntries(files.filter(n=>this.buffers[n]).map(n=>[n,this.buffers[n]!.duration])),
  enabled:this.enabled,errors:[...this.errors],played:{...this.counters},active:this.active.size,peak:this.peak,
  spatial:[...this.active].map(s=>({name:s.name,id:s.id,distance:s.spatial.stats.distance,pan:s.spatial.stats.pan,cutoff:s.spatial.stats.cutoff,source:{...s.spatial.position}}))}}
}
