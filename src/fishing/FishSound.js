import { SpatialSample } from '../audio/spatialSamples.ts';
import { FixedSampleBank } from '../audio/fixedSampleBank.ts';
// Local CC0 recordings from pinned Tidewater. Use the existing Island AudioEngine context/master.
const sprites={rod_swish:[[.08,.404],[.564,.4453],[1.0893,.604],[1.7733,.424],[2.2773,.604]],bail_click:[[.08,.164],[.324,.174],[.578,.144],[.802,.184]],line_out:[[.08,.644]],plop:[[.08,.624],[.784,.264]],line_snap:[[.08,.554],[.714,.504],[1.298,.504],[1.882,.504]],fish_splash:[[.08,.464],[.624,.324],[1.028,.504],[1.612,1.204],[2.896,1.304]],fish_flop:[[.08,1.354],[1.514,.304],[1.898,.304],[2.282,.324]]};
const loops=['reel_wind','reel_drag','line_strain'];
export class FishSound{
 constructor(app){this.app=app;this.buffers={};this.loops={};this.ctx=null;this.errors=[];this.spatial=new Set();this.spatialEvents=[];this.shots=new Set();this.armed=false;this.activation=0;
  this.bank=new FixedSampleBank([...Object.keys(sprites),...loops],'./fishing-audio/',(id,status)=>this.errors.push(id+': '+status));
  if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{this.stop();this.bank.release()},{once:true});
 }
 bind(bus){
  if(this.ctx!==bus.context||this.master!==bus.master){
   this.stopVoices();this.ctx=bus.context;this.master=bus.master;this.buffers=this.bank.bind(bus.context);
  }
 }
 async warm(){
  const engine=this.app.audio;if(!engine)return;
  this.armed=true;const activation=this.activation;
  await engine.unlock();if(!this.armed||activation!==this.activation)return;
  const bus=engine.sampleBus();if(!bus)return;
  this.bind(bus);await this.bank.warm();
 }
 one(id,gain=.55,position=null){
  const c=this.ctx,b=this.buffers[id];if(!this.armed||!c||!b||c.state!=='running')return;
  const ranges=sprites[id],slice=ranges[Math.floor(Math.random()*ranges.length)],source=c.createBufferSource(),g=c.createGain();
  source.buffer=b;g.gain.value=gain;
  let spatial=null;
  if(position&&this.app.samplePose){
   if(this.spatial.size>=3){source.disconnect();g.disconnect();return;}
   spatial=new SpatialSample(c,this.master,1.5).at(position);spatial.update(this.app.samplePose,true,false,true);this.spatial.add(spatial);
   g.connect(spatial.input);const v=spatial.stats;this.spatialEvents.push({id,point:[position.x,position.y,position.z],pan:v.pan,distance:v.distance,cutoff:v.cutoff});if(this.spatialEvents.length>48)this.spatialEvents.shift();
  }else g.connect(this.master);
  const shot={source,g,spatial};this.shots.add(shot);source.connect(g);source.onended=()=>this.cleanup(shot);
  try{source.start(c.currentTime,slice[0],slice[1])}catch(e){this.cleanup(shot);this.errors.push('effect start failed')}
 }
 loop(id,volume,rate=1){
  const c=this.ctx,b=this.buffers[id];if(!this.armed||!c||!b||c.state!=='running')return;
  let l=this.loops[id];if(!l&&volume>.005){const s=c.createBufferSource(),g=c.createGain();s.buffer=b;s.loop=true;g.gain.value=0;s.connect(g).connect(this.master);s.start();l=this.loops[id]={s,g};}
  if(l){l.g.gain.setTargetAtTime(Math.max(0,Math.min(.45,volume)),c.currentTime,.045);l.s.playbackRate.setTargetAtTime(Math.max(.65,Math.min(1.8,rate)),c.currentTime,.08);}
 }
 whoosh(power){this.one('rod_swish',.24+.3*power)}
 lineOut(power){this.one('line_out',.22+.24*power)}
 bail(){this.one('bail_click',.50)}
 plop(p){this.one('plop',.65,p)}
 fishSplash(p){this.one('fish_splash',.50,p)}
 fishFlop(p){this.one('fish_flop',.52,p)}
 lineSnap(){this.one('line_snap',.68)}
 rodLoop(cranks,payout,tension){this.loop('reel_wind',Math.min(1,cranks)*.28,.8+cranks*.35);this.loop('reel_drag',Math.min(1,payout)*.27,1+payout*.15);this.loop('line_strain',Math.max(0,tension-.62)*.48);}
 update(p,active){
  if(this.armed){const bus=this.app.audio?.sampleBus();
   if(bus){this.bind(bus);this.bank.poll(active)}
   else if(this.ctx){this.stopVoices();this.bank.release();this.ctx=null;this.master=null;this.buffers={}}
  }
  for(const s of this.spatial)s.update(p,active)
 }
 cleanup(shot){if(!this.shots.delete(shot))return;shot.source.onended=null;shot.source.disconnect();shot.g.disconnect();if(shot.spatial){this.spatial.delete(shot.spatial);shot.spatial.dispose()}}
 stopVoices(){
  for(const shot of [...this.shots]){try{shot.source.stop()}catch{}this.cleanup(shot)}
  for(const s of this.spatial)s.dispose();this.spatial.clear();
  for(const l of Object.values(this.loops)){try{l.s.stop()}catch{}l.s.disconnect();l.g.disconnect()}this.loops={};
 }
 stop(){this.armed=false;this.activation++;this.stopVoices();this.bank.cancelMissing();}
}

