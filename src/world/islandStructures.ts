/** Stage04 static architectural/vegetation markers in Swash's own solid lighting and Rapier world. */
import { BufferGeometry, Float32BufferAttribute, BoxGeometry, Color, Matrix4, Quaternion, Vector3, type Mesh, type Material } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SolidSet } from '../render/Solids.ts';
import type { View } from '../render/View.ts';
import type { World } from '../sim/World.ts';
import type { Physics } from '../physics/Physics.ts';
import type { SolidAsset } from './Scenery.ts';
// @ts-ignore
import {makeActualFitPlanner} from './rocks/rockFitDraft.mjs';

const exclude=(name:string)=>name.startsWith('Terrain_')||name==='Canonical_SeaLevel_Proxy'||name.startsWith('Trail_');
function localGeometry(mesh:Mesh){
 const g=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone();
 for(const k of Object.keys(g.attributes))if(k!=='position'&&k!=='normal')g.deleteAttribute(k);
 if(!g.getAttribute('normal'))g.computeVertexNormals();
 g.applyMatrix4(mesh.matrixWorld);
 return g as BufferGeometry;
}
function recenter(g:BufferGeometry){g.computeBoundingBox();const c=g.boundingBox!.getCenter(new Vector3());g.translate(-c.x,-c.y,-c.z);return{g,m:new Matrix4().makeTranslation(c.x,c.y,c.z)}}
function surface(g:BufferGeometry){
 const a=g.getAttribute('position'),vertices=new Float32Array(a.count*3);for(let i=0;i<a.count;i++){vertices[i*3]=a.getX(i);vertices[i*3+1]=a.getY(i);vertices[i*3+2]=a.getZ(i)}
 const indices=g.index?Uint32Array.from(g.index.array):Uint32Array.from({length:a.count},(_,i)=>i);return{vertices,indices}
}
function hullPoints(g:BufferGeometry){g.computeBoundingBox();const b=g.boundingBox!,a=[];for(let x of [b.min.x,b.max.x])for(let y of [b.min.y,b.max.y])for(let z of [b.min.z,b.max.z])a.push(x,y,z);return Float32Array.from(a)}
// Exact bilinear read of the frozen near field before simulation edits, its actual texel centres.
function frozenBed(origin:Float32Array,x:number,z:number):number{
 const n=1024,df=72/n,u=Math.max(0,Math.min(n-1,(x+36)/df-.5)),v=Math.max(0,Math.min(n-1,(z+36)/df-.5)),i=Math.floor(u),j=Math.floor(v),h=Math.min(n-1,i+1),k=Math.min(n-1,j+1),a=u-i,b=v-j;
 const y=(i:number,j:number)=>origin[(j*n+i)*2];
 return (y(i,j)*(1-a)+y(h,j)*a)*(1-b)+(y(i,k)*(1-a)+y(h,k)*a)*b;
}
function smooth(a:number,b:number,x:number){const v=Math.max(0,Math.min(1,(x-a)/(b-a)));return v*v*(3-2*v)}
/** Seat only lower scan geometry into the original real inclined ground, with a capped small
 * deformation. Exact frozen physical body, upper face, xz vertices, UV and mesh topology remain.
 * The same function acts on all visible LODs and the raw shadow low mesh; no contact decal. */
