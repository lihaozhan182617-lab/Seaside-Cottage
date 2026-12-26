import {tr} from '../ui/locale.ts';
/** One visible field shovel on the original island beach. Picking it only
 * selects the *existing* Swash shovel tool. Hands/Strokes and the actual GPU
 * sand brush own all digging/pouring, and their existing schema owns saves.
 * No new simulated sand, collider, inventory, saved field or second model.
 */
import * as T from 'three/webgpu';
import type { View } from '../render/View.ts';
import type { Physics } from '../physics/Physics.ts';
import type { Controls } from '../app/controls/Controls.ts';

export const BEACH_SHOVEL_NAME='R188_PhysicalBeachShovel';
export const BEACH_SHOVEL_STATION=[8.15,11.2] as const; // x,z, east side of approved house_to_beach path
export const BEACH_SHOVEL_REACH=2.4;
const DIG_TOOLS=new Set(['shovel','pour']);
const HORIZONTAL=new T.Vector3(.94,0,.3411744421846397).normalize(); // across the side of the path
const UP=new T.Vector3(0,1,0);
type Hit={distance:number;point:number[];mesh:string};

/** Small original practical garden spade, 0.84m long. The source was checked
 * for an authored shovel and only the original brush-tool controls exist.
 * No third-party assets or original room/marine models are rebuilt. */
export function makeBeachShovel():T.Group {
 const root=new T.Group();root.name=BEACH_SHOVEL_NAME;root.userData.r188BeachShovel=true;
 const steel=new T.MeshStandardMaterial({name:'Beach shovel blue-gray steel',color:0x466371,metalness:.62,roughness:.58});
 const wood=new T.MeshStandardMaterial({name:'Beach shovel ash shaft',color:0xb3834c,roughness:.8});
 const grip=new T.MeshStandardMaterial({name:'Beach shovel vermilion hand grip',color:0xb34930,roughness:.75});
 const ring=new T.MeshStandardMaterial({name:'Beach shovel fastening collar',color:0x586069,metalness:.6,roughness:.55});
 const blade=new T.Shape();
 blade.moveTo(-.100,-.315);blade.quadraticCurveTo(-.107,-.395,-.060,-.429);blade.quadraticCurveTo(0,-.463,.060,-.429);
 blade.quadraticCurveTo(.107,-.395,.100,-.315);blade.lineTo(.092,-.225);blade.lineTo(.025,-.205);
 blade.lineTo(-.025,-.205);blade.lineTo(-.092,-.225);blade.closePath();
 const bladeGeo=new T.ExtrudeGeometry(blade,{depth:.013,bevelEnabled:true,bevelThickness:.004,bevelSize:.004,bevelSegments:2,curveSegments:5,steps:1});
 bladeGeo.translate(0,0,-.0065);bladeGeo.computeVertexNormals();
 const piece=(name:string,geometry:T.BufferGeometry,material:T.Material,x=0,y=0,z=0)=>{
  const m=new T.Mesh(geometry,material);m.name=name;m.position.set(x,y,z);m.receiveShadow=true;root.add(m);return m
 };
 piece('Shovel_Blade',bladeGeo,steel);
 piece('Shovel_Socket',new T.CylinderGeometry(.025,.019,.105,10),ring,0,-.175);
 piece('Shovel_WoodShaft',new T.CylinderGeometry(.016,.018,.482,12),wood,0,.102);
 piece('Shovel_GripCollar',new T.CylinderGeometry(.023,.019,.067,10),ring,0,.337);
 // Forged T handle offers a clear warm-colour pickup target without adding UI.
 const t=piece('Shovel_Grip',new T.CapsuleGeometry(.022,.132,3,8),grip,0,.386);t.rotation.z=Math.PI/2;
 return root;
}

