// @ts-nocheck
/** Stage06 room component. Loads the original Stage34 bytes and shares the host Swash renderer, scene, clock and sun. */
import * as T from 'three/webgpu';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {assembleRoom} from './assembly.ts';
import {mountFishingBook} from './fishing-book.ts';
import {loadRoomField,ROOM_TRANSLATION,BLIND_DEFAULT} from './field.ts';
import {loadRoomScans,makeMaterialPort,toRoomNodeMaterial,roomMaterialMRT} from './materials.ts';
import {RoomLightMix07,mountRoomLightControls} from './interaction-contract07.ts';
export {ROOM_TRANSLATION,toRoomNodeMaterial,roomMaterialMRT};
export const ASSET_BASENAMES={display:'details/display_compute30.glb',input:'details/input27.glb',accessories:'details/desktop_accessories27.glb',livedin:'details/livedin28.glb',cabinet:'details/cabinet32.glb',sofa:'details/sofa33.glb',pile:'details/pile-chair34.glb',seams:'details/R188_details.glb'};
const requireOK=(ok,info)=>{if(!ok)throw Error('R188 06 room: '+info)};
const norm=n=>n.replaceAll(' ','_');
const defaultState={BedLamp:true,TaskLamp:false,CeilingLamp:true,Monitor:true,Blind:false,Tilt:false};
function found(root,name){return root.getObjectByName(name)||root.getObjectByName(norm(name))}
async function readVariants(g){
 const parser=g.parser,ext='KHR_materials_variants',labels=parser.json.extensions?.[ext]?.variants;
 requireOK(labels?.length===2,'two authored variant labels');
 const pending=[];g.scene.traverse(o=>{if(!o.isMesh)return;const ref=parser.associations.get(o);if(!ref||ref.meshes===undefined)return;const primitive=parser.json.meshes[ref.meshes]?.primitives[ref.primitives??0],v=primitive?.extensions?.[ext];if(!v)return;
  pending.push((async()=>{const mapping=v.mappings.find(m=>m.variants.includes(1));requireOK(mapping,'second original material mapping '+o.name);const first=o.material,second=await parser.getDependency('material',mapping.material);o.material=second;parser.assignFinalMaterial(o);const result={o,pair:[first,o.material]};o.material=first;return result})())
 });
 const choices=await Promise.all(pending);requireOK(choices.length===3,'three variant receivers: '+choices.length);return {choices,labels};
}
function lightmapCharts(model,manifest,choices){
 model.updateMatrixWorld(true);const charts=[],worldP=new T.Vector3();
 model.traverse(o=>{if(!o.isMesh)return;
  if(o.userData.r188Lightmap){const a=o.geometry.getAttribute('uv1');requireOK(a,'static UV1 '+o.name);for(let i=0;i<a.count;i++)a.setX(i,a.getX(i)*.75);a.needsUpdate=true;o.userData.room34StaticKind='static';charts.push(o.name);const choice=choices.find(c=>c.o===o);const mats=choice?choice.pair:(Array.isArray(o.material)?o.material:[o.material]);for(const m of mats)if(m.aoMap){m.aoMap.repeat.x=4/3;m.aoMap.updateMatrix();m.aoMap.needsUpdate=true;}}
  else{const rec=manifest.staticReceivers.find(r=>norm(r.name)===norm(o.userData.name||o.name));if(rec){const p=o.geometry.attributes.position,uv=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){worldP.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld);uv[i*2]=(3+.015+.97*T.MathUtils.clamp((worldP.x-rec.min[0])/(rec.max[0]-rec.min[0]),0,1))/4;uv[i*2+1]=1-(rec.chart+.015+.97*T.MathUtils.clamp((-worldP.z-rec.min[1])/(rec.max[1]-rec.min[1]),0,1))/2;}o.geometry.setAttribute('uv1',new T.BufferAttribute(uv,2));o.userData.room34StaticKind='top';charts.push(o.name)}}
 });
 requireOK(charts.length===5,'preserve original five RGBM receiver batches; '+charts);return charts
}
function containsRetired(o){for(let a=o;a;a=a.parent)if(a.userData&&Object.keys(a.userData).some(k=>k.startsWith('r188Retired')&&a.userData[k]))return true;return false}
function makePoint(parent,name,p,hex,watts){
 const l=new T.PointLight(hex,watts,6,2);l.name=name;l.position.fromArray(p);l.castShadow=false;parent.add(l);return l
}
export async function mountRoom({scene,renderer,transform={translation:ROOM_TRANSLATION,scale:1},assetBase='./room34/',sun=null,camera=null,variant=1,loader=new GLTFLoader(),textureLoader=new T.TextureLoader(),get=null,environment=null,enableStudioProbe=false,onProgress=null}={}){
 requireOK(scene?.isScene,'one existing host scene required');requireOK(renderer,'host renderer required');requireOK(Number(transform?.scale??1)===1,'original approved metre scale 1 only');
 const tr=transform?.translation??ROOM_TRANSLATION;requireOK(tr.length===3&&tr.every(Number.isFinite),'invalid room translation');
 const base=assetBase.endsWith('/')?assetBase:assetBase+'/';
 const read=get??(async(name,kind)=>{const r=await fetch(base+name);if(!r.ok)throw Error('Room34 '+name+' '+r.status);return r[kind]()});
 onProgress?.('room34 data');
 const [g,loaded,rig,field,scans]=await Promise.all([
  loader.loadAsync(base+'R188.glb'),
  Promise.all(Object.entries(ASSET_BASENAMES).map(async([k,url])=>[k,await loader.loadAsync(base+url)])),
  read('details/chair34-rig.json','json'),loadRoomField({base,translation:tr,textureLoader,get:read}),loadRoomScans({base,textureLoader,get:read})
 ]);
 const assets=Object.fromEntries(loaded),model=g.scene,collisionDef=g.parser.json.asset.extras.r188Collision;
 requireOK(collisionDef?.shapes?.length===22&&collisionDef.room?.join(',')==='3.2,4.2,2.6','approved 22 original collision shapes');
 const {choices,labels}=await readVariants(g),charts=lightmapCharts(model,field.manifest,choices);
 const assembly=await assembleRoom(g,assets,rig,camera);
 const fishingBook=mountFishingBook(model);
 const root=new T.Group();root.name='R188_Stage34_RoomLocal';root.add(model);root.position.fromArray(tr);
 // Original physical lamp locations in the actual room-local axes. No added sun / sky / ambient light.
 const localLights={ceiling:makePoint(root,'Room_CeilingLight',[1.65,2.13,-1.75],0xffb779,2.088),bed:makePoint(root,'Room_BedLight',[1.45,.8,-3.95],0xffa35d,.504),desk:makePoint(root,'Room_DeskLight',[.29,1.01,-2.37],0xffd7af,0)};
 const lightList=[...(sun?[sun]:[]),...Object.values(localLights)];
 const mp=makeMaterialPort({renderer,field,scans,lightList,environment});
 // Register every actual original/supplemental mesh once, retain names and userData; hide retired draw meshes and shadows.
 let visibleMeshes=0,triangles=0,meshNodes=0;
 model.traverse(o=>{if(!o.isMesh)return;meshNodes++;const r=containsRetired(o);if(r){o.visible=false;o.castShadow=false;o.receiveShadow=false;return}
  const a=Array.isArray(o.material)?o.material:[o.material],b=a.map(m=>mp.convert(o,m));o.material=Array.isArray(o.material)?b:b[0];
  o.castShadow=b.every(m=>!m.transparent)&&!b.some(m=>/PC34_LiftedLoops|M28_(Art_|Print_|Spine_|OriginalRecordLabel|GalleryAcrylic)/.test(m.name));o.receiveShadow=b.every(m=>!m.transparent);
  if(o.visible){visibleMeshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3}
 });
 // Original three KHR variants remain real original texture/material pairs with their scanned microstructure.
 for(const c of choices){c.pair=c.pair.map(m=>mp.convert(c.o,m));c.o.material=c.pair[0]}
 root.updateMatrixWorld(true);
 scene.add(root);root.updateMatrixWorld(true);
 let activeVariant=1,roomState={...defaultState},phase={...Object.fromEntries(Object.entries(defaultState).map(([k,v])=>[k,+v]))};
 const emitter=(group,suffix)=>found(model,group)?.children.find(c=>c.isMesh&&c.name.endsWith(suffix))?.material;
 const bedM=emitter('BedLamp','蘑菇罩'),taskM=emitter('TaskLamp','灯泡'),topM=emitter('CeilingLamp','吸顶灯');
 const emitters=[bedM,taskM,topM];requireOK(emitters.every(Boolean),'three actual emissive lamp meshes');
 const lcdM=assembly.lcd.material;
 const rail=found(model,'LiftRail'),slat=found(model,'Slat00'),door=found(model,'DoorPivot');
 const lampIDs=['CeilingLamp','BedLamp','TaskLamp'],lamps=[localLights.ceiling,localLights.bed,localLights.desk],lampEmitters=[topM,bedM,taskM],directBase=[2.088,.504,2.38],emissionBase=[1.2,1.6,2.2];
 const lightMix=new RoomLightMix07(),lampBase=[localLights.ceiling.color.clone(),localLights.bed.color.clone(),localLights.desk.color.clone()],emissiveBase=[topM.emissive.clone(),bedM.emissive.clone(),new T.Color(0xffdb98)];
 function setRoomState(state,ph,dt=0){roomState={...roomState,...state};phase={...phase,...ph};
  const f=k=>T.MathUtils.clamp(Number(phase[k]??Number(roomState[k])),0,1);
  const mix=lightMix.snapshot();
  for(let i=0;i<3;i++){
   const w=mix.weights[i+1],c=mix.rgbMultipliers[i+1],ph=f(lampIDs[i]);
   lamps[i].intensity=directBase[i]*ph*w;lamps[i].color.setRGB(Math.min(1,lampBase[i].r*c[0]),Math.min(1,lampBase[i].g*c[1]),Math.min(1,lampBase[i].b*c[2]));
   lampEmitters[i].emissiveIntensity=emissionBase[i]*ph*w;lampEmitters[i].emissive.setRGB(Math.min(1,emissiveBase[i].r*c[0]),Math.min(1,emissiveBase[i].g*c[1]),Math.min(1,emissiveBase[i].b*c[2]));
  }
  const lv=f('Monitor');lcdM.emissiveIntensity=.82*lv;lcdM.color.setScalar(.009+.121*lv);
 }
 let lastClock={};
 function update(args={},time){
  const opt=typeof args==='number'?{dt:args,time}:args;
  lastClock={...lastClock,...opt};const dt=Number.isFinite(opt.dt)?Math.max(0,Math.min(.1,opt.dt)):0;
  assembly.update(dt,opt.camera??camera);
  field.update({variant:activeVariant,blindLift:Math.max(0,Math.min(1,(rail?.position.y??0)/1.215)),slatAngle:slat?.rotation.x??BLIND_DEFAULT,lampWeights:{ceiling:phase.CeilingLamp,bed:phase.BedLamp,desk:phase.TaskLamp},sunDirection:opt.sunDirection??lastClock.sunDirection,sunIlluminance:opt.sunIlluminance??lastClock.sunIlluminance,weather:Number(opt.weather??0),cloudDirect:Number(opt.cloudDirect??lastClock.cloudDirect??1),doorAngle:door?.rotation.y??0,skyIlluminance:opt.skyIlluminance??lastClock.skyIlluminance,windowStrength:opt.windowStrength,lightMix:lightMix.snapshot()});
 }
 function setVariant(i){activeVariant=i===2?2:1;for(const c of choices)c.o.material=c.pair[activeVariant-1];update({...lastClock,dt:0});return activeVariant}
 setRoomState(roomState,phase);setVariant(variant);
 const unLight=lightMix.subscribe(()=>{setRoomState(roomState,phase,0);update({...lastClock,dt:0})});
 // Same-renderer baseline reflection environment; no renderer or frame loop is created.
 // Optional only: test host can enable once before main frame starts. No scene.environment overwrite.
 let secondary17=null,onTexture17=null,onDispose17=null;
 function setOpticalCallbacks17(change,dispose){onTexture17=change;onDispose17=dispose;}
 let probeTarget=null,probeKind=environment?'host environment':'not captured';
 async function buildStudioProbe(){
  if(probeTarget)return probeTarget.texture;
  const prevTarget=renderer.getRenderTarget?.(),previousMRT=renderer.getMRT?.();
  const studio=new RoomEnvironment(),gen=new T.PMREMGenerator(renderer);
  try{renderer.setMRT?.(null);renderer.setRenderTarget?.(null);probeTarget=gen.fromScene(studio,.04,.1,20,{size:128});mp.setReflection(probeTarget.texture,.8);probeKind='same-renderer static RoomEnvironment; local scene parallax/planar not yet matched';return probeTarget.texture}
  finally{studio.dispose?.();gen.dispose();renderer.setMRT?.(previousMRT??null);renderer.setRenderTarget?.(prevTarget??null)}
 }
 if(enableStudioProbe)await buildStudioProbe();
 /** Optional startup/inter-frame real-room PMREM. The capture-only scene consists of the current
  * visible actual room meshes, at the same world matrices and shared sun/local-light nodes.
  * Not a second playable scene, no camera/RAF/renderer, no duplicate ocean, no recursive capture.
  * Do not call during an active host frame. The active main scene and its materials never change.
  */
 let captureStats=null,probeBusy=false;
 async function captureRoomProbe({localPosition=[.80,1.18,-2.1],size=128,intensity=.8,secondary=false}={}){
  if(probeBusy)throw Error('Room probe already in progress');
  requireOK(localPosition.length===3&&localPosition.every(Number.isFinite),'invalid capture point');
  probeBusy=true;const prevTarget=renderer.getRenderTarget?.(),prevMRT=renderer.getMRT?.(),capture=new T.Scene();
  capture.name='R188 34 reflection-only source (temporary)';
  capture.background=scene.background?.isColor?scene.background.clone():new T.Color(0xc3cfd5);
  const p=new T.Vector3(...localPosition).add(root.position),mats=new Map(),copies=[],ownedGeos=new Set();let gen=null,next=null;
  const all=()=>{let a=[];model.traverse(o=>{if(!o.isMesh||containsRetired(o))return;for(let k=o;k;k=k.parent)if(!k.visible)return;a.push(o)});return a};
  function capMaterial(m){
   if(mats.has(m))return mats.get(m);
   const c=m.clone();c.mrtNode=null;c.envMap=null;c.envNode=null;c.needsUpdate=true;
   // Share real light objects and the same current field nodes.
   c.lightsNode=m.lightsNode;c.lightMapNode=m.lightMapNode;
   mats.set(m,c);return c
  }
  try{
   model.updateWorldMatrix(true,true);
   for(const o of all()){
    const list=Array.isArray(o.material)?o.material:[o.material];
    // Avoid mirror/glass feedback; preserve actual diffuse room geometry and screen/emitter image.
    if(list.some(m=>m.transparent))continue;
    const material=Array.isArray(o.material)?list.map(capMaterial):capMaterial(o.material);
    let x;
    if(o.isBatchedMesh||o.isInstancedMesh){x=o.clone(false);x.material=material;if(x.geometry!==o.geometry)ownedGeos.add(x.geometry);}
    else x=new T.Mesh(o.geometry,material);
    x.name='probe '+o.name;x.matrixAutoUpdate=false;x.matrix.copy(o.matrixWorld);x.matrixWorldNeedsUpdate=true;
    x.castShadow=false;x.receiveShadow=o.receiveShadow;x.frustumCulled=o.frustumCulled;capture.add(x);copies.push(x)
   }
   requireOK(copies.length>100,'reflection source actual room geometry');
   capture.updateMatrixWorld(true);gen=new T.PMREMGenerator(renderer);
   renderer.setMRT?.(null);renderer.setRenderTarget?.(null);
   next=gen.fromScene(capture,.025,.055,14,{size:Math.max(64,Math.min(256,size)),position:p});
   if(secondary){const old=secondary17;secondary17=next;onTexture17?.(1,next.texture);old?.dispose();return {texture:next.texture,meshCount:copies.length,materials:mats.size,positionWorld:p.toArray(),resolution:size,sceneRenderer:'same host WebGPURenderer',reflection:'second actual room geometry PMREM; transparent surfaces excluded'};}
   mp.setReflection(next.texture,intensity);const prior17=probeTarget;probeTarget=next;onTexture17?.(0,next.texture);prior17?.dispose();
   captureStats={meshCount:copies.length,materials:mats.size,positionWorld:p.toArray(),resolution:size,transparentExcluded:true,sceneRenderer:'same host WebGPURenderer',reflection:'real-room static cube PMREM; not planar projection or moving parallax'};
   probeKind='actual current R188 room meshes; local static probe, no parallax; window exterior not captured';return {texture:next.texture,...captureStats};
  }catch(e){if(next&&next!==probeTarget&&next!==secondary17)next.dispose();throw e}
  finally{
   for(const m of mats.values())m.dispose();
   for(const x of copies)if(x.isBatchedMesh&&x.geometry&&ownedGeos.has(x.geometry)){ownedGeos.delete(x.geometry);x.dispose?.()}
   for(const g of ownedGeos)g.dispose();
   gen?.dispose();renderer.setMRT?.(prevMRT??null);renderer.setRenderTarget?.(prevTarget??null);probeBusy=false
  }
 }
 function setReflectionEnvironment(tex,intensity=.8){mp.setReflection(tex,intensity);onTexture17?.(0,tex);probeKind='host or caller’s same-renderer reflection';return true}
 const shadowMeshes=()=>{const a=[];model.traverse(o=>{if(!o.isMesh||containsRetired(o)||!o.castShadow)return;for(let p=o;p;p=p.parent)if(!p.visible)return;a.push(o)});return a};
 function metrics(){return {sourceStage:34,revision:T.REVISION,assetPaths:['R188.glb',...Object.values(ASSET_BASENAMES)],roomTranslation:root.position.toArray(),sourceNodes:g.parser.json.nodes.length,sourceActions:g.parser.json.nodes.filter(n=>n.extras?.action_id).length,collisionShapes:collisionDef.shapes.length,variant:activeVariant,variantLabels:labels,variantOwners:choices.map(c=>({name:c.o.name,materials:c.pair.map(m=>m.name),active:c.o.material.name})),charts,meshNodes,visibleMeshes,triangles,shadowMeshes:shadowMeshes().length,field:field.metrics(),materialCount:mp.records.length,materialRecords:mp.records,reflectiveMaterials:mp.reflection.size,glassMaterials:mp.glassSet.size,reflection:probeKind,probeCapture:captureStats,assembly:assembly.stats(),roomState,phase,lightMix:lightMix.snapshot(),lights:Object.fromEntries(Object.entries(localLights).map(([k,v])=>[k,v.intensity]))}}
 function dispose(){onDispose17?.();secondary17?.dispose();unLight();scene.remove(root);const geom=new Set();model.traverse(o=>{if(o.isMesh)geom.add(o.geometry)});geom.forEach(g=>g.dispose());fishingBook.dispose();mp.dispose();field.dispose();scans.dispose();probeTarget?.dispose()}
 onProgress?.('room34 ready');
 return {root,model,lcd:assembly.lcd,glass:assembly.glass,collisionDef,variants:choices,setVariant,setRoomState,lightMix,setLightWeight:(g,v)=>lightMix.setWeight(g,v),setLightTemperature:(g,v)=>lightMix.setTemperature(g,v),resetLightMix:()=>lightMix.reset(),mountLightControls:(host,options)=>mountRoomLightControls(host,lightMix,options),input:assembly.input,update,dispose,metrics,snapshot:metrics,shadowMeshes,materials:mp,field,localLights,setOpticalCallbacks17,buildStudioProbe,captureRoomProbe,setReflectionEnvironment};
}
