/**
 * Public distribution substitute for the private supplied gift animation.
 * Original 2D five-point star drawing (the local room already has HiddenStar).
 * No copied character, video, audio, image, network or decoder dependency.
 * The room action, logical state, saved phase and alpha-sensitive interaction
 * are unchanged. One opening animation, then an occasional blink.
 */
import {CanvasTexture,DoubleSide,LinearFilter,Mesh,MeshBasicNodeMaterial,PlaneGeometry,SRGBColorSpace,Vector3,type Object3D,type Raycaster,type Intersection} from 'three/webgpu';
const W=432,H=600,HEIGHT=.72,WIDTH=HEIGHT*W/H;
export const GIFT_PLANE_NAME='R188_PrivateGift2D';
type Mode='closed'|'intro'|'idle'|'blink';
const INTRO=2.4, BLINK=.20, HOLD=3.4;
export class RoomGift2D {
 readonly mesh:Mesh<PlaneGeometry,MeshBasicNodeMaterial>|null;
 private readonly canvas:HTMLCanvasElement|null;
 private readonly ctx:CanvasRenderingContext2D|null;
 private readonly tex:CanvasTexture|null;
 private readonly center=new Vector3();
 private mode:Mode='closed';
 private age=0;
 private drawn=false;
 private intros=0;
 private completed=0;
 private blinks=0;
 constructor(private readonly anchor:Object3D){
  anchor.visible=false;
  let canvas:HTMLCanvasElement|null=null,ctx:CanvasRenderingContext2D|null=null;
  if(typeof document!=='undefined'&&anchor.parent){
   try{canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:true})}catch{}
  }
  this.canvas=canvas;this.ctx=ctx;
  if(!canvas||!ctx||!anchor.parent){this.tex=null;this.mesh=null;return;}
  const tex=this.tex=new CanvasTexture(canvas);
  tex.name='R188 original public gift star';tex.colorSpace=SRGBColorSpace;
  tex.generateMipmaps=false;tex.minFilter=LinearFilter;tex.magFilter=LinearFilter;
  const mat=new MeshBasicNodeMaterial({map:tex,color:0xffffff,transparent:true,alphaTest:.018,depthTest:true,depthWrite:false,side:DoubleSide,toneMapped:false});
  const plane=this.mesh=new Mesh(new PlaneGeometry(WIDTH,HEIGHT),mat);
  plane.name=GIFT_PLANE_NAME;plane.userData.action_id='MysterySeat';plane.userData.r188PrivateGift2D=true;plane.castShadow=false;plane.receiveShadow=false;plane.visible=false;
  anchor.parent.add(plane);
  const native=plane.raycast.bind(plane);
  plane.raycast=(ray:Raycaster,hits:Intersection[])=>{
   if(!plane.visible||!this.drawn)return;
   const found:Intersection[]=[];native(ray,found);
   for(const h of found){
    if(!h.uv)continue;
    const x=Math.min(W-1,Math.max(0,Math.floor(h.uv.x*W))), y=Math.min(H-1,Math.max(0,Math.floor((1-h.uv.y)*H)));
    try{if(ctx!.getImageData(x,y,1,1).data[3]>=32)hits.push(h)}catch{}
   }
  };
 }
 private clear(){this.ctx?.clearRect(0,0,W,H);this.drawn=false;if(this.tex)this.tex.needsUpdate=true}
 private draw(){
  const ctx=this.ctx;
  if(!ctx||!this.tex||this.mode==='closed')return;
  // Restrained, warm original star, with transparent surrounding pixels.
  const t=this.mode==='intro'?Math.min(1,this.age/INTRO):1;
  const jump=this.mode==='intro'?Math.sin(Math.PI*t)*46:0;
  const tilt=this.mode==='intro'?Math.sin(Math.PI*2*t)*.15:0;
  const scale=this.mode==='intro'?.76+.24*Math.min(1,t*2.6):1;
  const blink=this.mode==='blink'?Math.max(.07,1-Math.sin(Math.PI*Math.min(1,this.age/BLINK))):1;
  ctx.clearRect(0,0,W,H);ctx.save();
  ctx.translate(W/2,H*.55-jump);ctx.rotate(tilt);ctx.scale(scale,scale);
  const outer=190,inner=89;
  const g=ctx.createLinearGradient(0,-outer,0,outer);
  g.addColorStop(0,'#fff2a8');g.addColorStop(.55,'#f5ce62');g.addColorStop(1,'#dea249');
  ctx.beginPath();
  for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?inner:outer,x=Math.cos(a)*r,y=Math.sin(a)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.lineWidth=8;ctx.lineJoin='round';ctx.strokeStyle='#c38a39';ctx.stroke();
  // A small original face, eyelids down only during blink.
  ctx.fillStyle='#764b32';
  for(const x of [-36,36]){ctx.beginPath();ctx.ellipse(x,-15,9,15*blink,0,0,Math.PI*2);ctx.fill()}
  ctx.beginPath();ctx.moveTo(-18,30);ctx.quadraticCurveTo(0,47,18,30);ctx.lineWidth=5;ctx.lineCap='round';ctx.strokeStyle='#9d633b';ctx.stroke();
  ctx.restore();
  if(this.mode==='intro'){
   const a=Math.sin(Math.PI*t)*.84;
   for(const [x,y,s] of [[42,173,10],[365,218,9],[384,95,6],[71,95,7],[324,404,7]]){
    ctx.save();ctx.globalAlpha=a;ctx.translate(x,y);ctx.strokeStyle='#fce6a1';ctx.lineWidth=3;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-s,0);ctx.lineTo(s,0);ctx.moveTo(0,-s);ctx.lineTo(0,s);ctx.stroke();ctx.restore();
   }
  }
  this.drawn=true;this.tex.needsUpdate=true;
 }
 open(restored=false){this.age=0;this.mode=restored?'idle':'intro';if(!restored)this.intros++;this.draw()}
 close(){this.mode='closed';this.age=0;if(this.mesh)this.mesh.visible=false;if(this.drawn)this.clear()}
 tick(dt:number,phase:number,camera?:Vector3){
  if(!this.mesh)return;
  const open=this.mode!=='closed',m=this.mesh,k=Math.max(0,Math.min(1,phase)),smooth=k*k*(3-2*k),scale=.15+.85*smooth;
  m.position.copy(this.anchor.position);m.position.y+=.16*scale;m.scale.setScalar(scale);
  if(camera&&open){m.getWorldPosition(this.center);m.lookAt(camera.x,this.center.y,camera.z)}
  if(open){
   this.age+=Math.max(0,Math.min(.25,dt));
   if(this.mode==='intro'&&this.age>=INTRO){this.completed++;this.mode='idle';this.age=0;this.draw()}
   else if(this.mode==='idle'&&this.age>=HOLD){this.blinks++;this.mode='blink';this.age=0;this.draw()}
   else if(this.mode==='blink'&&this.age>=BLINK){this.mode='idle';this.age=0;this.draw()}
   else if(this.mode==='intro'||this.mode==='blink')this.draw();
  }
  m.visible=open&&phase>0&&this.drawn;
 }
 snapshot(){return {mode:this.mode,visible:!!this.mesh?.visible,position:this.mesh?.position.toArray()??null,alpha:this.drawn?'transparent':'unknown',videoActive:false,currentTime:this.mode==='intro'?this.age:0,intros:this.intros,completed:this.completed,blinks:this.blinks,drawn:this.drawn,error:null}}
 dispose(){this.close();this.mesh?.removeFromParent();this.mesh?.geometry.dispose();this.mesh?.material.dispose();this.tex?.dispose()}
}