type Terrain=Pick<Physics,'sample'|'castBody'|'pickGround'>;
export class BeachShovel{
 readonly root=makeBeachShovel();
 readonly station=new T.Vector3(BEACH_SHOVEL_STATION[0],0,BEACH_SHOVEL_STATION[1]);
 private stationRotation=new T.Quaternion();
 private readonly stationAim=new T.Vector3();
 private readonly ray=new T.Raycaster();
 private readonly ndc=new T.Vector2();
 private readonly xAxis=new T.Vector3();
 private readonly yAxis=new T.Vector3();
 private readonly zAxis=new T.Vector3();
 private readonly basis=new T.Matrix4();
 private readonly handOffset=new T.Vector3();
 private readonly handRotation=new T.Quaternion();
 private readonly handPose=new T.Euler(.91,0,-.16);
 private readonly worldCamera=new T.Vector3();
 private readonly cameraRotation=new T.Quaternion();
 private groundTimer=0;
 private poseReady=false;
 private brushBlend=0;
 private held=false;
 private tool='hand';
 private hit:Hit|null=null;
 private lastAction:'pickup'|'return'|'none'='none';
 private pickups=0;
 private drops=0;

 constructor(private readonly view:Pick<View,'scene'|'camera'|'roomLighting'|'post'>,private readonly physics:Terrain){
  this.ray.far=BEACH_SHOVEL_REACH;
  // Same existing outdoor Swash sun/sky material path and opaque motion MRT,
  // no new shadow layer, no physical obstruction or hydraulic body.
  view.roomLighting?.configureExterior(this.root);
  view.scene.add(this.root);
  this.refreshGround();
  this.applyGround();
 }

 /** Fit a rigid object to actual near-field sand heights at its shaft ends
  * and middle. The station can be dug or filled: it is never an invented
  * floor or fixed old water plane. Near-field Physics.sample reads the shared
  * Swash/Rapier ground authority (real latest GPU lookup). */
 private refreshGround(){
  const [x,z]=BEACH_SHOVEL_STATION,h=HORIZONTAL,span=.37;
  const a=this.physics.sample(x-h.x*span,z-h.z*span),b=this.physics.sample(x+h.x*span,z+h.z*span),c=this.physics.sample(x,z);
  if(![a.sand,b.sand,c.sand].every(Number.isFinite))return;
  const middle=(a.sand+b.sand)*.5;
  this.station.set(x,Math.max(c.sand,middle)+.028,z);
  this.yAxis.set(h.x*span*2,b.sand-a.sand,h.z*span*2).normalize();
  this.zAxis.copy(UP).addScaledVector(this.yAxis,-this.yAxis.dot(UP)).normalize();
  this.xAxis.crossVectors(this.yAxis,this.zAxis).normalize();
  this.stationRotation.setFromRotationMatrix(this.basis.makeBasis(this.xAxis,this.yAxis,this.zAxis));
  this.stationAim.set(0,.10,0).applyQuaternion(this.stationRotation).add(this.station);
  this.poseReady=true;
 }

 private applyGround(){
  this.root.position.copy(this.station);
  this.root.quaternion.copy(this.stationRotation);
  this.root.visible=this.poseReady;
  this.root.updateMatrixWorld(true);
 }

 /** Actual visible mesh hit and actual terrain/rigid occlusion; no fake
  * screen-space hotspot or range-only click. The ray can only pick when the
  * physical model is on the station. Center is the keyboard/captured aim. */
 focus(camera:T.PerspectiveCamera,px=0,py=0):Hit|null{
  this.hit=null;
  if(this.held||!this.poseReady)return null;
  camera.updateWorldMatrix(true,false);
  camera.getWorldPosition(this.worldCamera);
  if(this.worldCamera.distanceToSquared(this.station)>(BEACH_SHOVEL_REACH+.48)**2)return null;
  // Keep station height current before ray proof even if the last paint frame
  // just changed sand. Actual occluder queries run only after a real mesh hit.
  this.refreshGround();this.applyGround();
  this.ndc.set(px,py);this.ray.setFromCamera(this.ndc,camera);
  const h=this.ray.intersectObject(this.root,true)[0];
  if(!h||h.distance>BEACH_SHOVEL_REACH)return null;
  const o=this.ray.ray.origin,d=this.ray.ray.direction;
  const ground=this.physics.pickGround(o,d,h.distance);
  if(ground&&ground.distance+.025<h.distance)return null;
  if(this.physics.castBody(o,d,Math.max(0,h.distance-.02)))return null;
  return this.hit={distance:h.distance,point:h.point.toArray(),mesh:h.object.name};
 }

