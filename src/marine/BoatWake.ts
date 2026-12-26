/** A bounded foam-only trail in the real water surface material, NOT a plane or another ocean.
 * The near SWE additionally receives momentum/foam impulses; far wake is optical only.
 */
import { DataTexture, RedFormat, UnsignedByteType, NearestFilter, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
export interface WakeStamp{x:number;z:number;dx:number;dz:number;strength:number;time:number}
const N=256,W=64;
export class BoatWake {
 readonly data=new Uint8Array(N*N);
 readonly texture=new DataTexture(this.data,N,N,RedFormat,UnsignedByteType);
 readonly window=uniform(new Vector4(0,0,W,0));
 constructor(){
  this.texture.minFilter=this.texture.magFilter=NearestFilter;this.texture.generateMipmaps=false;this.texture.needsUpdate=true;
 }
 update(x:number,z:number,t:number,stamps:WakeStamp[]){
  if(!stamps.length&&this.window.value.w===0)return;
  this.window.value.set(x,z,W,stamps.length?1:0);
  this.data.fill(0);
  const dot=(xx:number,zz:number,r:number,a:number)=>{
   const cx=(xx-x+W/2)*N/W,cy=(zz-z+W/2)*N/W,R=r*N/W;
   for(let j=Math.max(0,Math.floor(cy-R));j<Math.min(N,Math.ceil(cy+R));j++){
    for(let i=Math.max(0,Math.floor(cx-R));i<Math.min(N,Math.ceil(cx+R));i++){
     const d=((i+.5-cx)**2+(j+.5-cy)**2)/(R*R);if(d>=1)continue;
     const k=j*N+i;this.data[k]=Math.min(255,this.data[k]+Math.round(255*a*(1-d)**2));
    }
   }
  };
  for(const p of stamps){
   const age=t-p.time,fade=Math.max(0,1-age/7)**1.7*p.strength;
   dot(p.x,p.z,.5+age*.27,.50*fade);
   for(const s of [-1,1]){const spread=.75+age*.42;dot(p.x+s*p.dz*spread,p.z-s*p.dx*spread,.42+age*.12,.48*fade)}
  }
  this.texture.needsUpdate=true;
 }
}


