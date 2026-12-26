import * as T from 'three/webgpu';
import {Fn,vec2,vec3,vec4,float,positionWorld,output,mix,select,uniform,texture} from 'three/tsl';
import {buildPlane,screenGate,mirrorFrustum} from './spatial17.mjs';
const LAYER=28,WIDTH=448;
export function installPlanar17(room,view){
 const renderer=view.renderer,scene=view.scene,glass=room.glass,material=glass.material,priorOutput=material.outputNode;
 if(priorOutput)throw Error('Unknown existing monitor post-lighting output');
 const plane=buildPlane(glass,room.root),matrixAt=glass.matrixWorld.clone();
 if((plane.sourceFacingIn?T.BackSide:T.FrontSide)!==material.side)throw Error('Actual monitor film has unexpected winding');
 const h=Math.max(1,Math.round(WIDTH*plane.height/plane.width)),depthTexture=new T.DepthTexture(WIDTH,h,T.FloatType);
 const rt=new T.RenderTarget(WIDTH,h,{count:2,type:T.HalfFloatType,format:T.RGBAFormat,minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,depthTexture});
 // Real room materials already write opaque.motion. Keep target names, format & reversed depth compatible.
 rt.textures[0].name='opaque.color';rt.textures[1].name='opaque.motion';rt.textures[0].colorSpace=T.LinearSRGBColorSpace;
 const captureCam=new T.PerspectiveCamera();captureCam.layers.set(LAYER);
 const layerItems=[],lightItems=[];scene.traverse(o=>{if(o.layers.isEnabled(LAYER))throw Error('Optics layer already in use');});
 // Only actual opaque room meshes/lights on this camera. No fake panorama/duplicated room/render tree.
 // Openings have clear alpha zero and retain the probe. Transparent panes do not reflect themselves or
 // refer back to the sampled attachment. Parent visibility, articulated transforms and originals survive.
 room.model.traverse(o=>{if(!o.isMesh||o===glass||[].concat(o.material).some(m=>m.transparent))return;
  for(let p=o;p;p=p.parent)if(Object.keys(p.userData||{}).some(k=>k.startsWith('r188Retired')&&p.userData[k]))return;
  o.layers.enable(LAYER);layerItems.push(o);});
 scene.traverse(o=>{if(o.isLight){o.layers.enable(LAYER);lightItems.push(o);}});
 const projected=uniform(new T.Matrix4()),weight=uniform(0),sample=texture(rt.texture),timing=new T.GPUTimer(renderer);
 material.outputNode=Fn(()=>{
   const clip=projected.mul(vec4(positionWorld,1)),q=clip.xy.div(clip.w.max(1e-6)),uv=vec2(q.x.mul(.5).add(.5),float(.5).sub(q.y.mul(.5)));
   // WebGPU texture coordinates are top-down. No color transform here: texture and output are both linear HDR.
   const texel=sample.sample(uv.clamp(.001,.999)).toVar(),energy=texel.rgb.dot(texel.rgb);
   const valid=clip.w.greaterThan(1e-6).and(uv.x.greaterThan(.001)).and(uv.x.lessThan(.999)).and(uv.y.greaterThan(.001)).and(uv.y.lessThan(.999))
    .and(energy.greaterThanEqual(0)).and(energy.lessThan(1e14)).and(texel.a.greaterThan(.001));
   // Sanitise radiance *before* the mix: zero times NaN is still NaN.
   const radiance=select(valid,texel.rgb.max(vec3(0)),vec3(0)),coverage=select(valid,texel.a.clamp(0,1),float(0));
   const w=weight.mul(coverage);return vec4(mix(output.rgb,radiance,w),output.a.mul(w.mul(.23).add(1)).clamp(.023,.88));
 })();material.needsUpdate=true;
 const lastEye=new T.Vector3(),clear=new T.Color(),eye=new T.Vector3();let valid=false,busy=false,enabled=true,last=-Infinity,next=0,reason='waiting';
 let lastState='',captures=0,skips=0,failures=0,maxDepth=0,depth=0,draws=0,tris=0,lastCPU=0,gpuMs=null,lastGate=null,frustum=null,planeNow=plane,disposed=false;
 const samples=[];
 function capture(now,camera,key){
  const saved={target:renderer.getRenderTarget(),face:renderer.getActiveCubeFace(),mip:renderer.getActiveMipmapLevel(),mrt:renderer.getMRT(),clearColor:renderer.getClearColor(clear),alpha:renderer.getClearAlpha(),ac:renderer.autoClear,acc:renderer.autoClearColor,acd:renderer.autoClearDepth,acs:renderer.autoClearStencil,visible:glass.visible,bg:scene.background,bgn:scene.backgroundNode};
  const shadow=renderer.shadowMap,au=shadow?.autoUpdate,nu=shadow?.needsUpdate,started=performance.now(),br=renderer.info.render;
  let c=br.drawCalls,tr=br.triangles,timer=false;busy=true;depth++;maxDepth=Math.max(maxDepth,depth);
  try{
   const f=mirrorFrustum(planeNow,eye,captureCam);
   glass.visible=false;scene.background=null;scene.backgroundNode=null;
   if(shadow){shadow.autoUpdate=false;shadow.needsUpdate=false;}
   renderer.autoClear=renderer.autoClearColor=renderer.autoClearDepth=renderer.autoClearStencil=true;
   renderer.setMRT(null);renderer.setRenderTarget(rt);renderer.setClearColor(0,0);
   timing.begin();timer=true;renderer.render(scene,captureCam); // same renderer, same scene, original live transforms/light field
   draws=br.drawCalls>=c?br.drawCalls-c:br.drawCalls;tris=br.triangles>=tr?br.triangles-tr:br.triangles;
   projected.value.copy(f.matrix);frustum={eye:eye.toArray(),mirror:f.mirror.toArray(),normal:planeNow.n.toArray(),near:f.near,far:f.far,bounds:f.bounds,matrix:f.matrix.toArray()};
   valid=true;last=now;lastState=key;lastEye.copy(eye);weight.value=.85;reason='real scene reflected eye';captures++;
  }catch(e){valid=false;weight.value=0;failures++;reason=String(e);next=now+5000;console.warn('[room17] retaining local probe after capture failure',e);}
  finally{
   if(timer)try{const measurement=timing.end();void Promise.resolve(measurement).then(q=>{if(!disposed&&q&&Number.isFinite(q.delta)){gpuMs=q.delta;samples.push(q.delta);if(samples.length>96)samples.shift();}},()=>{});}catch{/* Optional timestamp read failure must not prevent state restoration. */}
   glass.visible=saved.visible;scene.background=saved.bg;scene.backgroundNode=saved.bgn;
   if(shadow){shadow.autoUpdate=au;shadow.needsUpdate=nu;}
   renderer.autoClear=saved.ac;renderer.autoClearColor=saved.acc;renderer.autoClearDepth=saved.acd;renderer.autoClearStencil=saved.acs;
   renderer.setRenderTarget(saved.target,saved.face,saved.mip);renderer.setMRT(saved.mrt);renderer.setClearColor(saved.clearColor,saved.alpha);
   depth--;busy=false;lastCPU=performance.now()-started;
  }
 }
 function update(camera,cleanViewProj,now,scale,worldTime,computerUI=false){
  weight.value=0;
  if(computerUI){reason='original active desktop overlay covers display; no extra pass';skips++;return;}
  if(busy||camera!==view.camera||!enabled||disposed){reason=busy?'nonrecursive guard':'off';skips++;return;}
  camera.getWorldPosition(eye);
  // Reject distant outdoor eyes before updating scene/plane extents.
  if(scale<.72||eye.distanceToSquared(planeNow.center)>18){lastGate=null;reason='far / sampling budget';skips++;return;}
  glass.updateWorldMatrix(true,false);if(!matrixAt.equals(glass.matrixWorld)){planeNow=buildPlane(glass,room.root);matrixAt.copy(glass.matrixWorld);valid=false;}
  for(let o=glass;o;o=o.parent)if(!o.visible){lastGate=null;reason='hidden';skips++;return;}
  const gate=lastGate=screenGate(planeNow,eye,cleanViewProj,room.root);if(!gate.visible||now<next){reason=gate.reason;skips++;return;}
  const moved=valid?eye.distanceTo(lastEye):Infinity,lamps=Object.values(room.localLights),key=lamps.map(l=>[l.intensity,l.color.r,l.color.g,l.color.b].map(n=>n.toFixed(3)).join('/')).join('|');
  const interval=gpuMs!=null&&gpuMs>10?500:gpuMs!=null&&gpuMs>5?300:160;
  if(now-last<interval||(valid&&moved<.008&&key===lastState&&now-last<950)){
    weight.value=valid?Math.max(0,1-moved/.075)*.85:0;reason='bounded cached scene';skips++;return;
  }
  capture(now,camera,key);
 }
 function trace(uv){
  if(!valid)return null;const ray=new T.Raycaster();ray.setFromCamera(new T.Vector2(uv[0]*2-1,1-uv[1]*2),captureCam);
  ray.layers.set(LAYER);const c=ray.ray.direction.dot(planeNow.n);if(c<.001)return null;ray.near=captureCam.near/c;ray.far=captureCam.far/c;
  const visible=layerItems.filter(o=>{for(let u=o;u;u=u.parent)if(!u.visible)return false;return true;});
  const hit=ray.intersectObjects(visible,false)[0];if(!hit)return null;
  return {object:hit.object,point:hit.point.toArray(),distance:hit.distance};
 }
 return {update,trace,setEnabled(on){on=!!on;if(enabled!==on){enabled=on;weight.value=0;}},invalidate(){valid=false;},
  target:()=>rt,plane:()=>planeNow,
  snapshot:()=>({enabled,active:valid&&weight.value>0,reason,width:WIDTH,height:h,captures,skips,failures,weight:weight.value,realOpaqueMeshes:layerItems.length,captureLights:lightItems.length,
   sameRenderer:true,sameScene:true,recursiveDepth:maxDepth,source:'current room opaque geometry / real transforms; outside openings retain PMREM',deviationM:planeNow.deviation,center:planeNow.center.toArray(),roomFacingInwardWinding:planeNow.sourceFacingIn,normal:planeNow.n.toArray(),gate:lastGate,frustum,lastDraws:draws,lastTriangles:tris,lastCPUms:lastCPU,latestGPUms:gpuMs,gpuSamplesMs:samples.slice(),resources:{color:'RGBA16F',auxiliary:'RGBA16F motion',depth:'depth32float',totalBytes:WIDTH*h*20}}),
  dispose(){disposed=true;material.outputNode=priorOutput;material.needsUpdate=true;for(const x of [...layerItems,...lightItems])x.layers.disable(LAYER);rt.dispose();}};
}
