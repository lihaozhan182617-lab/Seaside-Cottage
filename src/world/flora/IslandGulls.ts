/** COPY-READY RESEARCH DRAFT, intended destination src/world/flora/IslandGulls.ts.
 * In the 12 version copy gullsDraft.mjs/bottleSeaNoiseDraft.mjs next to it.
 * Never import the unchanged upstream film or soundscape builder.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, outputStruct, uniform, varying, vec4, wgslFn } from 'three/tsl';
import { shader } from '../../render/wgsl.ts';
import type { View } from '../../render/View.ts';
import type { World } from '../../sim/World.ts';
// @ts-ignore
import { gullGeometry, GULL_VERTEX, GULL_SHADE, makeGullPaths, setGullInstances } from './gullsDraft.mjs';
// @ts-ignore
import { rng } from './bottleSeaNoiseDraft.mjs';
export function createIslandGulls(view:View,world:World){
 const birds=makeGullPaths(rng(77)),geo=gullGeometry(THREE),n=birds.length;
 const attr=()=>new THREE.InstancedBufferAttribute(new Float32Array(n*4),4).setUsage(THREE.DynamicDrawUsage);
 const at=attr(),rot=attr(),lastAt=attr(),lastRot=attr();
 geo.setAttribute('aAt',at);geo.setAttribute('aRot',rot);geo.setAttribute('aPrevAt',lastAt);geo.setAttribute('aPrevRot',lastRot);geo.instanceCount=n;
 const now=uniform(world.time),before=uniform(world.time);
 const vertex=wgslFn(GULL_VERTEX);
 const v=(a:string,b:string,t:any)=>vertex({p:attribute('position','vec3'),flap:attribute('flap','float'),at:attribute(a,'vec4'),rot:attribute(b,'vec4'),time:t});
 const wp=varying(v('aAt','aRot',now),'vIslandGullWorld') as never;
 const previous=varying(v('aPrevAt','aPrevRot',before),'vIslandGullPrev') as never;
 const tint=varying(attribute('tint','vec3'),'vIslandGullTint');
 const m=new THREE.NodeMaterial();m.side=THREE.DoubleSide;
 m.vertexNode=cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp,1)) as never;
 const c=shader(GULL_SHADE,view.surfaces.base)({frame:view.frame,...{skyMap:view.surfaces.seeThrough.skyMap,cloudMap:view.surfaces.seeThrough.cloudMap,smp:view.surfaces.seeThrough.smp},wp,before:previous,tint}) as {element(i:number):never};
 m.fragmentNode=outputStruct(c.element(0),c.element(1)) as never;
 const mesh=new THREE.Mesh(geo,m);mesh.frustumCulled=false;mesh.castShadow=false;mesh.name='Island12_SilentGulls';
 setGullInstances(THREE,birds,at,rot,world.time);
 lastAt.array.set(at.array);lastRot.array.set(rot.array);lastAt.needsUpdate=lastRot.needsUpdate=true;
 let clock=world.time;
 const encode=()=>{
   if(world.time===clock)return;
   lastAt.array.set(at.array);lastRot.array.set(rot.array);lastAt.needsUpdate=lastRot.needsUpdate=true;
   before.value=clock;now.value=world.time;clock=world.time;
   setGullInstances(THREE,birds,at,rot,clock);
 };
 return {mesh,encode,count:n};
}
// App.create: before view.compile and only when world.scene.authored,
// const g=createIslandGulls(view,world);view.scene.add(g.mesh);view.extras.push(g);
// No audio; its encode accepts ignored encoder/profiler arguments and writes existing draw attributes.