 private isSelected(c:Controls|null){return !!c&&DIG_TOOLS.has(c.state.tool);}
 /** Context restricted by App (room/sea/boat/rod/photo). The existing Hands
  * retains its old selected-tool field, so F6 and old saves have no schema
  * migration or side inventory; while restricted, model rests at station. */
 update(c:Controls|null,shore:boolean,dt:number){
  this.tool=c?.state.tool??'hand';
  const next=shore&&this.isSelected(c);
  const changed=next!==this.held;
  this.held=next;
  if(changed)this.groundTimer=0;
  if(!next){
   if(changed)this.hit=null;this.brushBlend=0;
   this.groundTimer-=Math.max(0,dt);
   if(this.groundTimer<=0||!this.poseReady){this.refreshGround();this.groundTimer=.16;this.applyGround();}
   return
  }
  this.hit=null;
  // Genuine original Hands brush activity drives small held-object feedback.
  const active=!!c?.state.cursor.active;
  this.brushBlend+=(Number(active)-this.brushBlend)*Math.min(1,Math.max(0,dt)*11);
  const camera=this.view.camera;camera.updateWorldMatrix(true,false);
  camera.getWorldPosition(this.worldCamera);camera.getWorldQuaternion(this.cameraRotation);
  const v=this.brushBlend;
  this.handOffset.set(.40,-.42-.15*v,-.84-.14*v).applyQuaternion(this.cameraRotation);
  this.root.position.copy(this.worldCamera).add(this.handOffset);
  this.handPose.set(.91+.22*v,0,-.16);
  this.handRotation.setFromEuler(this.handPose);
  this.root.quaternion.copy(this.cameraRotation).multiply(this.handRotation);
  this.root.visible=true;this.root.updateMatrixWorld(true);
 }

 canPick(c:Controls,shore:boolean,camera:T.PerspectiveCamera,px=0,py=0){
  return shore&&!this.isSelected(c)&&!!this.focus(camera,px,py);
 }
 /** E returns to the fixed station. A short left click is pickup only so
  * holding the same mouse button later invokes the old brush uninterrupted. */
 act(c:Controls,shore:boolean,kind:'key'|'click',camera:T.PerspectiveCamera,px=0,py=0):boolean{
  if(!shore||c.state.carrying!==null)return false;
  if(this.isSelected(c)){
   if(kind!=='key')return false;
   c.setTool('hand');
   if(c.state.tool!=='hand')return false;
   this.lastAction='return';this.drops++;this.update(c,shore,0);this.view.post.cut();return true
  }
  if(!this.canPick(c,shore,camera,px,py))return false;
  c.setTool('shovel');
  if(c.state.tool!=='shovel')return false;
  this.lastAction='pickup';this.pickups++;this.update(c,shore,0);this.view.post.cut();return true
 }

 prompt(c:Controls,camera:T.PerspectiveCamera,px=0,py=0){
  if(this.isSelected(c))return c.state.tool==='pour'?tr("手持沙铲 · 左键堆沙 / Alt+左键挖沙 · E 原位归还","Shovel held · Left click to heap / Alt + left click to dig · E to return"):tr("手持沙铲 · 左键挖沙 / Alt+左键堆沙 · E 原位归还","Shovel held · Left click to dig / Alt + left click to heap · E to return");
  return this.canPick(c,true,camera,px,py)?tr("E / 左键：拾起地上的沙铲","E / Left click: Pick up shovel"):'';
 }

 snapshot(){return{name:this.root.name,station:this.station.toArray(),position:this.root.position.toArray(),aim:this.stationAim.toArray(),held:this.held,tool:this.tool,reach:BEACH_SHOVEL_REACH,hit:!!this.hit,hitPoint:this.hit?.point??null,hitMesh:this.hit?.mesh??null,pickups:this.pickups,drops:this.drops,lastAction:this.lastAction,visible:this.root.visible,uuid:this.root.uuid,poseReady:this.poseReady,stationPolicy:'fixed near-beach terrain-following station; same original shovel/pour tool and F6 schema'};}
}
