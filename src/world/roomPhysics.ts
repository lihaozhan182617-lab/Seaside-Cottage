/** Metric integration of the original R188 stage34 collision definition into the single Swash/Rapier world.
 * Source polygons are Blender XY == GLTF [x,-z], heights in room-local metres.
 * The original Threshold is intentionally room-only, a full-height invisible barrier.
 * In an island house it is retired; the existing 04 physical foundation/threshold provides floor support.
 */
import {Matrix4,Object3D,ShapeUtils,Vector2,Vector3} from 'three/webgpu';
import type {Physics} from '../physics/Physics.ts';

export interface R188Shape{ id:string; node:string|null; dynamic:boolean; polygon:number[][]; vertical:number[]; rest?:number[] }
export interface R188Collision{ version:number; units:string; plane:string; room:number[]; radius:number; eye:number; bodyHeight:number; maxStep:number; spawn:number[]; shapes:R188Shape[]; threshold?:string }
export interface RoomVisitor {x:number;y:number;z:number;radius?:number;height?:number}
export const ROOM_RADIUS=.16;
export const ROOM_METRIC={width:3.2,depth:4.2,height:2.6,wall:.25,eye:1.56,bodyHeight:1.78,opening:[.485,1.385] as [number,number],topDoor:2.1};
export const ROOM_TRANSLATION=[-4.770313169806236,1.48,10.288160659982975] as const;
export function approvedRoomMatrix(){return new Matrix4().makeTranslation(...ROOM_TRANSLATION)}
export function roomMatrixFromLayout(layout:{house:{centerXZ:number[];floorY:number;interiorWHDepth:number[]}}){
 const {centerXZ:c,interiorWHDepth:[w,h,d],floorY}=layout.house;
 if(w!==3.2||h!==2.6||d!==4.2||Math.abs(floorY-1.48)>1e-7)throw Error('Unapproved room metric dimensions');
 const m=new Matrix4().makeTranslation(c[0]-w*.5,floorY,c[1]+d*.5);
 if(m.elements.slice(12,15).some((x,i)=>Math.abs(x-ROOM_TRANSLATION[i])>1e-7))throw Error('Unapproved room location');
 return m;
}
export function roomNode(model:Object3D,name:string):Object3D{
 let user:Object3D|undefined;model.traverse(n=>{if(!user&&n.userData.name===name)user=n});
 const exact=model.getObjectByName(name);const safe=model.getObjectByName(name.replace(/[\s]/g,'_'));
 const found=user??exact??safe;if(!found)throw Error('Missing original R188 anchor: '+name);return found;
}
function box(id:string,x0:number,x1:number,zPlan0:number,zPlan1:number,y0:number,y1:number):R188Shape{
 return {id,node:null,dynamic:false,polygon:[[x0,zPlan0],[x1,zPlan0],[x1,zPlan1],[x0,zPlan1]],vertical:[y0,y1]};
}
function area(poly:number[][]){let s=0;for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length];s+=a[0]*b[1]-a[1]*b[0]}return s*.5}
/** 04 has a 250 mm exterior shell around the untouched 34 100 mm interior wall.
 * Replace (not stack) original walls with same internal faces and the approved exterior.
 * North is a single non-rendered collision pane/wall: glazing, sill, lintel and jambs all stop hands/visitor.
 * South has the exact ORIGINAL 900 mm opening plus true 2.1 m head, not 04's 22mm offset whitebox.
 */
export function roomCollisionShapes(def:R188Collision){
 if(def.units!=='metre'||def.room.join(',')!=='3.2,4.2,2.6'||def.radius!==ROOM_RADIUS||def.shapes.length!==22||new Set(def.shapes.map(s=>s.id)).size!==22||!def.threshold?.startsWith('Room-only'))throw Error('Unexpected original R188 collision contract');
 const [l,r]=ROOM_METRIC.opening,w=ROOM_METRIC.wall;
 const replacements:Record<string,R188Shape>={
  West:box('West',-w,0,-w,4.2+w,0,2.6),
  East:box('East',3.2,3.2+w,-w,4.2+w,0,2.6),
  North:box('North',0,3.2,4.2,4.2+w,0,2.6),
  'South.L':box('South.L',0,l,-w,0,0,2.6),
  'South.R':box('South.R',r,3.2,-w,0,0,2.6)
 };
 const live=def.shapes.filter(s=>s.id!=='Threshold').map(s=>replacements[s.id]??s);
 live.push(box('DoorHeader06',l,r,-w,0,2.1,2.6),box('Ceiling06',-w,3.2+w,-w,4.2+w,2.6,2.70));
 return {live,retired:['Threshold'],adapted:Object.keys(replacements),added:['DoorHeader06','Ceiling06']};
}
/** A watertight prism triangulates the exact original (possibly concave) footprint rather than its AABB.
 * Rapier uses the surface mesh, not the coarse convex hull used only for mass properties on fixed objects.
 */
