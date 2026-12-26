import * as T from 'three/webgpu'
import {createDesktop} from './desktop.js'

// One original scene camera. While the PC is active its real walker remains
// parked at the validated approach position; the first-person eye is animated
// to the existing chair. Saves and world input are locked until it has returned.
export function computer({camera,lcd,seatPoint,requestChair,chairPhase,chairOut,clearEye,onEnter,onLeave,onBlocked,desktopFactory=createDesktop}){
 lcd.updateWorldMatrix(true,false)
 const box=new T.Box3().setFromObject(lcd,true)
 const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
 const height=Math.hypot(size.x,size.y)
 const normal=new T.Vector3(size.y,size.x,0).normalize()
 const seat=seatPoint()
 const distance=(seat.x-center.x)/normal.x,end=center.clone().addScaledVector(normal,distance)
 // source chair seat stands 0.44m above floor; LCD normal brings seated eye to ~1.14m.
 const stand=end.clone();stand.y=seat.y+1.56
 const aim=camera.clone(false);aim.position.copy(end);aim.lookAt(center)
 const saved={position:new T.Vector3(),quaternion:new T.Quaternion(),fov:camera.fov}
 const raised=new T.Vector3();let phase='room',progress=0
 const desktop=desktopFactory(leave)
 function fit(){
  const w=Math.min(innerWidth*.92,innerHeight*.91*size.z/height),h=w*height/size.z
  desktop.fit((innerWidth-w)/2,(innerHeight-h)/2,w,h)
  return 2*Math.atan(height*innerHeight/(2*distance*h))*180/Math.PI
 }
 let fov=fit()
 addEventListener('resize',()=>{fov=fit();if(phase==='desktop')pose(1)})
 const smooth=t=>t*t*(3-2*t)
 function eyeAt(t,v){
  if(t<.20)return v.lerpVectors(saved.position,raised,smooth(t/.20))
  if(t<.62)return v.lerpVectors(raised,stand,smooth((t-.20)/.42))
  return v.lerpVectors(stand,end,smooth((t-.62)/.38))
 }
 function pose(t){
  if(t<=0){
   camera.position.copy(saved.position);camera.quaternion.copy(saved.quaternion);camera.fov=saved.fov
  }else{
   eyeAt(t,camera.position)
   const k=smooth(t);camera.quaternion.slerpQuaternions(saved.quaternion,aim.quaternion,k);camera.fov=T.MathUtils.lerp(saved.fov,fov,k)
  }
  camera.updateProjectionMatrix();camera.updateMatrixWorld()
 }
 function phaseTo(next){phase=next;document.body.dataset.pc=next}
 function enter(){
  if(phase!=='room')return false
  saved.position.copy(camera.position);saved.quaternion.copy(camera.quaternion);saved.fov=camera.fov
  raised.copy(saved.position);raised.y=Math.max(stand.y,saved.position.y)
  // A real, short camera route at room-safe eye heights. Reject the interaction
  // instead of passing through furniture or pulling the chair into the walker.
  for(let i=0;i<=48;i++)if(!clearEye(eyeAt(i/48,new T.Vector3()))){onBlocked?.();return false}
  if(!requestChair(true)){onBlocked?.();return false}
  progress=0;phaseTo('entering');desktop.begin();onEnter();return true
 }
 function finish(){
  pose(0);phaseTo('room');desktop.end();onLeave()
 }
 function leave(){
  if(phase!=='desktop'&&phase!=='entering')return false
  phaseTo('leaving');desktop.hide();return true
 }
 function tick(dt){
  if(phase==='room')return
  if(phase==='desktop'){
   if(camera.position.distanceToSquared(end)>1e-10||1-Math.abs(camera.quaternion.dot(aim.quaternion))>1e-7||Math.abs(camera.fov-fov)>.001)pose(1)
   return
  }
  if(phase==='entering'){
   if(!chairOut()){phaseTo('leaving');desktop.hide();return}
   // Chair completes its real slide before player approaches and sits.
   if(chairPhase()<1)return
   progress=Math.min(1,progress+dt/1.24);pose(progress)
   if(progress===1){phaseTo('desktop');desktop.show()}
  }else{
   // Rise, then retreat to exactly the parked safe standing/crouched position.
   progress=Math.max(0,progress-dt/1.10);pose(progress)
   if(progress>0)return
   if(chairOut()&&!requestChair(false)){onBlocked?.();finish();return}
   // In exceptional anti-pinch reversal, keep the physical chair where safe;
   // never keep input locked forever.
   if(chairOut()){finish();return}
   if(chairPhase()<=0)finish()
  }
 }
 return {enter,leave,tick,center,get active(){return phase!=='room'},get moving(){return phase==='entering'||phase==='leaving'},get progress(){return progress},get seatedEye(){return end.clone()}}
}
