// Stage 17, metres. Independent CPU geometry port of Room34 reflection26 / planar31.
// No scene draw, WebGPU calls, renderer or gameplay side effects.
import {Vector3,Vector4,Matrix3,Matrix4,PerspectiveCamera,WebGPUCoordinateSystem} from 'three/webgpu';
export const CENTERS=[[.80,1.18,-2.1],[1.65,1.38,-3.75]];
export const BOX=[[-.025,.003,-4.287],[3.225,2.625,.045]];
const V=x=>new Vector3(...x),sat=x=>Math.max(0,Math.min(1,x));
const smooth=(lo,hi,x)=>{const t=sat((x-lo)/(hi-lo));return t*t*(3-2*t);};
export function projectProbe(p0,d0,center=CENTERS[0],roughness=0,strength=1){
 const [lo,hi]=BOX,origin=V(p0),d=V(d0);if(d.lengthSq()<1e-16||!d.toArray().every(Number.isFinite))throw Error('Degenerate direction');
 d.normalize();const p=origin.clone().clamp(V(lo).addScalar(.0005),V(hi).addScalar(-.0005));
 const xyz=d.toArray(),pv=p.toArray();
 const exit=Math.min(...xyz.map((s,i)=>((s<0?lo:hi)[i]-pv[i])/((s<0?-1:1)*Math.max(1e-5,Math.abs(s)))));
 const hit=p.clone().addScaledVector(d,Math.max(.00001,Math.min(12,exit))),rel=hit.clone().sub(V(center));
 const w=.98*strength*(1-smooth(.4,.85,roughness))*(1-smooth(.015,.11,p.distanceTo(origin)));
 const mapped=rel.lengthSq()>1e-10?d.clone().lerp(rel.normalize(),w):d.clone();if(mapped.lengthSq()<1e-10)mapped.copy(d);
 return {direction:mapped.normalize().toArray(),hit:hit.toArray(),travel:exit,weight:w};
}
export function buildPlane(glass,roomRoot){
 glass.updateWorldMatrix(true,false);roomRoot.updateWorldMatrix(true,false);
 const g=glass.geometry,pos=g?.getAttribute('position'),norm=g?.getAttribute('normal');if(!pos||!norm)throw Error('Missing authored display surface');
 g.computeBoundingBox();const center=g.boundingBox.getCenter(new Vector3()).applyMatrix4(glass.matrixWorld);
 const n=new Vector3().fromBufferAttribute(norm,0).applyNormalMatrix(new Matrix3().getNormalMatrix(glass.matrixWorld));
 const east=new Vector3(1,0,0).transformDirection(roomRoot.matrixWorld);
 const sourceFacingIn=n.dot(east)<0;if(sourceFacingIn)n.negate();
 const up=new Vector3(0,1,0).transformDirection(roomRoot.matrixWorld);up.addScaledVector(n,-up.dot(n)).normalize();
 const right=new Vector3().crossVectors(n,up).normalize(),p=new Vector3();
 let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity,deviation=0;
 for(let i=0;i<pos.count;i++){p.fromBufferAttribute(pos,i).applyMatrix4(glass.matrixWorld).sub(center);const x=p.dot(right),y=p.dot(up);l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);deviation=Math.max(deviation,Math.abs(p.dot(n)));}
 if(deviation>.0015||r-l<.1||t-b<.08||n.dot(east)<.80)throw Error('Unexpected or nonplanar optical pane');
 const corners=[[l,b],[r,b],[l,t],[r,t]].map(([x,y])=>center.clone().addScaledVector(right,x).addScaledVector(up,y));
 return {center,n,right,up,deviation,sourceFacingIn,width:r-l,height:t-b,corners,count:pos.count};
}
export function screenGate(plane,eye,originalVP,roomRoot){
 const local=eye.clone().applyMatrix4(new Matrix4().copy(roomRoot.matrixWorld).invert()),d=plane.n.dot(eye.clone().sub(plane.center));
 if(d<=.035||d>=2.35||local.x<.01||local.x>3.21||local.y<.08||local.y>2.59||local.z< -4.22||local.z>-.01)return {visible:false,area:0,d,reason:'range / outside room'};
 let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity,front=0;
 for(const q of plane.corners){const p=new Vector4(q.x,q.y,q.z,1).applyMatrix4(originalVP);if(p.w<.03)continue;front++;const x=p.x/p.w,y=p.y/p.w;l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);}
 const area=front?Math.max(0,Math.min(1,r)-Math.max(-1,l))*Math.max(0,Math.min(1,t)-Math.max(-1,b))*.25:0;
 return {visible:area>.0095,area,d,reason:area>.0095?'room-facing visible glass':'out of image or too small',ndcRect:front?[l,b,r,t]:null};
}
export function mirrorFrustum(plane,eye,camera=new PerspectiveCamera(),clipBias=.0011){
 const {n,up,right,center,corners}=plane,d=n.dot(eye.clone().sub(center)),near=d+clipBias,far=21;
 if(d<.02||near>=far)throw Error('Mirror on wrong side of plane');
 const mirror=eye.clone().addScaledVector(n,-2*d);camera.position.copy(mirror);camera.up.copy(up);
 camera.lookAt(mirror.clone().add(n));camera.updateMatrixWorld(true);
 let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
 for(const q of corners){const p=q.clone().sub(mirror),x=p.dot(right),y=p.dot(up);l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);}
 const sx=(r-l)*.004,sy=(t-b)*.004,k=near/d;
 camera.coordinateSystem=WebGPUCoordinateSystem;camera._reversedDepth=true;camera.near=near;camera.far=far;
 camera.projectionMatrix.makePerspective((l-sx)*k,(r+sx)*k,(t+sy)*k,(b-sy)*k,near,far,WebGPUCoordinateSystem,true);
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 const matrix=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
 if(!matrix.elements.every(Number.isFinite))throw Error('Nonfinite mirror camera');
 return {mirror,near,far,matrix,d,bounds:[l,r,b,t]};
}