export function prism(shape:R188Shape){
 let poly=shape.polygon.map(p=>p.slice());if(poly.length<3||Math.abs(area(poly))<1e-8||shape.vertical[1]-shape.vertical[0]<1e-6||poly.flat().concat(shape.vertical).some(x=>!Number.isFinite(x)))throw Error('Bad room prism '+shape.id);
 if(area(poly)<0)poly.reverse();
 const n=poly.length,v=new Float32Array(n*6),idx:number[]=[];
 for(let k=0;k<2;k++)for(let i=0;i<n;i++){v[(i+k*n)*3]=poly[i][0];v[(i+k*n)*3+1]=shape.vertical[k];v[(i+k*n)*3+2]=-poly[i][1]}
 const tri=ShapeUtils.triangulateShape(poly.map(p=>new Vector2(p[0],p[1])),[]);
 if(tri.length!==n-2)throw Error('Room shape triangulation incomplete: '+shape.id);
 for(let [a,b,c] of tri){
  const p=poly[a],q=poly[b],r=poly[c];if((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])<0)[b,c]=[c,b];
  idx.push(a,c,b,a+n,b+n,c+n);
 }
 for(let i=0;i<n;i++){let j=(i+1)%n;idx.push(i,j,j+n,i,j+n,i+n)}
 return {vertices:v,indices:Uint32Array.from(idx),poly};
}
interface Part{shape:R188Shape;node:Object3D|null;restInv:Matrix4|null;id:number;last:Matrix4}
type RoomSink=Pick<Physics,'addBody'|'placeBody'|'engine'|'rigidOf'|'castBody'>;
export class RoomPhysics{
 readonly parts:Part[]=[];
 readonly info:{sourceCount:number;collisionIds:Record<string,number>;dynamic:string[];retired:string[];adapted:string[];added:string[];foundation:'stage04 existing physical slab';roomTranslation:number[]};
 readonly inverse:Matrix4;
 constructor(readonly physics:RoomSink,readonly model:Object3D,readonly def:R188Collision,readonly roomMatrix:Matrix4=approvedRoomMatrix()){
  this.inverse=roomMatrix.clone().invert();model.updateWorldMatrix(true,true);
  const shapes=roomCollisionShapes(def),ids:Record<string,number>={};
  // Root is already translated by renderer. Detect accidental double transforms early on the most precise anchor.
  const door=roomNode(model,'DoorPivot'),expected=new Vector3(.507,0,.107).applyMatrix4(roomMatrix),actual=door.getWorldPosition(new Vector3());
  if(expected.distanceTo(actual)>.001)throw Error('Door pivot must retain source pose and room-root placement, distance='+actual.distanceTo(expected));
  for(const shape of shapes.live){
   const node=shape.node?roomNode(model,shape.node):null,restInv=node&&shape.rest?new Matrix4().fromArray(shape.rest).invert():null;
   const last=node&&restInv?node.matrixWorld.clone().multiply(restInv):roomMatrix.clone();
   // Never use a visible room collider as hydraulic sand solid/FFT plane. Existing foundation alone protects the bed.
   const mesh=prism(shape),id=physics.addBody({kind:'rock',points:mesh.vertices,surface:mesh,matrix:last,fixed:true,mass:3000,grabbable:false});
   ids[shape.id]=id;this.parts.push({shape,node,restInv,id,last:last.clone()});
  }
  this.info={sourceCount:def.shapes.length,collisionIds:ids,dynamic:this.parts.filter(p=>p.shape.dynamic).map(p=>p.shape.id),retired:shapes.retired,adapted:shapes.adapted,added:shapes.added,foundation:'stage04 existing physical slab',roomTranslation:roomMatrix.elements.slice(12,15)};
  physics.engine.world.propagateModifiedBodyPositionsToColliders();
 }
 private matrix(part:Part){if(part.node&&part.restInv){part.node.updateWorldMatrix(true,false);return part.node.matrixWorld.clone().multiply(part.restInv)}return this.roomMatrix}
 /** Visual animation current transform and real Rapier collider agree. Only changed anchored dynamic bodies move. */
 sync():number{
  let changed=0;for(const part of this.parts){if(!part.shape.dynamic)continue;const matrix=this.matrix(part);if(matrix.equals(part.last))continue;
   this.physics.placeBody(part.id,matrix);part.last.copy(matrix);changed++
  }
  if(changed)this.physics.engine.world.propagateModifiedBodyPositionsToColliders();
  return changed;
 }
 private readonly shapeCache=new Map<number,{m:Matrix4;poly:number[][];minY:number;maxY:number}>();
 private footprint(part:Part){
   const m=part.shape.dynamic?this.matrix(part):part.last,cache=this.shapeCache.get(part.id);
   if(cache&&cache.m.equals(m))return cache;
   const q=new Vector3(0,part.shape.vertical[0],0).applyMatrix4(m),r=new Vector3(0,part.shape.vertical[1],0).applyMatrix4(m);
   const poly=part.shape.polygon.map(([x,y])=>{let v=new Vector3(x,part.shape.vertical[0],-y).applyMatrix4(m);return[v.x,v.z]});
   const value={m:m.clone(),poly,minY:Math.min(q.y,r.y),maxY:Math.max(q.y,r.y)};
   this.shapeCache.set(part.id,value);return value;
 }
 /** Exact signed clearance from the *physical* radius, not an AABB or a margin.
  * Used by the original narrow path assist and live anti-pinch. Both use one authored polygon.
  */
 clearance(visitor:RoomVisitor,only?:readonly string[]):{gap:number;id:string|null}{
   const rad=visitor.radius??ROOM_RADIUS,height=visitor.height??ROOM_METRIC.bodyHeight;
   let gap=Infinity,id:string|null=null;
   for(const p of this.parts){
    if(only&&!only.includes(p.shape.id))continue;
    const f=this.footprint(p);
    if(visitor.y+height<=f.minY||visitor.y>=f.maxY)continue;
    const d=signedPolygonDistance(visitor.x,visitor.z,f.poly)-rad;
    if(d<gap){gap=d;id=p.shape.id}
   }
   return {gap,id};
 }
 /** Original anti-pinch tolerance retained (0.1mm squared difference from physical radius). */
 hitVisitor(visitor:RoomVisitor,only?:readonly string[]):string|null{
   const {gap,id}=this.clearance(visitor,only);
   const rad=visitor.radius??ROOM_RADIUS;
   return gap<Math.sqrt(Math.max(0,rad*rad-1e-7))-rad?id:null;
 }
 /** Exterior doorway must also have a real physical ray to the leaf/opening, not just
  * a sight line against the thinner original interior mesh. The authoritative 04/06 shell
  * or another solid near the door may occlude it. A hit on the actual moving leaf is valid.
  */
 canReachDoor(origin:{x:number;y:number;z:number},direction:{x:number;y:number;z:number},distance:number):boolean{
   const hit=this.physics.castBody(origin,direction,Math.max(0,distance-.025));
   return !hit||hit.body===this.info.collisionIds.DoorPivot;
 }
 /** Exactly 12 sampled poses, same conservative path checks as the R188 original.
  * Apply visual candidate transforms only; restore them without updating/advancing Rapier until accepted.
  */
 sweepBlocked(ids:readonly string[],visitor:RoomVisitor,apply:(t:number)=>void,restore:()=>void):boolean{
  try{for(let i=1;i<=12;i++){apply(i/12);if(this.hitVisitor(visitor,ids))return true}return false}finally{restore()}
 }
 toRoom(x:number,y:number,z:number){return new Vector3(x,y,z).applyMatrix4(this.inverse)}
 isInterior(x:number,y:number,z:number){const p=this.toRoom(x,y,z);return p.x>=0&&p.x<=3.2&&p.z>=-4.2&&p.z<=0&&p.y>=-.02&&p.y<=2.6}
 /** A sand/water/foot imprint targeting the underlying structural foundation must be rejected.
  * This gates control-originated brush/foot/source only; never invents a new water plane or rewrites physical reads.
  */
 isProtectedSand(x:number,z:number,radius=0){const p=this.toRoom(x,0,z),w=ROOM_METRIC.wall;return p.x+radius>=-w&&p.x-radius<=3.2+w&&p.z+radius>=-4.2-w&&p.z-radius<=w}
}
export function signedPolygonDistance(x:number,z:number,poly:number[][]):number{
 let inside=false,near=Infinity;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[j],b=poly[i],dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz,t=l?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/l)):0;
  near=Math.min(near,(x-a[0]-t*dx)**2+(z-a[1]-t*dz)**2);
  if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return Math.sqrt(near)*(inside?-1:1);
}
export function circleIntersectsPolygon(x:number,z:number,r:number,poly:number[][]):boolean{return signedPolygonDistance(x,z,poly)<Math.sqrt(Math.max(0,r*r-1e-7));}
export function installRoomPhysics(physics:RoomSink,model:Object3D,def:R188Collision,roomMatrix=approvedRoomMatrix()){return new RoomPhysics(physics,model,def,roomMatrix)}
