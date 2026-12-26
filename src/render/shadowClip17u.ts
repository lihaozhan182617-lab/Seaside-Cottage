/** Cull ONLY beyond the two side planes of the orthographic light (not the eye).
 * Light and instance are the exact uploaded f32 values. Bound transformed extents
 * using absolute products (also for shear). The guard accounts for cancellation
 * and f32 roundoff in both matrix products; fail open on non-affine/nonfinite data.
 * Y/Z never decide exclusion, so off-camera or low-sun casters are preserved. */
export function outsideSunX(l:Float32Array,m:Readonly<Float32Array>,o:number,b?:number[]):boolean {
 if(!b||l[3]!==0||l[7]!==0||l[11]!==0||l[15]!==1||m[o+3]!==0||m[o+7]!==0||m[o+11]!==0||m[o+15]!==1)return false;
 let lo=0,hi=0,mag=0;
 for(let j=0;j<4;j++){
   const k=o+j*4,a=l[0]*m[k],c=l[4]*m[k+1],d=l[8]*m[k+2],e=l[12]*m[k+3],u=a+c+d+e;
   const x=j===3?1:b[j],y=j===3?1:b[j+3];lo+=Math.min(x*u,y*u);hi+=Math.max(x*u,y*u);
   mag+=(Math.abs(a)+Math.abs(c)+Math.abs(d)+Math.abs(e))*Math.max(Math.abs(x),Math.abs(y));
 }
 // Deliberately wide bound; avoid any f32 overflow/underflow ambiguity.
 const eps=0.0001*Math.max(1,mag);return Number.isFinite(mag)&&mag<1e28&&(lo>1+eps||hi< -1-eps);
}