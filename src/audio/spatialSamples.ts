/** Local recording acoustic bridge. Physical listener, original Stage14 portal transmission,
 * no new AudioContext, transport or music path. Stereo point-source azimuth and inverse-distance. */
import { transmission } from './dsp/roomAcoustics.ts';
import type { Vec3, RoomAcousticPose } from '../app/contracts.ts';
export type SamplePose={position:Vec3;forward:Vec3;submersion:number;roomAcoustics?:RoomAcousticPose};
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
const db=(g:number)=>20*Math.log10(Math.max(g,1e-6));
export class SpatialSample {
 readonly input:GainNode;
 readonly output:GainNode;
 private readonly wet:BiquadFilterNode;
 private readonly low:BiquadFilterNode;
 private readonly high:BiquadFilterNode;
 private readonly pan:StereoPannerNode;
 private readonly bands=new Float64Array(6);
 readonly position={x:0,y:0,z:0};
 readonly stats={distance:0,pan:0,level:0,cutoff:17000,source:this.position,bands:this.bands};
 constructor(readonly context:AudioContext, master:AudioNode,readonly ref=1.5){
  const c=context;this.input=c.createGain();this.input.channelCount=1;this.input.channelCountMode='explicit';
  this.wet=c.createBiquadFilter();this.wet.type='lowpass';this.wet.frequency.value=17000;this.wet.Q.value=-3;
  this.low=c.createBiquadFilter();this.low.type='lowshelf';this.low.frequency.value=750;
  this.high=c.createBiquadFilter();this.high.type='highshelf';this.high.frequency.value=3200;
  this.pan=c.createStereoPanner();this.output=c.createGain();this.output.gain.value=0;
  this.input.connect(this.wet).connect(this.low).connect(this.high).connect(this.pan).connect(this.output).connect(master);
 }
 at(p:Vec3){this.position.x=p.x;this.position.y=p.y;this.position.z=p.z;return this}
 update(p:SamplePose,active=true,insideBoat=false,snap=false){
  const q=this.position,l=p.position,f=p.forward,d=Math.hypot(q.x-l.x,q.y-l.y,q.z-l.z),dx=q.x-l.x,dz=q.z-l.z,h=Math.hypot(f.x,f.z),r=Math.hypot(dx,dz),u=clamp(p.submersion,0,1);
  const az=r>1e-6&&h>1e-6?clamp((-f.z*dx+f.x*dz)/(h*r),-1,1):0;
  const room=p.roomAcoustics;if(room)transmission(l.x,l.y,l.z,q.x,q.y,q.z,room.doorRad,room.railM,room.slatRad,this.bands);else this.bands.fill(1);
  const b=this.bands,lo=Math.hypot(b[0],b[1])*Math.SQRT1_2,mid=Math.hypot(b[2],b[3])*Math.SQRT1_2,hi=Math.hypot(b[4],b[5])*Math.SQRT1_2;
  const distance=insideBoat?1:Math.min(1,this.ref/Math.max(.01,d))*clamp((65-d)/5,0,1),level=(active?1:0)*distance*mid*(1-.61*u),pan=az*(1-.8*u)*(insideBoat?.18:1),cutoff=17000*(690/17000)**u;
  const now=this.context.currentTime;const set=(a:AudioParam,v:number)=>snap?(a.value=v):a.setTargetAtTime(v,now,.045);
  set(this.low.gain,db(lo)-db(mid));set(this.high.gain,db(hi)-db(mid));set(this.wet.frequency,cutoff);set(this.pan.pan,pan);set(this.output.gain,level);
  Object.assign(this.stats,{distance:d,pan,level,cutoff});
 }
 dispose(){for(const n of [this.input,this.wet,this.low,this.high,this.pan,this.output])n.disconnect()}
}
