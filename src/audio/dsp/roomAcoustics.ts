/** R188 Stage14 draft: metric small-room propagation, no measured material claim.
 * CPU-only; no extra audio engine, GPU, scene, convolution or sample assets.
 * Frame handlers compute paths; block loop only smooths/filters fixed arrays.
 */
import { FRAME, SECTOR_COUNT, SECTOR_STRIDE } from '../protocol.ts';
import { BLOCK, clamp, smoothstep, followCoef, flush, lowpassCoef, dbToGain } from './math.ts';
const X0=-4.770313169806236,Y0=1.48,Z0=10.288160659982975;
const W=3.2,H=2.6,D=4.2;
const DOOR={x0:.485,x1:1.385,y0:0,y1:2.1,z:0,n:1,cx:.935,cy:1.05,area:.9*2.1};
const GLASS={x0:.951,x1:2.249,y0:.951,y1:2.249,z:-4.2,n:-1,cx:1.6,cy:1.6,area:1.298*1.298};
type Portal=typeof DOOR;
const HZ=[105,320,900,2400,6000,10000] as const;
const WALL=[.115,.068,.039,.021,.011,.006];
const PANES=[.23,.17,.10,.055,.032,.021];
const LEAF=[.18,.12,.073,.042,.026,.016];
const GAP=[.98,.96,.93,.90,.89,.86];
const COVER_DB=[0,0,.25,1.2,2.6,3.4];
const BANDS=6;
const SIN_HALF_PI=Math.PI/2;
const fade=(v:number)=>Math.abs(1-v)<1e-5?1:v;
function inside(x:number,y:number,z:number){
 const edge=Math.hypot(Math.max(0,-x,x-W),Math.max(0,z,-D-z));
 const lateral=edge>0?-edge:Math.min(x,W-x,z+D,-z);
 // Floor contact audio (steps at y=0) lies INSIDE, not partially outside.
 const vertically=smoothstep(-.25,-.04,y)*(1-smoothstep(2.64,2.85,y));
 return smoothstep(-.25,.35,lateral)*vertically;
}
function directWeight(p:Portal,face:number,qx:number,qy:number,qz:number){
 if(face!==2||Math.abs(qz-p.z)>1e-5)return 0;
 return smoothstep(p.x0-.04,p.x0+.08,qx)*(1-smoothstep(p.x1-.08,p.x1+.04,qx))*
  smoothstep(p.y0-.04,p.y0+.08,qy)*(1-smoothstep(p.y1-.08,p.y1+.04,qy));
}
function portalWeight(p:Portal,ax:number,ay:number,az:number,bx:number,by:number,bz:number,ray:number){
 const ri=Math.max(.12,Math.hypot(ax-p.cx,ay-p.cy,az-p.z));
 const rr=Math.max(.12,Math.hypot(bx-p.cx,by-p.cy,bz-p.z));
 const cosine=clamp((bz-p.z)*p.n/rr,0,1);
 return clamp(Math.max(p.area/(p.area+Math.PI*ri*ri)*(.16+.84*Math.sqrt(cosine)),.83*ray),0,.95);
}
/** Amplitude coefficients. Incoherent portal contributions sum in power first. */
export function transmission(lx:number,ly:number,lz:number,sx:number,sy:number,sz:number,doorRad:number,railM:number,slatRad:number,out:Float64Array,offset=0):void{
 lx-=X0;ly-=Y0;lz-=Z0;sx-=X0;sy-=Y0;sz-=Z0;
 const wl=inside(lx,ly,lz),ws=inside(sx,sy,sz),cross=Math.abs(wl-ws);
 if(cross<1e-8){out.fill(1,offset,offset+BANDS);return}
 // Reciprocity: choose inner and outer endpoint from actual occupancy, not caller identity.
 let ax=wl>=ws?lx:sx,ay=wl>=ws?ly:sy,az=wl>=ws?lz:sz;
 const bx=wl>=ws?sx:lx,by=wl>=ws?sy:ly,bz=wl>=ws?sz:lz;
 ax=clamp(ax,1e-6,W-1e-6);ay=clamp(ay,1e-6,H-1e-6);az=clamp(az,-D+1e-6,-1e-6);
 const dx=bx-ax,dy=by-ay,dz=bz-az;
 const tx=Math.abs(dx)>1e-9?((dx>0?W:0)-ax)/dx:Infinity;
 const ty=Math.abs(dy)>1e-9?((dy>0?H:0)-ay)/dy:Infinity;
 const tz=Math.abs(dz)>1e-9?((dz>0?0:-D)-az)/dz:Infinity;
 const t=Math.min(tx,ty,tz),face=t>1||!Number.isFinite(t)?-1:t===tz?2:t===ty?1:0;
 const qx=ax+dx*(face<0?0:t),qy=ay+dy*(face<0?0:t),qz=az+dz*(face<0?0:t);
 const dr=directWeight(DOOR,face,qx,qy,qz),wr=directWeight(GLASS,face,qx,qy,qz);
 let dw=portalWeight(DOOR,ax,ay,az,bx,by,bz,dr),ww=portalWeight(GLASS,ax,ay,az,bx,by,bz,wr);
 if(dw+ww>.96){const scale=.96/(dw+ww);dw*=scale;ww*=scale}
 const theta=clamp(Math.abs(doorRad),0,SIN_HALF_PI);
 const projectedEdge=DOOR.x0+(DOOR.x1-DOOR.x0)*Math.cos(theta);
 const open=Math.max(1-Math.cos(theta),dr*smoothstep(projectedEdge-.065,projectedEdge+.065,qx)*Math.sin(theta));
 const cover=(1-clamp(railM/1.215,0,1))*smoothstep(.18,1.54,Math.abs(slatRad));
 for(let i=0;i<BANDS;i++){
  const pane=PANES[i]*dbToGain(-COVER_DB[i]*cover);
  const doorPower=LEAF[i]*LEAF[i]*(1-open)+GAP[i]*GAP[i]*open;
  const p=(1-dw-ww)*WALL[i]*WALL[i]+dw*doorPower+ww*pane*pane;
  out[offset+i]=1+(Math.sqrt(Math.max(1e-6,p))-1)*cross;
 }
}
export function bandAt(a:Float64Array,offset:number,hz:number):number{
 if(hz<=HZ[0])return a[offset];
 for(let i=0;i<BANDS-1;i++)if(hz<=HZ[i+1]){
  const t=clamp(Math.log(hz/HZ[i])/Math.log(HZ[i+1]/HZ[i]),0,1);
  return a[offset+i]+(a[offset+i+1]-a[offset+i])*t;
 }
 return a[offset+BANDS-1];
}
/** Six native source bands for wind/surf/nature, all pressure gains <=1. */
export class RoomAcoustics {
 enabled=false;
 private x=0;private y=1.7;private z=0;
 private door=0;private rail=0;private slat=0;
 private readonly target=new Float64Array(SECTOR_COUNT*BANDS).fill(1);
 private readonly current=new Float64Array(SECTOR_COUNT*BANDS).fill(1);
 private readonly natureTarget=new Float64Array(3).fill(1);
 readonly nature=new Float64Array(3).fill(1);
 windLow=1;windHigh=1;
 private lowTarget=1;private highTarget=1;
 private readonly follow:number;
 constructor(sampleRate:number){this.follow=followCoef(.12,sampleRate/BLOCK);}
 setFrame(data:Float32Array,at:number){
  const encoded=data[at+FRAME.roomDoor];this.enabled=Number.isFinite(encoded)&&encoded>=1&&encoded<=2.001;
  this.x=data[at+FRAME.x];this.y=data[at+FRAME.y];this.z=data[at+FRAME.z];
  if(!this.enabled){this.target.fill(1);this.natureTarget.fill(1);this.lowTarget=this.highTarget=1;return;}
  this.door=clamp(encoded-1,0,1)*SIN_HALF_PI;
  this.rail=clamp(data[at+FRAME.roomLift],0,1.215);
  this.slat=clamp(data[at+FRAME.roomSlat],0,SIN_HALF_PI);
  const iw=inside(this.x-X0,this.y-Y0,this.z-Z0);
  if(iw<1e-8){this.target.fill(1);this.natureTarget.fill(1);this.lowTarget=this.highTarget=1;return;}
  let low=0,mid=0,high=0;
  for(let i=0;i<SECTOR_COUNT;i++){
   // Actual SurfSense sectors are world-fixed directions with measured horizontal distance.
   // At an indoor listener the mean exterior sea elevation is 0m; distance floor
   // just ensures these exterior wave/ambience sources are never put in the room.
   const distance=Math.max(5,data[at+FRAME.sectors+i*SECTOR_STRIDE+3]);
   const azimuth=i*Math.PI/4,o=i*BANDS;
   transmission(this.x,this.y,this.z,this.x+Math.cos(azimuth)*distance,0,this.z+Math.sin(azimuth)*distance,this.door,this.rail,this.slat,this.target,o);
   low+=(this.target[o]**2+this.target[o+1]**2)*.5;
   mid+=(this.target[o+2]**2+this.target[o+3]**2)*.5;
   high+=(this.target[o+4]**2+this.target[o+5]**2)*.5;
  }
  this.natureTarget[0]=Math.sqrt(low/SECTOR_COUNT);this.natureTarget[1]=Math.sqrt(mid/SECTOR_COUNT);this.natureTarget[2]=Math.sqrt(high/SECTOR_COUNT);
  const distance=Math.hypot(this.x-X0-DOOR.cx,this.y-Y0-DOOR.cy,this.z-Z0);
  const leak=.035+.30*(1-Math.cos(this.door))/(1+.95*distance*distance);
  this.lowTarget=1+(leak-1)*iw;this.highTarget=1+(.62*leak-1)*iw;
 }
 step(){
  const k=this.follow;
  for(let i=0;i<this.current.length;i++){const g=this.current[i]+(this.target[i]-this.current[i])*k;this.current[i]=this.target[i]===1?fade(g):g;}
  for(let i=0;i<3;i++){const g=this.nature[i]+(this.natureTarget[i]-this.nature[i])*k;this.nature[i]=this.natureTarget[i]===1?fade(g):g;}
  this.windLow+=k*(this.lowTarget-this.windLow);this.windHigh+=k*(this.highTarget-this.windHigh);
  if(this.lowTarget===1)this.windLow=fade(this.windLow);if(this.highTarget===1)this.windHigh=fade(this.windHigh);
 }
 band(sector:number,i:number){return this.current[sector*BANDS+i]}
 grain(sector:number,hz:number){return bandAt(this.current,sector*BANDS,hz)}
 source(x:number,y:number,z:number,out:Float64Array){
  if(!this.enabled){out.fill(1);return;}
  transmission(this.x,this.y,this.z,x,y,z,this.door,this.rail,this.slat,out);
 }
 get natureNeutral(){return this.nature[0]===1&&this.nature[1]===1&&this.nature[2]===1}
 /** Only QA/metrics for the reviewed CPU draft. No sample-rate allocation. */
 snapshot(){return {enabled:this.enabled,position:[this.x,this.y,this.z],door:this.door,rail:this.rail,slat:this.slat,sector:Array.from(this.current),nature:Array.from(this.nature),wind:[this.windLow,this.windHigh]}}
}
/** One preallocated 3-band pressure filter for a single separate source bus.
 * The output decomposes as low + (mid-low) + (input-mid); gain=1 is transparent.
 * Two lowpass states kept only during nonneutral paths; no new RNG or device.
 */