function seatRock(asset:SolidAsset,m:Matrix4,proxyMinY:number,height:number,origin:Float32Array,scale:number){
 const p=new Vector3(),measure: {before:number;after:number;lower:boolean;upper:boolean;drop:number}[]=[];
 const transform=(g:BufferGeometry,record=false)=>{
  const clone=g.clone(),attr=clone.getAttribute('position');
  for(let i=0;i<attr.count;i++){
   p.set(attr.getX(i),attr.getY(i),attr.getZ(i)).applyMatrix4(m);
   const f=(p.y-proxyMinY)/height, gap=p.y-frozenBed(origin,p.x,p.z);
   const influence=1-smooth(.13,.36,f),drop=Math.min(.22,Math.max(0,gap+.055))*influence;
   if(drop>0)attr.setY(i,attr.getY(i)-drop/scale);
   if(record)measure.push({before:gap,after:gap-drop,lower:f<.22,upper:f>=.36,drop});
  }
  attr.needsUpdate=true;clone.computeVertexNormals(); const oldN=g.getAttribute("normal"),newN=clone.getAttribute("normal");if(oldN&&newN){for(let i=0;i<attr.count;i++){p.set(attr.getX(i),attr.getY(i),attr.getZ(i)).applyMatrix4(m);if((p.y-proxyMinY)/height>=.36)newN.setXYZ(i,oldN.getX(i),oldN.getY(i),oldN.getZ(i))}}clone.computeBoundingBox();clone.computeBoundingSphere();
  return clone;
 };
 const lods=asset.lods.map((g,i)=>transform(g,i===0)),low=transform(asset.low);
 const samples=measure.filter(m=>m.lower),before=samples.filter(x=>x.before<=.015).length,after=samples.filter(x=>x.after<=.015).length;
 const sorted=(k:'before'|'after')=>samples.map(x=>x[k]).sort((a,b)=>a-b);
 const q=(k:'before'|'after')=>{const a=sorted(k);return a[Math.floor((a.length-1)*.2)]};
 return {lods,low,contact:{sampleCount:samples.length,beforeWithin15mm:before,afterWithin15mm:after,beforeQ20:q('before'),afterQ20:q('after'),maxDrop:Math.max(0,...measure.map(x=>x.drop)),upperUnchanged:measure.filter(m=>m.upper).every(m=>m.drop===0)}};
}
export async function loadIslandStructures(view:View,world:World,physics:Physics,assets:SolidAsset[]){
 const data=world.scene.authored;if(!data)return null;
 const gltf=await new GLTFLoader().loadAsync('./island04/IslandWhitebox.glb');gltf.scene.updateMatrixWorld(true);
 const visuals=new Map<Material,BufferGeometry[]>(),collisionIds:Record<string,number>={},rendered:string[]=[],excluded:string[]=[];
 const fitRock=makeActualFitPlanner(assets),rockVisuals=new Map<string,{shape:ReturnType<typeof world.pool.addShape>;set:SolidSet}>(),rockFits:unknown[]=[],replacedPlantings:string[]=[];
 const meshes:Mesh[]=[];gltf.scene.traverse(o=>{if((o as Mesh).isMesh)meshes.push(o as Mesh)});
 function physical(name:string,geometry:BufferGeometry,water:boolean,resting=true){
  const {g,m}=recenter(geometry);
  let body;
  if(water){body=world.pool.addBody(world.pool.addShape([g],g),m.clone(),{fixed:true,castShadow:false});body.rests=resting;}
  const id=physics.addBody({kind:name.startsWith('Pier')?'wood':'rock',points:hullPoints(g),surface:surface(g),matrix:m,mass:3000,fixed:true,grabbable:false,body});
  collisionIds[name]=id;
 }
 for(const mesh of meshes){
  const name=mesh.name;
  // Stage06 replaces old house geometry with original room; foundation still owns physical support and water.
  if(exclude(name)||name.startsWith('Boat_')){excluded.push(name);continue}
  const replaced=name.startsWith('House_')||name.startsWith('Door_')||name.startsWith('Window_');
  if(replaced){excluded.push(name);if(name==='House_Foundation_Prism')physical(name,localGeometry(mesh),true);continue}
  const geom=localGeometry(mesh),mat=(Array.isArray(mesh.material)?mesh.material[0]:mesh.material) as Material;
  // Authored reserve meshes are replaced only visually. Old Rapier trunk/rock exactly
  // owns collision and hydraulic map; scan replacements have no extra physical body.
  if(name.startsWith('Tree_Crown_Reserve')||name.startsWith('Tree_Trunk_Reserve')||name.startsWith('Shrub_Reserve')){
   if(name.startsWith('Tree_Trunk'))physical(name,geom.clone(),false);
   replacedPlantings.push(name);geom.dispose();continue;
  }
  if(name.startsWith('Rock_Reserve')){
   physical(name,geom.clone(),true);
   geom.computeBoundingBox();const box=geom.boundingBox!;
   const candidate=fitRock({name,min:box.min.toArray(),max:box.max.toArray()})[0];
   if(!candidate||candidate.largestConservativeGapM>0.18)throw Error('No suitable original licensed scan for '+name);
   const asset=assets.find(a=>a.id===candidate.id)!;
   const scale=candidate.scale, turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),candidate.yawDeg*Math.PI/180);
   const m=new Matrix4().compose(new Vector3(...candidate.translation as [number,number,number]),turn,new Vector3(scale,scale,scale));
   const seat=seatRock(asset,m,box.min.y,candidate.dimensions[1],data.origin,scale);
   const shape=world.pool.addShape(seat.lods,seat.low);
   const visualMaterial=name==='Rock_Reserve_10'&&asset.id==='boulder_slab'&&asset.trialMaterial?asset.trialMaterial:asset.material;
   const v={shape,set:view.solids.add(new SolidSet(seat.lods,visualMaterial,shape.radius,1))};
   rockVisuals.set(name,v);
   const body=world.pool.addBody(v.shape,m,{fixed:true,castShadow:true});
   body.hydraulic=false;body.prints=false;
   v.set.add(body,[0.13+rockFits.length*.051,scale,asset.size,box.min.y<.55?.55:.20]);
   rockFits.push({name,proxy:{min:box.min.toArray(),max:box.max.toArray()},...candidate,contact:seat.contact,hullPhysical:collisionIds[name],visualOnly:true});
   rendered.push(name);geom.dispose();continue;
  }
  if(!visuals.has(mat))visuals.set(mat,[]);visuals.get(mat)!.push(geom);rendered.push(name);
  // Disjoint walls, slabs, real rock reserve and posts have exact static Rapier triangle faces.
  // Deck boards' tiny gaps use the approved continuous walk supports below, not duplicate collisions.
  const isStructure=name.startsWith('House_')||name.startsWith('Door_')||name.startsWith('Window_')||name.startsWith('Entry_Stair')||name.startsWith('Rock_Reserve')||name.startsWith('Pier_Pile')||name.startsWith('Tree_Trunk')||name.startsWith('Mooring_')||name==='Boat_8p2m_2p9m_Keel0p77_StaticProxy';
  if(isStructure){
   const water=name==='House_Foundation_Prism'||name.startsWith('Rock_Reserve')||name.startsWith('Pier_Pile')||name==='Boat_8p2m_2p9m_Keel0p77_StaticProxy';
   physical(name,geom.clone(),water,name!=='Boat_8p2m_2p9m_Keel0p77_StaticProxy');
  }
 }
 // Approved walking surfaces remain continuous over the joints of the actual dock planks.
 // No hydraulic top map on elevated decks; the grounded piles, not empty air, displace water.
 for(const s of data.collision.supports as any[]){
  if(s.kind==='rampX'&&s.name==='Pier ramp'){
   // The GLB top stays untouched: add only a buried closed wedge collider.
   // Exact approved top heights/bounds, true Rapier step-up, no hydraulic walls.
   const [x0,x1,z0,z1]=s.bounds,y0=s.startY,y1=s.endY,base=Math.min(y0,y1)-.15;
   const points=[x0,y0,z0,x1,y1,z0,x1,y1,z1,x0,y0,z1,x0,base,z0,x1,base,z0,x1,base,z1,x0,base,z1];
   const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(points,3));
   g.setIndex([0,2,1,0,3,2,4,5,6,4,6,7,4,0,1,4,1,5,5,1,2,5,2,6,6,2,3,6,3,7,7,3,0,7,0,4]);g.computeVertexNormals();
   physical('Pier_Approach_Ramp',g,false);continue;
  }
  if(!['Pier walkway','9m single berth'].includes(s.name))continue;
  const [x0,x1,z0,z1]=s.bounds,g=new BoxGeometry(x1-x0,.12,z1-z0).translate((x0+x1)/2,s.y-.06,(z0+z1)/2);
  physical(s.name,g,false);
 }
 const material=view.surfaces.solid({name:'island04_proxy',params:'',args:{},call:'',code:`
fn island04_proxy(local: vec3f,p:vec3f,n:vec3f,data:vec4f,wet:f32,pixel:vec4f)->Solid {
 return Solid(data.xyz,n,clamp(data.w,0.35,0.95),0.035,1.0);
}
`});
 for(const [mat,list] of visuals){
  const combined=mergeGeometries(list,false);if(!combined)throw Error('Island whitebox geometry merge failed '+mat.name);
  const {g,m}=recenter(combined),shape=world.pool.addShape([g],g),body=world.pool.addBody(shape,m,{fixed:true});
  body.hydraulic=false;body.prints=false; // visual/shadow only; real separate structures above own physics/solid map.
  const set=view.solids.add(new SolidSet([g],material,shape.radius,1));
  const c=(mat as Material & {color?:Color}).color??new Color(.55,.55,.55);
  set.add(body,[c.r,c.g,c.b,.82]);
 }
 // The original fixed objects keep deformable sand out of foundations, rocks and piles via BodyMaps.
 world.sand.settle();
 return {rendered,excluded,collisionIds,materialGroups:visuals.size,staticBoat:false,rockFits,replacedPlantings,routeData:data.layout.routes};
}

