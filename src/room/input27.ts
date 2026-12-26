// @ts-nocheck
import {tr} from '../ui/locale.ts';
// Adapted original R188 Stage27 user-authored interaction module. No independent frame loop.
import * as T from 'three/webgpu';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const names=['Mouse27_Left','Mouse27_Right','Mouse27_Wheel','Mouse27_Thumb0','Mouse27_Thumb1'];
const keyLabel=id=>id.replace(/^(Key|Digit)/,'').replace(/Left$/,' L').replace(/Right$/,' R');
const mouseLabel=()=>({'Mouse27_Left':tr("鼠标左键","Left mouse button"),'Mouse27_Right':tr("鼠标右键","Right mouse button"),'Mouse27_Wheel':tr("鼠标滚轮","Mouse wheel"),'Mouse27_Thumb0':tr("鼠标侧键一","Mouse side button 1"),'Mouse27_Thumb1':tr("鼠标侧键二","Mouse side button 2")});
const tmp=new T.Matrix4(),p=new T.Vector3(),r=new T.Quaternion(),s=new T.Vector3(),dir=new T.Vector3();
function maybeBatch(keyboard,keys){
 // Editable GLB keeps all 87 key meshes. At runtime group their shared atlas material in a single
 // batched geometry, retaining independently transformable instances and raycast batchIds.
 if(!T.BatchedMesh||keys.length!==87||keys.some(k=>!k.isMesh||Array.isArray(k.material)||k.material!==keys[0].material||k.parent!==keyboard||!k.geometry.index))return null;
 const signature=g=>Object.entries(g.attributes).map(([k,a])=>k+':'+a.itemSize+':'+a.normalized+':'+a.array.constructor.name).sort().join('|');
 const sig=signature(keys[0].geometry);if(keys.some(o=>signature(o.geometry)!==sig))return null;
 let batch=null;
 try{
  batch=new T.BatchedMesh(keys.length,keys.reduce((n,k)=>n+k.geometry.attributes.position.count,0),keys.reduce((n,k)=>n+k.geometry.index.count,0),keys[0].material);
  batch.name='Keyboard27_BatchedKeycaps';batch.castShadow=true;batch.receiveShadow=true;batch.perObjectFrustumCulled=false;batch.sortObjects=false;
  const instances=new Map();
  for(let k of keys){k.updateMatrix();const gid=batch.addGeometry(k.geometry),id=batch.addInstance(gid);batch.setMatrixAt(id,k.matrix);instances.set(id,k);}
  batch.computeBoundingBox();batch.computeBoundingSphere();keyboard.add(batch);
  for(let k of keys)k.visible=false;
  return {batch,instances};
 }catch(e){console.warn('Keyboard27 independent meshes retained',e);batch?.dispose();return null;}
}
export async function installInput27({world,camera,asset,gltf,batch=true}={}){
 const model=asset||gltf||await new GLTFLoader().loadAsync('./details/input27.glb');
 const root=model.scene||model;root.name='Input27_OriginalKeyboardAndMouse';
 const km=root.getObjectByName('Keyboard27'),mm=root.getObjectByName('Mouse27');
 if(!km||!mm)throw Error('27 input device anchors missing');
 const keys=[];km.traverse(o=>{if(o.isMesh&&o.name.startsWith('Key27_'))keys.push(o);});
 if(keys.length!==87||new Set(keys.map(o=>o.name)).size!==87)throw Error('27 input invalid ANSI key map '+keys.length);
 const controls=names.map(n=>root.getObjectByName(n));if(controls.some(o=>!o))throw Error('27 input missing mouse control');
 root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;if(o.material?.map)o.material.map.anisotropy=8;}});
 const b=batch?maybeBatch(km,keys):null,rev=new Map();
 if(b)for(const [id,k] of b.instances)rev.set(k,id);
 const states=new Map([...keys,...controls].map(o=>[o.name,{o,base:o.position.clone(),baseQ:o.quaternion.clone(),elapsed:2,duration:.165,presses:0,angle:0,offset:0}]));
 const castTargets=[...(b?[b.batch]:keys),...controls],ray=new T.Raycaster();ray.far=1.8;
 // Mouse buttons have hinge-like shallow travel instead of sinking the entire device.
 const hingeAxis=new T.Vector3(1,0,0);
 let hits=0,last=null,active=0,dirty=false;
 const worldAdd=!!world;if(worldAdd)world.add(root);root.updateMatrixWorld(true);
 const occlusionRay=new T.Raycaster();
 function hitID(h){
  if(b&&h.object===b.batch&&b.instances.has(h.batchId))return b.instances.get(h.batchId).name;
  let o=h.object;while(o&&o!==root){if(states.has(o.name))return o.name;o=o.parent;}return null
 }
 function liveHit(h){
  for(let o=h.object;o;o=o.parent){
   if(!o.visible||Object.keys(o.userData??{}).some(k=>k.startsWith('r188Retired')&&o.userData[k]))return false;
  }
  const m=h.object.material;return !m||Array.isArray(m)?(!m||m.some(v=>v.visible!==false)):m.visible!==false;
 }
 function probeControl(cam=camera,{occlusion=true}={}){
  if(!cam)return null;
  cam.updateMatrixWorld();root.updateMatrixWorld(true);
  ray.set(cam.getWorldPosition(p),cam.getWorldDirection(dir));
  for(const h of ray.intersectObjects(castTargets,true)){
   if(!liveHit(h))continue;
   const id=hitID(h);if(!id)continue;
   // Real nearest hit, not target-only ray picking through the chair, desk, case, closed glass or wall.
   // A 0.7mm ray tolerance is much smaller than the 3.3mm cap travel and handles coplanar tessellation edges.
   if(occlusion&&world){
    world.updateWorldMatrix(true,true);occlusionRay.set(ray.ray.origin,ray.ray.direction);occlusionRay.far=Math.max(0,h.distance-.0007);
    const blocker=occlusionRay.intersectObject(world,true).find(v=>liveHit(v)&&hitID(v)!==id);
    if(blocker)return {id,distance:h.distance,visible:false,blocker:blocker.object.name,blockerDistance:blocker.distance};
   }
   return {id,distance:h.distance,visible:true,point:h.point.toArray(),batchId:h.batchId??null}
  }return null
 }
 function nearest(cam=camera){const hit=probeControl(cam);return hit?.visible?hit.id:null}
 // CPU/browser QA uses original actual local geometry and live batch matrices, no direct mutation.
 function controlPose(id){
  id=states.has(id)?id:'Key27_'+id;const st=states.get(id);if(!st)return null;
  const o=st.o,bid=b?rev.get(o):undefined;let batchMatrix=null;
  if(bid!==undefined){const mat=new T.Matrix4();b.batch.getMatrixAt(bid,mat);batchMatrix=mat.toArray()}
  return {id,position:o.position.toArray(),quaternion:o.quaternion.toArray(),base:st.base.toArray(),baseQ:st.baseQ.toArray(),batchMatrix,batchId:bid??null,presses:st.presses,elapsed:st.elapsed,duration:st.duration,offsetM:st.offset,angle:st.angle,shownAngle:st.shownAngle??0};
 }
 function controlTargets(id){
  id=states.has(id)?id:'Key27_'+id;const st=states.get(id);if(!st)return null;
  const o=st.o;o.updateWorldMatrix(true,true);const inv=o.matrixWorld.clone().invert(),box=new T.Box3();
  o.traverse(q=>{if(!q.isMesh)return;q.geometry.computeBoundingBox();const v=q.geometry.boundingBox,m=inv.clone().multiply(q.matrixWorld);
   for(const x of [v.min.x,v.max.x])for(const y of [v.min.y,v.max.y])for(const z of [v.min.z,v.max.z])box.expandByPoint(new T.Vector3(x,y,z).applyMatrix4(m));});
  if(box.isEmpty())return null;const c=box.getCenter(new T.Vector3()),top=c.clone();top.y=box.max.y-.0003;
  const points=[top,c];for(const x of [-.30,0,.30])for(const z of [-.30,0,.30])if(x||z)points.push(top.clone().add(new T.Vector3(x*(box.max.x-box.min.x),0,z*(box.max.z-box.min.z))));
  return {id,worldPoints:points.map(v=>v.applyMatrix4(o.matrixWorld).toArray()),center:c.clone().applyMatrix4(o.matrixWorld).toArray(),localBounds:[box.min.toArray(),box.max.toArray()]};
 }
 function press(id,alternate=false){
  id=states.has(id)?id:'Key27_'+id;
  const st=states.get(id);if(!st)return false;
  st.elapsed=0;st.presses++;last=id;hits++;dirty=true;
  // Physical 3D key contact; identical pulse payload to desktop/guest. No additional key record.
  if(id.startsWith('Key27_')&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('r188:keyboard-tap'));
  if(id==='Mouse27_Wheel'){st.angle+=alternate?-Math.PI/12:Math.PI/12;st.angle=T.MathUtils.euclideanModulo(st.angle+Math.PI,Math.PI*2)-Math.PI;st.startAngle=st.shownAngle??0;st.duration=.16}
  return true;
 }
 function act(alternate=false,cam=camera){const id=nearest(cam);return id===null?false:press(id,alternate)}
 function prompt(cam=camera){const id=nearest(cam);if(!id)return null;return {id,title:id.startsWith('Key27_')?tr("键盘 · ","Keyboard · ")+keyLabel(id.slice(6)):mouseLabel()[id],action:id==='Mouse27_Wheel'?tr("E 滚动 / Q 反向","E Scroll / Q Reverse"):tr("E 按下","E Press"),label:id.startsWith('Key27_')?tr("按 ","Press")+keyLabel(id.slice(6)):mouseLabel()[id]};}
 function update(dt){
  active=0;let changed=false;
  for(const [id,st] of states){
   const old=st.elapsed;if(old>=st.duration)continue;
   st.elapsed=Math.min(st.duration,old+Math.min(.10,Math.max(0,Number.isFinite(dt)?dt:0)));
   let t=st.elapsed/st.duration;const env=t<.25?T.MathUtils.smoothstep(t,0,.25):1-T.MathUtils.smoothstep(t,.48,1);
   const o=st.o;
   if(id==='Mouse27_Wheel'){
     let d=T.MathUtils.euclideanModulo(st.angle-st.startAngle+Math.PI,Math.PI*2)-Math.PI;st.shownAngle=st.startAngle+d*T.MathUtils.smoothstep(t,0,1);
     o.quaternion.copy(st.baseQ).multiply(r.setFromAxisAngle(hingeAxis,st.shownAngle));st.offset=0;
   }else if(id.startsWith('Key27_')){
     st.offset=.0033*env;o.position.copy(st.base);o.position.y-=st.offset;
     if(b){o.updateMatrix();b.batch.setMatrixAt(rev.get(o),o.matrix);}
   }else if(/Thumb/.test(id)){st.offset=.0005*env;o.position.copy(st.base);o.position.x+=st.offset;}
   else{st.offset=.0007*env;o.quaternion.copy(st.baseQ).multiply(r.setFromAxisAngle(hingeAxis,-.016*env));}
   changed=true;if(t<1)active++;
  }
  if(changed){root.updateMatrixWorld(true);if(b)b.batch.boundingSphere=null;}
  let out=dirty||changed;dirty=false;return out;
 }
 function snapshot(){return {enabled:true,keys:keys.length,batched:!!b,mouseControls:names.length,interactionCount:hits,last,active,pressed:[...states].filter(([,k])=>k.offset>1e-6).map(([id,k])=>({id,travelMm:+(1000*k.offset).toFixed(3)})),wheelAngle:+states.get('Mouse27_Wheel').angle.toFixed(5),keyboardAnchor:km.position.toArray(),mouseAnchor:mm.position.toArray(),keyIds:keys.map(o=>o.name.slice(6))};}
 function restoreWheel(angle){if(!Number.isFinite(angle)||Math.abs(angle)>Math.PI+1e-6)throw Error("Invalid wheel angle");const s=states.get("Mouse27_Wheel");s.angle=s.startAngle=s.shownAngle=angle;s.elapsed=s.duration;s.o.quaternion.copy(s.baseQ).multiply(r.setFromAxisAngle(hingeAxis,angle));s.o.updateMatrixWorld(true);dirty=true;}
 return {restoreWheel,root,keyboard:km,mouse:mm,enabled:true,act,prompt,press,update,snapshot,nearest,probeControl,controlPose,controlTargets,controlIds:()=>Array.from(states.keys())};
}
export const attachInput27=installInput27;

