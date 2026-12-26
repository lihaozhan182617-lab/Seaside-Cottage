// From pinned local Tidewater MIT, © 2026 DRG Software Solutions LLC.
// Pure source-space parameters; lengths are scaled by Island's existing measured bound.
export function gillAnchor(s){return [0,s.mouth.y*.5,.5-s.body*(s.mouth.corner+.03)]}
export function jawHinge(s){return [.5-s.body*s.mouth.corner,s.mouth.y]}
export function landingPose(t){return {curl:Math.sin(t*11)*.9*Math.exp(-t*.5),sag:0,jaw:.4+.4*Math.max(0,Math.sin(t*7)),swing:Math.sin(t*2.6)*.25*Math.exp(-t*.4)}}
export function jawWeight(dy){return Math.max((dy+.01)-Math.floor(dy+.01)-.01,0)/.9}
export function bendPoint(x,y,z,curl,sag){
 const k1=curl+(curl>=0?1e-4:-1e-4),t1=k1*z,s1=Math.sin(t1),c1=Math.cos(t1),h1=Math.sin(t1*.5);
 const x1=2*h1*h1/k1+x*c1,z1=s1/k1-x*s1;
 const k2=sag+(sag>=0?1e-4:-1e-4),t2=k2*z1,s2=Math.sin(t2),c2=Math.cos(t2),h2=Math.sin(t2*.5);
 return [x1,2*h2*h2/k2+y*c2,s2/k2-y*s2]
}
// CPU oracle only. Animated draw uses GPU position and normal; never mutate or upload full meshes.
export function poseVertex(p,n,packedJaw,hinge,frame){
 const a=frame.jaw*jawWeight(packedJaw),ca=Math.cos(a),sa=Math.sin(a),dy=p[1]-hinge[1],dz=p[2]-hinge[0];
 const x=p[0],y=hinge[1]+dy*ca-dz*sa,z=hinge[0]+dy*sa+dz*ca;
 const nx=n[0],ny=n[1]*ca-n[2]*sa,nz=n[1]*sa+n[2]*ca;
 const k1=frame.curl+(frame.curl>=0?1e-4:-1e-4),t1=k1*z,s1=Math.sin(t1),c1=Math.cos(t1),nz1=nz*c1-nx*s1;
 const z1=s1/k1-x*s1,k2=frame.sag+(frame.sag>=0?1e-4:-1e-4),t2=k2*z1,s2=Math.sin(t2),c2=Math.cos(t2);
 return {p:bendPoint(x,y,z,frame.curl,frame.sag),n:[nx*c1+nz*s1,ny*c2+nz1*s2,nz1*c2-ny*s2]}
}
export const WGSL=`fn tidewaterLanding(pos:vec3<f32>, norm:vec3<f32>, data:vec4<f32>, hinge:vec2<f32>, pose:vec3<f32>)->mat3x3<f32>{
 let a=pose.z*(max(fract(data.y+0.01)-0.01,0.0)/0.9);let ca=cos(a);let sa=sin(a);
 let dy=pos.y-hinge.y;let dz=pos.z-hinge.x;
 let y=hinge.y+dy*ca-dz*sa;let z=hinge.x+dy*sa+dz*ca;
 let ny=norm.y*ca-norm.z*sa;let nz=norm.y*sa+norm.z*ca;
 let k1=pose.x+select(-1e-4,1e-4,pose.x>=0.0);let t1=k1*z;
 let s1=sin(t1);let c1=cos(t1);let h1=sin(t1*0.5);
 let x1=h1*h1*2.0/k1+pos.x*c1;let z1=s1/k1-pos.x*s1;
 let nx1=norm.x*c1+nz*s1;let nz1=nz*c1-norm.x*s1;
 let k2=pose.y+select(-1e-4,1e-4,pose.y>=0.0);let t2=k2*z1;
 let c2=cos(t2);let s2=sin(t2);let h2=sin(t2*0.5);
 return mat3x3<f32>(vec3<f32>(x1,h2*h2*2.0/k2+y*c2,s2/k2-y*s2),vec3<f32>(nx1,ny*c2+nz1*s2,nz1*c2-ny*s2),vec3<f32>(0.0));
}`;

