// Tidewater (MIT) © 2026 DRG Software Solutions LLC.
// Original FishGeometry and FishSpecies, displayed in Island's own world and existing GPU renderer.
import { Group, Mesh, MeshPhysicalNodeMaterial, Vector2, Vector3, Vector4, Matrix4, Color, DoubleSide } from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, modelWorldMatrix, modelNormalMatrix, varying, positionView, positionWorld, screenCoordinate, float, uniform, vec4, wgsl, wgslFn } from 'three/tsl';
import { fishGeometry } from './fishVisualSource/FishGeometry.js';
import { PATTERN, SPECIES, SKIN } from './fishVisualSource/FishSpecies.js';
import { FISH_HELPERS, FISH_SURFACE } from './fishVisualSource/fishSkinShaders.js';

import {landingPose,bendPoint,gillAnchor,jawHinge,WGSL} from './landedPose.mjs';
const landingNode=wgslFn(WGSL),poseUniforms=new Map();
const gillBasis=new Matrix4().makeBasis(new Vector3(0,0,1),new Vector3(1,0,0),new Vector3(0,1,0));
export const FISH_VISUAL_IDS = Object.freeze(['silverside','mullet','needlefish','sergeant','grunt','yellowtail','chromis','tang','wrasse','parrot','angel','jack','barracuda','grouper','redSnapper','tuna','mahi','tarpon']);
const valid=new Set(FISH_VISUAL_IDS),geometries=new Map(),materials=new Map();
const shade=wgslFn(FISH_SURFACE,[wgsl(FISH_HELPERS)]);
const finMask=wgslFn(/* wgsl */ 'fn islandFishFinMask(d:vec4<f32>,pixel:vec2<f32>)->bool{let part=floor(d.y+0.01);let fin=part>0.5&&part<6.5;let ray=1.0-smoothstep(0.07,0.14,abs(fract(d.w+0.5)-0.5));let alpha=select(1.0,max(mix(0.9,0.55,smoothstep(0.25,1.0,d.z)),ray),fin);let n=fract(52.9829189*fract(dot(pixel,vec2f(0.06711056,0.00583715))));return n<alpha;}');
function skinRows(id) {
 const S=SPECIES[id],K=SKIN[id],L=S.body;
 const c=(rgb,w)=>{let color=new Color(rgb);return new Vector4(color.r,color.g,color.b,w)};
 return [
  c(K.back,S.metal*.55),c(K.flank,S.irid),c(K.belly,K.rough),c(K.fin,S.mouth.tip),c(K.edge,S.scales),c(S.iris,S.scaleVis),
  new Vector4(.5-S.eye.u*L,S.eye.y,S.eye.r,.5-S.opercle*L),
  new Vector4(S.lateral,S.arch,.5-S.mouth.corner*L,S.mouth.y)
 ];
}
function materialFor(id){
 let m=materials.get(id);
 if(m)return m;
 const S=SPECIES[id],K=SKIN[id],aData=attribute('aData','vec4'),colorRows=skinRows(id),args={};
 colorRows.forEach((r,k)=>args['argR'+k]=uniform(r));
 // Same anatomy/skin table and prop shader as Tidewater. Surface units are scaled by the actual model.
 const rest=attribute('position','vec3'),pose=uniform(new Vector3()),hinge=uniform(new Vector2(...jawHinge(S)));
 poseUniforms.set(id,pose);
 const posed=landingNode({pos:rest,norm:attribute('normal','vec3'),data:aData,hinge,pose}).toVar();
 const out=shade({
   argData:aData,argLocal:varying(rest),argWorld:positionWorld,argViewPosition:positionView,
   argNormal:varying(modelNormalMatrix.mul(posed.element(1))).normalize(),argViewDir:cameraPosition.sub(positionWorld).normalize(),
   argPattern:float(PATTERN[id]),argSeed:float(.37),argLength:modelWorldMatrix.element(0).xyz.length(),
   argFlags:uniform(new Vector4(.08,1,0,0)),...args
 }).toVar();
 const c=out.element(0),n=out.element(1),g=out.element(2),cc=out.element(3);
 m=new MeshPhysicalNodeMaterial({name:'TidewaterFish-'+id,side:DoubleSide,roughness:K.rough,metalness:S.metal*.55});
 m.positionNode=posed.element(0);m.colorNode=c.xyz;m.roughnessNode=c.w.clamp(0,1);m.metalnessNode=n.w.clamp(0,1);
 m.normalNode=cameraViewMatrix.mul(vec4(n.xyz,0)).xyz;
 m.specularIntensityNode=g.w.clamp(0,1);m.clearcoatNode=cc.x.clamp(0,1);m.clearcoatRoughnessNode=cc.y.clamp(0,1);
 // Tidewater uses a custom forward light-transmission channel. Island's existing renderer has no such channel:
 // preserve its fin tint as low-energy fill and model the thin membrane by the original stochastic coverage.
 // Avoid a second scene/transmission texture (no extra render pass or sampler).
 m.emissiveNode=g.xyz.mul(.08);
 m.maskNode=finMask({d:aData,pixel:screenCoordinate.xy});
 m.userData.tidewater={species:id,pattern:PATTERN[id],skin:colorRows.map(v=>v.toArray()),originalGeometry:true,thinFinCoverage:'original spatial dither; static in Island catch card'};
 materials.set(id,m);return m;
}
function geometryFor(id){
 let geo=geometries.get(id);
 if(!geo){
  geo=fishGeometry(SPECIES[id],{lod:0,pose:'swim',mouth:true,eyes:true});
  geo.computeBoundingBox();
  geo.name='TidewaterFishGeometry-'+id;geometries.set(id,geo);
 }
 return geo;
}
/** Warm source geometry and material graph caches on CPU; no second renderer or GPU request. */
export function warmFishVisual(){
 for(const id of FISH_VISUAL_IDS){geometryFor(id);materialFor(id)}
 return {species:geometries.size,materials:materials.size,triangles:[...geometries.values()].reduce((s,g)=>s+g.index.count/3,0)};
}
/** A separate transform instance sharing immutable source caches. The hook origin is the fish's
 * snout: +Y points from tail toward nose, all visual extent is -Y, exact requested total length in meters.
 * Scene removal must not dispose shared geometry/material; just remove the returned Group. */
