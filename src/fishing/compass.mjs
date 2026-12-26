// From pinned local Tidewater MIT Minimap.update. Island has no shops, terrain bake or finder.
// Coordinates are real world metres. Positive x is east, -z is north (layout.north).
export function compassBasis(matrix){let x=-matrix[8],z=-matrix[10],l=Math.hypot(x,z);if(l<1e-4){x=0;z=-1}else{x/=l;z/=l}return{x,z,rx:-z,rz:x,heading:(Math.atan2(x,-z)*180/Math.PI+360)%360}}
export function marker(b,origin,target,maxRadiusM=45){
 if(!target||![target.x,target.z].every(Number.isFinite))return null;
 const dx=target.x-origin.x,dz=target.z-origin.z,metres=Math.hypot(dx,dz),sx=dx*b.rx+dz*b.rz,sy=-(dx*b.x+dz*b.z),k=metres>maxRadiusM?maxRadiusM/metres:1;
 return {sx:sx*k/maxRadiusM,sy:sy*k/maxRadiusM,relative:Math.atan2(sx,-sy),metres,edge:metres>maxRadiusM}
}
export function points(layout,boat){const d=layout?.house?.door,p=layout?.pier;return {home:d?{x:d.xCenter,z:d.zPlane}:null,dock:p?{x:p.headX,z:p.centerZ}:null,boat:boat?.pos??null}}
