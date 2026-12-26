/** SoundScape.js & soundBank.js, pinned Tidewater MIT; four original CC0 recordings.
 * Uses live normalized engine rpm and real speed, no auto music or new audio engine. */
import type { App } from '../app/App.ts';
import { SpatialSample,type SamplePose } from './spatialSamples.ts';
import { FixedSampleBank } from './fixedSampleBank.ts';
const ids=['boat_engine','boat_lap','boat_rush','hull_slap'] as const;
const slices=[[.08,.554,-20.7],[.714,.754,-18.4],[1.548,.404,-20.2],[2.032,.5087,-17.7],[2.6207,.406,-16.4]];
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t)};
const db=(d:number)=>10**(d/20);
type Loop={source:AudioBufferSourceNode;gain:GainNode};
export class BoatSound{
 private ctx?:AudioContext;private spatial?:SpatialSample;private lp?:BiquadFilterNode;
 private b:Partial<Record<typeof ids[number],AudioBuffer>>={};private loops:Partial<Record<typeof ids[number],Loop>>={};
 private readonly bank=new FixedSampleBank(ids,'./marine-audio/',(id,status)=>this.errors.push(id+': '+status));
 private eng=0;private lastSlam=0;private nextSlap=0;private shots=0;private activeShots=new Set<{s:AudioBufferSourceNode,g:GainNode}>();private nSlap=0;
 readonly errors:string[]=[];readonly gain={engine:0,rush:0,lap:0,rate:0,lp:0};
 constructor(private readonly app:App){
  if(typeof window!=='undefined')window.addEventListener('pagehide',()=>this.release(),{once:true});
 }
 private master?:AudioNode;
 private release(){
  this.bank.release();
  for(const l of Object.values(this.loops)){try{l.source.stop()}catch{}l.source.disconnect();l.gain.disconnect()}
  for(const {s,g} of this.activeShots){s.onended=null;try{s.stop()}catch{}s.disconnect();g.disconnect()}this.activeShots.clear();this.shots=0;
  this.spatial?.dispose();this.lp?.disconnect();this.spatial=undefined;this.lp=undefined;this.b={};this.loops={};this.ctx=undefined;this.master=undefined;
 }
 private bind(bus:{context:AudioContext;master:AudioNode}){
  if(this.ctx===bus.context&&this.master===bus.master)return;
  this.release();this.ctx=bus.context;this.master=bus.master;
  this.spatial=new SpatialSample(bus.context,bus.master,3);this.lp=bus.context.createBiquadFilter();this.lp.type='lowpass';this.lp.connect(this.spatial.input);
  this.b=this.bank.bind(bus.context);this.bank.poll(true,true);
 }
 private bed(id:typeof ids[number],v:number,rate=1){
  const c=this.ctx!,b=this.b[id];if(!b)return;let l=this.loops[id];
  if(!l&&v>.004){const source=c.createBufferSource(),gain=c.createGain();source.buffer=b;source.loop=true;gain.gain.value=0;source.connect(gain).connect(id==='boat_engine'?this.lp!:this.spatial!.input);source.start();l=this.loops[id]={source,gain}}
  if(l){l.gain.gain.setTargetAtTime(v,c.currentTime,.12);l.source.playbackRate.setTargetAtTime(rate,c.currentTime,.12)}
 }
 private slap(strength:number){
  const c=this.ctx!,b=this.b.hull_slap;if(!b||this.shots>=3)return;const sl=slices[Math.min(4,Math.floor(Math.random()*5))],s=c.createBufferSource(),g=c.createGain();s.buffer=b;s.playbackRate.value=.85+Math.random()*.25;g.gain.value=db(-38+14*clamp(strength,0,1)-sl[2]);s.connect(g).connect(this.spatial!.input);this.shots++;this.nSlap++;const slot={s,g};this.activeShots.add(slot);const cleanup=()=>{if(!this.activeShots.delete(slot))return;s.onended=null;s.disconnect();g.disconnect();this.shots--};s.onended=cleanup;try{s.start(c.currentTime,sl[0],sl[1])}catch{cleanup();this.errors.push('hull_slap: start failed')}
 }
 update(p:SamplePose,dt:number,paused:boolean,bus:{context:AudioContext;master:AudioNode}|null){
  const boat=this.app.boat;if(!boat||!bus){if(this.ctx)this.release();return;}
  if(bus.context.state!=='running'){if(this.ctx&&this.ctx!==bus.context)this.release();return;}this.bind(bus);const c=boat.controller,near=Math.hypot(c.position.x-p.position.x,c.position.z-p.position.z)<60,inside=boat.mode!=='shore';
  this.bank.poll(near&&!paused);
  const pos=this.spatial!.position;pos.x=c.position.x;pos.y=c.position.y+.3;pos.z=c.position.z;
  this.spatial!.update(p,!paused,inside);
  const rpm=clamp(c.rpm,0,1),speed=boat.speedMps,drive=c.driven&&!paused;
  this.eng+=((drive?1:0)-this.eng)*(1-Math.exp(-dt*(drive?3:1.2)));const e=this.eng;
  this.gain.engine=near?e*db(-30+8*rpm**.8+23):0;this.gain.rate=(.8+.85*rpm)*(.75+.25*e);this.gain.lp=900+6500*rpm**1.3;
  this.gain.rush=near?db(-27+23.4)*smooth(.4,9,speed):0;this.gain.lap=near?db(-34+32.2)*(1-smooth(1.5,5,speed)):0;
  this.bed('boat_engine',this.gain.engine,this.gain.rate);this.lp!.frequency.setTargetAtTime(this.gain.lp,bus.context.currentTime,.12);this.bed('boat_rush',this.gain.rush,.85+.02*Math.min(speed,12));this.bed('boat_lap',this.gain.lap);
  if(!paused&&near&&p.submersion<.5){this.nextSlap-=dt;const slam=clamp(c.slam,0,1);if(this.nextSlap<=0&&(slam>this.lastSlam+.14||speed>1.2)){const k=smooth(1.2,9,speed);this.slap(Math.max(slam,k*.57));this.nextSlap=.3+Math.random()*(2.2-1.6*k)}this.lastSlam=slam;}
 }
 snapshot(){return {decoded:Object.keys(this.b),loading:this.bank.loading,errors:this.errors,space:this.spatial?.stats??null,gain:{...this.gain},slaps:this.nSlap,activeShots:this.shots,loops:Object.keys(this.loops)}}
}