export function createFishVisual(speciesId,lengthM){
 if(!valid.has(speciesId))throw new RangeError('Unknown Tidewater catch species: '+speciesId);
 if(!Number.isFinite(lengthM)||lengthM<=0)throw new RangeError('Fish length (meters) must be finite and positive');
 const geometry=geometryFor(speciesId),material=materialFor(speciesId),mesh=new Mesh(geometry,material);
 const bounds=geometry.boundingBox,sourceLength=bounds.max.z-bounds.min.z;
 const scale=lengthM/sourceLength;
 mesh.scale.setScalar(scale);mesh.rotation.x=-Math.PI/2;mesh.position.y=-bounds.max.z*scale;
 mesh.name='Fish-'+speciesId;mesh.castShadow=false;mesh.receiveShadow=true;
 const group=new Group();group.name='Catch-'+speciesId;group.add(mesh);
 group.userData={fish:true,speciesId,lengthM,anchor:'snout',headAxis:'+Y',sharedResources:true};
 return group;
}
/** Source gill frame + deformed anchor; skins, geometry and device are shared. */
export function poseCatch(group,mouth,camera,t){
 const id=group.userData.speciesId,mesh=group.children[0],a=gillAnchor(SPECIES[id]),f=landingPose(t);
 poseUniforms.get(id).value.set(f.curl,f.sag,f.jaw);mesh.quaternion.setFromRotationMatrix(gillBasis);
 const bent=bendPoint(...a,f.curl,f.sag);
 mesh.position.fromArray(bent).multiplyScalar(-mesh.scale.x).applyQuaternion(mesh.quaternion);
 group.position.copy(mouth);group.rotation.set(0,Math.atan2(camera.x-mouth.x,camera.z-mouth.z)+f.swing,0);
 Object.assign(group.userData,{anchor:'gill',gill:a,bentAnchor:bent,curl:f.curl,sag:f.sag,jaw:f.jaw,swing:f.swing,t});
}
export function stillFish(id){
 const p=poseUniforms.get(id).value,old=p.clone();p.set(0,0,0);return ()=>p.copy(old);
}
/** Readonly cache diagnostics for CPU QA. */
export function fishVisualCacheStats(){return{geometryCount:geometries.size,materialCount:materials.size}}
