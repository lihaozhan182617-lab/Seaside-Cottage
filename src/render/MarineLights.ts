/** LocalLights / Game.addFloodlights alignment from pinned Tidewater.
 * One logical budget of three spots, no second compositor/shadow maps/volumes. */
import { Vector3, SpotLight } from 'three/webgpu';
import type { App } from '../app/App.ts';
const data=[
 {pos:new Vector3(-.8,2.25,-1),dir:new Vector3(-.2,-.75,-.62).normalize(),range:14,inner:.8,outer:.45,rgb:[1,.93,.8],power:3.2},
 {pos:new Vector3(.8,2.25,-1),dir:new Vector3(.2,-.75,-.62).normalize(),range:14,inner:.8,outer:.45,rgb:[1,.93,.8],power:3.2},
 {pos:new Vector3(),dir:new Vector3(),range:30,inner:Math.cos(Math.PI/20),outer:Math.cos(35*Math.PI/180),rgb:[1,.71,.49],power:55}
];
export class MarineLights{
 boatOn=false;flashOn=false;
 readonly spots=data.map(s=>{const l=new SpotLight(0xffffff,0,s.range,Math.acos(s.outer),1-Math.acos(s.inner)/Math.acos(s.outer),2);l.color.setRGB(...s.rgb as [number,number,number]);l.castShadow=false;return l});
 private pos=new Vector3();private axis=new Vector3();private right=new Vector3();
 readonly state=data.map(()=>({position:[0,0,0],direction:[0,0,-1],active:false,range:0}));
 constructor(private readonly app:App){
  for(const l of this.spots)app.view.scene.add(l,l.target);
 }
 update(){
  const a=this.app,boat=a.boat,c=a.controls?.roomWalker,camera=a.view.camera,frame=a.view.frame;
  const flash=this.flashOn&&c?.mode==='dive'&&!a.photoMode.active,boatOn=this.boatOn&&!!boat;
  const count=(boatOn?2:0)+(flash?4:0);
  frame.set('marineFlags',boatOn?1:0,boatOn?1:0,flash?1:0,count);
  for(let i=0;i<3;i++){
   const s=data[i],l=this.spots[i],on=i===2?flash:boatOn;
   if(i===2){camera.getWorldDirection(this.axis);this.right.set(-this.axis.z,0,this.axis.x).normalize();this.pos.copy(camera.position).addScaledVector(this.right,.22);this.pos.y-=.22}
   else if(boat){this.pos.copy(s.pos).applyQuaternion(boat.controller.quaternion).add(boat.controller.position);this.axis.copy(s.dir).applyQuaternion(boat.controller.quaternion)}
   const power=on?s.power*.01:0; // Tidewater lumen-like scale to existing Island scene-linear 10 klx units.
   frame.set(('marinePos'+i) as 'marinePos0',this.pos.x,this.pos.y,this.pos.z,s.range*s.range);
   frame.set(('marineDir'+i) as 'marineDir0',this.axis.x,this.axis.y,this.axis.z,s.outer);
   frame.set(('marineCol'+i) as 'marineCol0',s.rgb[0]*power,s.rgb[1]*power,s.rgb[2]*power,s.inner);
   l.position.copy(this.pos);l.target.position.copy(this.pos).add(this.axis);l.intensity=power;l.target.updateMatrixWorld();
   const q=this.state[i];q.active=!!on;q.range=s.range;this.pos.toArray(q.position);this.axis.toArray(q.direction);
  }
 }
 snapshot(){return {boatOn:this.boatOn,flashOn:this.flashOn,active:this.state.filter(s=>s.active).length,lights:this.state,shadowMaps:0}}
}