export class PortalBandFilter {
 private readonly k0:number;private readonly k1:number;private readonly smooth:number;
 private a=0;private b=0;private g0=1;private g1=1;private g2=1;
 private t0=1;private t1=1;private t2=1;
 constructor(rate:number){this.k0=lowpassCoef(750,rate);this.k1=lowpassCoef(3200,rate);this.smooth=followCoef(.10,rate/BLOCK);}
 set(lo:number,mid:number,hi:number,snap=false){
  this.t0=clamp(lo,0,1);this.t1=clamp(mid,0,1);this.t2=clamp(hi,0,1);
  if(snap){this.g0=this.t0;this.g1=this.t1;this.g2=this.t2;this.a=this.b=0;}
 }
 setSix(v:Float64Array,snap=false){this.set(Math.sqrt((v[0]**2+v[1]**2)*.5),Math.sqrt((v[2]**2+v[3]**2)*.5),Math.sqrt((v[4]**2+v[5]**2)*.5),snap)}
 get neutral(){return this.g0===1&&this.g1===1&&this.g2===1&&this.t0===1&&this.t1===1&&this.t2===1}
 render(bus:Float64Array){
  if(this.neutral)return;
  let a=this.a,b=this.b,g0=this.g0,g1=this.g1,g2=this.g2;
  const n0=g0+(this.t0-g0)*this.smooth,n1=g1+(this.t1-g1)*this.smooth,n2=g2+(this.t2-g2)*this.smooth;
  const d0=(n0-g0)/BLOCK,d1=(n1-g1)/BLOCK,d2=(n2-g2)/BLOCK;
  for(let i=0;i<BLOCK;i++){
   const x=bus[i];a+=this.k0*(x-a);b+=this.k1*(x-b);
   bus[i]=x+(g0-1)*a+(g1-1)*(b-a)+(g2-1)*(x-b);
   g0+=d0;g1+=d1;g2+=d2;
  }
  this.a=flush(a);this.b=flush(b);this.g0=this.t0===1?fade(n0):n0;this.g1=this.t1===1?fade(n1):n1;this.g2=this.t2===1?fade(n2):n2;
 }
}
