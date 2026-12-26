/** R188: world-space optical transmittance of the EXISTING Swash cloud field.
 * Same device, Sky parameters, cloud density texture, key and time; no second scene/renderer.
 * R32Float; callers must textureLoad four texels instead of binding a new sampler.
 */
import { Kernel } from '../../gpu/kernel.ts';
import type { Profiler } from '../../gpu/profiler.ts';
import { UniformStruct } from '../../gpu/struct.ts';
import { makeTexture } from '../../gpu/textures.ts';
import skyCode from '../../shaders/sky.wgsl?raw';
import code from './cloudShadow.wgsl?raw';
import type { Sky } from './sky.ts';

export const CLOUD_SHADOW_SIZE=128, CLOUD_SHADOW_SPAN=1024;
const CELL=CLOUD_SHADOW_SPAN/CLOUD_SHADOW_SIZE;
export class CloudShadow {
  readonly texture:GPUTexture;
  /** xmin, zmin in world meters, extent in meters, enabled. */
  readonly info:[number,number,number,number]=[0,0,CLOUD_SHADOW_SPAN,0];
  private readonly U;
  private readonly kernel;
  private readonly group;
  /** One room solar-GI attenuation sample, non-blocking, separate from the direct room shadow node. */
  roomT=1;
  roomSampleTime=-Infinity;
  private generation=0;
  private done=-1;
  private pending:(()=>void)[]=[];
  private readonly readSlots:{buffer:GPUBuffer;busy:boolean}[];
  private lastTime=-Infinity;
  private key='';
  constructor(device:GPUDevice,readonly sky:Sky){
    this.readSlots=Array.from({length:3},(_,i)=>({buffer:device.createBuffer({label:'cloud.room.'+i,size:512,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),busy:false}));
    this.texture=makeTexture(device,{label:'sky.cloudShadow',width:CLOUD_SHADOW_SIZE,format:'r32float'});
    this.U=new UniformStruct(device,'CloudShadowParams',{field:'vec4f',key:'vec4f'});
    this.kernel=new Kernel(device,{label:'sky.cloudShadow',code:this.U.wgsl+'\n'+skyCode+'\n'+code,entry:'cloudShadow'});
    this.group=this.kernel.group({P:this.U,data:sky.parameters,cirrus:sky.cirrus,cirrusSmp:sky.cirrusSampler,outCloud:this.texture});
  }
  encode(encoder:GPUCommandEncoder,eye:{x:number;y:number;z:number},pixelAngle:number,profiler?:Profiler):boolean{
    const q=this.sky.params, d=this.sky.key.direction;
    const active=(q.clouds>0||q.cumulus>0)&&d[1]>0&&this.sky.key.illuminance.some(x=>x>1e-8);
    if(!active){this.info[3]=0;this.key='';this.roomT=1;this.done=++this.generation;return false}
    const x=Math.floor(eye.x/CELL)*CELL-CLOUD_SHADOW_SPAN/2;
    const z=Math.floor(eye.z/CELL)*CELL-CLOUD_SHADOW_SPAN/2;
    const next=[x,z,q.clouds,q.cumulus,...q.cloudWind,...d.map(v=>Math.round(v*4096)),Math.round(pixelAngle*1e6)].join(',');
    if(next===this.key&&q.time>=this.lastTime&&q.time-this.lastTime<.12&&this.info[3]===1)return false;
    this.lastTime=q.time;this.key=next;this.info.splice(0,4,x,z,CLOUD_SHADOW_SPAN,1);
    this.U.set({field:this.info,key:[d[0],d[1],d[2],Math.max(1e-6,pixelAngle)]}).flush();
    const pass=encoder.beginComputePass({label:'sky.cloudShadow',...profiler?.pass('sky.cloudShadow')});
    this.kernel.dispatch(pass,this.group,CLOUD_SHADOW_SIZE,CLOUD_SHADOW_SIZE);pass.end();
    this.copyRoomSample(encoder, q.time);
    return true;
  }
  private copyRoomSample(encoder:GPUCommandEncoder,time:number):void {
    const slot=this.readSlots.find(s=>!s.busy);
    const generation=++this.generation;if(!slot)return;
    const n=CLOUD_SHADOW_SIZE, [x,z,span]=this.info;
    let u=(-3.170313169806236-x)/span*n-.5,v=(8.188160659982975-z)/span*n-.5;
    if(u<0||u>=n-1||v<0||v>=n-1){u=n/2;v=n/2;}
    const a=Math.floor(u),b=Math.floor(v),f=u-a,g=v-b;
    slot.busy=true;
    encoder.copyTextureToBuffer({texture:this.texture,origin:[a,b,0]},{buffer:slot.buffer,bytesPerRow:256,rowsPerImage:2},[2,2,1]);
    this.pending.push(()=>slot.buffer.mapAsync(GPUMapMode.READ).then(()=>{
      const k=new Float32Array(slot.buffer.getMappedRange());
      const t=(k[0]*(1-f)+k[1]*f)*(1-g)+(k[64]*(1-f)+k[65]*f)*g;
      if(generation>this.done&&this.info[3]&&Number.isFinite(t)){
        this.done=generation;this.roomT=Math.min(1,Math.max(0,t));this.roomSampleTime=time;
      }
      slot.buffer.unmap();slot.busy=false;
    },()=>{slot.busy=false;}));
  }
  afterSubmit():void {const ready=this.pending.splice(0);for(const fn of ready)fn();}
  destroy():void {this.texture.destroy();for(const s of this.readSlots)s.buffer.destroy();}
}
