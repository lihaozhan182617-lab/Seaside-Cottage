// Island record-portrait studio: one momentary, fish-only render on the *existing* Island renderer.
// Pass THREE from 'three/webgpu' and createFishVisual from Island. No second WebGPU device,
// composited desktop, game canvas pixels, downloaded images or persistent media are ever read.
export async function portraitBlob(T,renderer,makeFish,id,lengthM,beforeDraw){
 const W=320,H=192,world=new T.Scene(),cam=new T.PerspectiveCamera(34,W/H,.001*lengthM,12*lengthM);
 const model=makeFish(id,lengthM),fish=model.children[0].clone(),g=fish.geometry;g.computeBoundingBox();
 const bounds=g.boundingBox,mid=bounds.getCenter(new T.Vector3()),s=lengthM/(bounds.max.z-bounds.min.z);
 fish.rotation.set(0,0,0);fish.scale.setScalar(s);fish.position.copy(mid).multiplyScalar(-s);fish.frustumCulled=false;world.add(fish);
 // Side-on photograph, not an illustration. Small fore-shortening reveals the jaw and gill scale.
 cam.position.set(1.17*lengthM,.11*lengthM,.10*lengthM);cam.lookAt(0,0,0);cam.updateMatrixWorld();
 world.background=new T.Color(0x183c47);
 world.add(new T.HemisphereLight(0xe7f6ff,0x66929a,1.05));
 const key=new T.DirectionalLight(0xfff0cf,2.4);key.position.set(2,3,2);world.add(key);
 const rim=new T.DirectionalLight(0xb4ecff,1.35);rim.position.set(-1,1,-1);world.add(rim);
 const rt=new T.RenderTarget(W,H,{format:T.RGBAFormat,type:T.UnsignedByteType,colorSpace:T.SRGBColorSpace,depthBuffer:true});
 const prior=renderer.getRenderTarget(),mrt=renderer.getMRT(),color=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
 const auto=[renderer.autoClear,renderer.autoClearColor,renderer.autoClearDepth,renderer.autoClearStencil];let resetPose;
 try{
  try{
   resetPose=beforeDraw?.(fish);renderer.setMRT(null);renderer.autoClear=renderer.autoClearColor=renderer.autoClearDepth=renderer.autoClearStencil=true;
   renderer.setRenderTarget(rt);renderer.render(world,cam);
  }finally{
   renderer.setRenderTarget(prior);renderer.setMRT(mrt);renderer.setClearColor(color,alpha);
   [renderer.autoClear,renderer.autoClearColor,renderer.autoClearDepth,renderer.autoClearStencil]=auto;
   if(typeof resetPose==='function')resetPose();
  }
  const raw=await renderer.readRenderTargetPixelsAsync(rt,0,0,W,H);
  if(raw.byteLength!==W*H*4)throw Error('Unexpected fish-only portrait pixel stride');
  const can=document.createElement('canvas');can.width=W;can.height=H;const ctx=can.getContext('2d');if(!ctx)throw Error('No image buffer');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.byteLength),W,H),0,0);
  // Reject unrendered flat frame rather than labeling a placeholder as a fish photograph.
  const first=[raw[0],raw[1],raw[2]];let occupied=0;for(let i=0;i<raw.length;i+=4){if(Math.max(Math.abs(raw[i]-first[0]),Math.abs(raw[i+1]-first[1]),Math.abs(raw[i+2]-first[2]))>12)occupied++}
  if(occupied<100)throw Error('Fish model not visible in portrait');
  const blob=await new Promise((resolve,reject)=>can.toBlob(b=>b?resolve(b):reject(Error('Portrait unavailable')),'image/webp',.86));
  return {blob,occupied,width:W,height:H};
 }finally{rt.dispose();world.clear();}
}
export class RecordPortraitCache{
 constructor(render){this.render=render;this.byId=new Map();this.queue=Promise.resolve();this.renders=0;this.hits=0;this.errors=0;}
 get(id,kg,cm){
  const prev=this.byId.get(id);if(prev&&prev.kg===kg){this.hits++;return prev.task}
  const rec={kg,id,task:null,url:null};
  const draw=async()=>{const out=await this.render(id,cm/100);const url=URL.createObjectURL(out.blob);rec.url=url;this.renders++;return {url,occupied:out.occupied,bytes:out.blob.size,kg,cm}};
  rec.task=this.queue.then(draw).catch(e=>{if(this.byId.get(id)===rec)this.byId.delete(id);this.errors++;throw e});
  this.queue=rec.task.catch(()=>{});this.byId.set(id,rec);
  if(prev)prev.task.then(()=>URL.revokeObjectURL(prev.url),()=>{});
  return rec.task;
 }
}

