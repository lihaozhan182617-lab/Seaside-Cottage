/** Authored exterior mesh, same world coordinate space, meter-authored glTF.
 * Immutable authoring GLB stays exact. Merge only identical material/attribute layouts for lower draw calls.
 */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Group, Mesh, type Material, type BufferGeometry, type Object3D } from 'three/webgpu';
import type { RoomLighting } from '../render/RoomLighting.ts';
export async function mountHouseExterior(scene:Object3D,lighting:RoomLighting,base='./house-exterior/') {
 const g=await new GLTFLoader().loadAsync(base+'R188_HouseExterior06.glb');
 const source=g.scene;source.updateMatrixWorld(true);
 const root=new Group();root.name='R188_HouseExterior_06';
 const buckets=new Map<string,{material:Material,geometries:BufferGeometry[]}>();
 let meshes=0,triangles=0;
 source.traverse(o=>{
   const m=o as Mesh;if(!m.isMesh)return;
   if(Array.isArray(m.material))throw Error('Exterior expected single material primitive: '+m.name);
   meshes++;triangles+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3;
   let geometry=m.geometry.clone();
   geometry.applyMatrix4(m.matrixWorld);
   const key=m.material.uuid+'|'+Object.keys(geometry.attributes).sort().join(',')+'|'+(geometry.index?'i':'u');
   let b=buckets.get(key);if(!b){b={material:m.material,geometries:[]};buckets.set(key,b)}
   b.geometries.push(geometry);
 });
 let combined=0;
 for(const b of buckets.values()){
  const merged=mergeGeometries(b.geometries,false);
  if(!merged)throw Error('Exterior PBR material merge failed '+b.material.name);
  const m=new Mesh(merged,b.material);m.name='Exterior_'+b.material.name;root.add(m);combined++;
  for(const a of b.geometries)a.dispose()
 }
 const materials=lighting.configureExterior(root);
 scene.add(root);root.updateMatrixWorld(true);
 return {root,metrics:{sourceMeshes:meshes,visibleDrawMeshes:combined,triangles,materials}};
}
