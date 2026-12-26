/** Shared room/exterior direct sun. Sample existing Swash cascades, do not allocate another renderer, shadow map or time source. */
import { DirectionalLight, HemisphereLight, Color, Vector3, type Mesh, type Object3D, type SpotLight } from 'three/webgpu';
import { texture, positionWorld, normalWorld, lights, mrt, vec4, uniform } from 'three/tsl';
import { wrapTexture } from '../gpu/textures.ts';
import { shader } from './wgsl.ts';
import { SunShadow } from './SunShadow.ts';
import cloudSample from './sky/cloudSample.wgsl?raw';
import type { View } from './View.ts';

export class RoomLighting {
  readonly sun = new DirectionalLight(0xffffff,1);
  readonly outdoor = new HemisphereLight(0xbccfdf,0xb9ab91,.3);
  readonly sunMap;
  readonly windowMultiplier=uniform(new Vector3(1,1,1));
  readonly doorAngle=uniform(0);
  setDoorAngle(angle:number){this.doorAngle.value=Number.isFinite(angle)?Math.min(Math.PI/2,Math.abs(angle)):0;}
  setWindowLight(weight:number,rgb:readonly number[]){
    this.windowMultiplier.value.set(weight*rgb[0],weight*rgb[1],weight*rgb[2]);
  }
  constructor(readonly view:View) {
    const rawShadow=wrapTexture(view.shadow.texture);
    const read=shader(`fn room_shared_shadow(cloudMap:texture_2d<f32>, map: texture_depth_2d_array, p: vec3f, n: vec3f, window_rgb: vec3f, door_angle:f32) -> vec3f {
      let noise = fract(sin(dot(p+vec3f(frame_grid().w*0.0001),vec3f(18.317,43.71,11.23)))*15731.713);
      let loc=p-vec3f(-4.770313169806236,1.48,10.288160659982975);
      var gate=1.0;
      var tint=vec3f(1.0);
      // Same original physical wall openings, analogous to the stage31 aperture solar guard.
      // A ray from the real room must leave through its actual window or door, not a biased closed wall.
      if(all(loc>=vec3f(-0.002,-0.002,-4.202))&&all(loc<=vec3f(3.202,2.602,0.002))){
        let d=frame_sun().xyz;
        let tx=select(select(1e5,(0.0-loc.x)/min(d.x,-1e-5),d.x< -1e-5),(3.2-loc.x)/max(d.x,1e-5),d.x>1e-5);
        let ty=select(1e5,(2.6-loc.y)/max(d.y,1e-5),d.y>1e-5);
        let tz=select(select(1e5,(-4.2-loc.z)/min(d.z,-1e-5),d.z< -1e-5),(0.0-loc.z)/max(d.z,1e-5),d.z>1e-5);
        gate=0.0;
        // The north window color/intensity control must never tint the south door.
        if(tz<=min(tx,ty)+0.002&&tz>=-0.005&&tz<1e4){
          let q=loc+d*max(0.0,tz);
          if(d.z<0.0){
            tint=window_rgb;
            gate=smoothstep(.936,.951,q.x)*(1.0-smoothstep(2.249,2.264,q.x)) * smoothstep(.936,.951,q.y)*(1.0-smoothstep(2.249,2.264,q.y));
          }else{
            gate=smoothstep(.481,.489,q.x)*(1.0-smoothstep(1.381,1.389,q.x))*smoothstep(0.0,.005,q.y)*(1.0-smoothstep(2.095,2.105,q.y))*smoothstep(0.001,0.015,door_angle);
          }
        }
      }
      return tint * gate * cloud_shadow_load(cloudMap,frame_cloudShadow(),p.xz) * shadow_sun(map,frame_shadow0(),frame_shadow1(),frame_shadow().xy,p,n,noise);
    }`,[SunShadow.wgsl,cloudSample]);
    this.sunMap=read({frame:view.frame,cloudMap:view.surfaces.seeThrough.cloudMap,map:texture(rawShadow),p:positionWorld,n:normalWorld,window_rgb:this.windowMultiplier,door_angle:this.doorAngle});
    this.sun.name='R188 Shared Swash sun';
    this.sun.castShadow=true;
    (this.sun.shadow as any).shadowNode=this.sunMap;
    this.outdoor.name='R188 Swash sky and ground for exterior only';
    view.renderer.shadowMap.enabled=true;
    view.scene.add(this.sun,this.sun.target,this.outdoor);
  }
  update():void {
    const {view}=this;
    this.sun.position.copy(view.sun).multiplyScalar(40);
    this.sun.target.position.set(0,0,0);
    const q=view.sunLight;
    const max=Math.max(1e-8,q.x,q.y,q.z);
    this.sun.color.setRGB(q.x/max,q.y/max,q.z/max);
    this.sun.intensity=max;
    const a=view.sky.ambient.horizontal;
    const ambient=Math.max(1e-8,...a);
    this.outdoor.color.setRGB(a[0]/ambient,a[1]/ambient,a[2]/ambient);
    this.outdoor.groundColor.setRGB(.38,.30,.21);
    this.outdoor.intensity=ambient*.58;
  }
  exteriorMaterial(mat:any,marine:SpotLight[] = []) {
    const node=mat.isNodeMaterial?mat:this.view.renderer.library.fromMaterial(mat);
    if(!node)throw Error('House exterior material conversion failed: '+mat.name);
    node.mrtNode=mrt({'opaque.motion':vec4(0)});
    node.lightsNode=lights([this.sun,this.outdoor,...marine]);
    node.needsUpdate=true;
    return node;
  }
  configureExterior(root:Object3D,marine:SpotLight[] = []) {
    const materials=new Map<any,any>();
    root.traverse(o=>{
      const mesh=o as Mesh;
      if(!mesh.isMesh)return;
      const original=Array.isArray(mesh.material)?mesh.material:[mesh.material];
      const converted=original.map(m=>{
        let c=materials.get(m);
        if(!c){c=this.exteriorMaterial(m,marine);materials.set(m,c)}
        return c;
      });
      mesh.material=Array.isArray(mesh.material)?converted:converted[0];
      mesh.receiveShadow=true;
      // SunShadow draws our real raw caster geometry; no extra native Three shadow pass.
      mesh.castShadow=false;
    });
    return materials.size;
  }
}

