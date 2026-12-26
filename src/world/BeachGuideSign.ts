/** World-space wayfinding sign at the approved main-beach approach.
 * Original visual-only geometry; no new physics body, world or save field.
 * Both faces use real local Canvas text and share existing outdoor lighting.
 */
import * as T from 'three/webgpu';
import type { View } from '../render/View.ts';
import type { Physics } from '../physics/Physics.ts';

export type BeachGuideLanguage='zh'|'en';
export const BEACH_GUIDE_NAME='R188_BeachGuideSign';
export const BEACH_GUIDE_STATION=[4.8,11.2] as const;
export const BEACH_GUIDE_YAW=-.43748;
export const BEACH_GUIDE_FACE={width:1.04,height:.91,pixels:[1280,1120] as const};
const HALF_POST=.48,BOARD_Y=1.25,BOARD_W=1.18,BOARD_H=.99,SUNK=.035;
const FONT='"Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei","Segoe UI",Arial,sans-serif';
type GuideSide='front'|'back';
type GuideRow={label:string,lines:readonly string[]};
type GuideFace={title:string,subtitle:string,rows:readonly GuideRow[],foot:string};

export const BEACH_GUIDE_COPY:Record<BeachGuideLanguage,Record<GuideSide,GuideFace>>={
 zh:{
  front:{title:'海滩使用指南',subtitle:'走近并对准工具 · E / 左键拾取',rows:[
   {label:'沙铲',lines:['左键挖沙 · Alt + 左键堆沙 · E 放回']},
   {label:'排球 / 沙滩球',lines:['按住左键 / G 蓄力，松开投掷']},
   {label:'水桶',lines:['对水按住左键盛水 · 对沙按住左键倒水','G 放下水桶']},
   {label:'游泳与船',lines:['C 下潜 · 空格上浮 · 码头 W / E 登船','靠稳后在甲板 Q / 点击码头离船']},
  ],foot:'落水先游回码头旁沙滩，再走木板登船 · 更多见背面'},
  back:{title:'岛上更多玩法',subtitle:'读完再去探索 · 按需选择工具',rows:[
   {label:'沙水工具',lines:['1 手揉沙 · 4 木棍划沟','7 沙墙 · 8 水球 · Tab 工具轮']},
   {label:'石头',lines:['B 生成石头 · Z 撤销']},
   {label:'海上',lines:['Y 钓鱼 · N 钓鱼图鉴','U 潜水手电 · O 船灯']},
   {label:'房间',lines:['L 昼夜 · M 灯光面板','对准电脑 E / 左键 · Shift+M 音乐']},
  ],foot:'原来的岛屿与自由探索都在等你'},
 },
 en:{
  front:{title:'BEACH GUIDE',subtitle:'Aim at a nearby tool · E / left click to pick up',rows:[
   {label:'SHOVEL',lines:['LMB dig · Alt+LMB heap · E return']},
   {label:'BEACH BALL',lines:['Hold LMB / G to charge · release to throw']},
   {label:'BUCKET',lines:['Hold LMB over water to scoop · over sand to pour','G puts the bucket down']},
   {label:'SEA & BOAT',lines:['C dive · Space rise · W / E board at dock','On deck: Q / click dock to leave once alongside']},
  ],foot:'Fell in? Swim to dockside beach; walk aboard. See back.'},
  back:{title:'EXPLORE THE ISLAND',subtitle:'Choose other tools whenever you need them',rows:[
   {label:'SAND & WATER',lines:['1 hand / sand · 4 stick / grooves','7 sand wall · 8 water orb · Tab tool wheel']},
   {label:'ROCKS',lines:['B spawn rocks · Z undo']},
   {label:'AT SEA',lines:['Y fish · N fishing journal','U diving torch · O boat light']},
   {label:'IN THE ROOM',lines:['L day/night · M lighting panel','Aim at PC: E / left click · Shift+M music']},
  ],foot:'Enjoy exploring at your own pace'},
 },
};
type DrawLine={text:string,x:number,y:number,size:number,width:number};
type FaceSurface={canvas:HTMLCanvasElement|null,texture:T.CanvasTexture|null,drawn:DrawLine[]};
function font(weight:number,size:number){return weight+' '+size+'px '+FONT;}
function makeCanvas(w:number,h:number){if(typeof document==='undefined')return null;try{const c=document.createElement('canvas');c.width=w;c.height=h;return c}catch{return null}}
function createFace():FaceSurface{
 const [w,h]=BEACH_GUIDE_FACE.pixels,canvas=makeCanvas(w,h);
 if(!canvas)return {canvas:null,texture:null,drawn:[]};
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
 texture.minFilter=T.LinearMipmapLinearFilter;texture.magFilter=T.LinearFilter;texture.anisotropy=4;texture.generateMipmaps=true;
 return {canvas,texture,drawn:[]};
}
/** Real Canvas text. A short line is never horizontally scaled; if needed,
 * reduce that single measured font size while retaining the exact wording. */
export function paintBeachGuide(surface:FaceSurface,lang:BeachGuideLanguage,side:GuideSide){
 const art=surface.canvas,copy=BEACH_GUIDE_COPY[lang][side];surface.drawn=[];
 if(!art||!surface.texture)return;
 const c=art.getContext('2d');if(!c)return;
 // Extra safe ink margin while retaining the true 1.04m paper.
 const W=art.width,H=art.height,m=130;
 c.fillStyle='#efe4c6';c.fillRect(0,0,W,H);
 const fade=c.createLinearGradient(0,0,W,H);fade.addColorStop(0,'#f4ead1');fade.addColorStop(1,'#e7d7b3');c.fillStyle=fade;c.fillRect(0,0,W,H);
 // Muted original paper fibres and a thin old-sign ink border, all procedural.
 let seed=3177;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 c.fillStyle='rgba(123,93,55,0.045)';
 for(let i=0;i<900;i++){const x=rand()*W,y=rand()*H;c.fillRect(x,y,1+rand()*3,1);}
 c.strokeStyle='#a99065';c.lineWidth=3;c.strokeRect(24,24,W-48,H-48);
 c.fillStyle='#31564a';c.fillRect(m,52,74,9);c.fillRect(m,178,W-2*m,3);
 c.textBaseline='alphabetic';c.textAlign='left';
 const text=(value:string,x:number,y:number,max:number,w:number,start:number,min=35,color='#292c24')=>{
  let size=start;c.font=font(w,size);
  while(size>min&&c.measureText(value).width>max){size--;c.font=font(w,size);}
  const width=c.measureText(value).width;
  c.fillStyle=color;c.fillText(value,x,y);
  surface.drawn.push({text:value,x,y,size,width});
 };
 text(copy.title,m,130,W-2*m,700,lang==='zh'?88:76,50,'#284c40');
 text(copy.subtitle,m,230,W-2*m,500,47,35,'#67553b');
 let y=294;
 for(let i=0;i<copy.rows.length;i++){
  const row=copy.rows[i];
  // Headline plus one/two actual content lines per instruction group.
  text(row.label,m,y,W-2*m,700,lang==='zh'?56:44,39,'#355c4e');
  for(const line of row.lines){y+=61;text(line,m+14,y,W-2*m-20,500,lang==='zh'?55:50,35,'#2e3027');}
  y+=i===copy.rows.length-1?0:74;
 }
 c.strokeStyle='#a99065';c.lineWidth=2;c.beginPath();c.moveTo(m,H-103);c.lineTo(W-m,H-103);c.stroke();
 text(copy.foot,m,H-54,W-2*m,500,40,34,'#6e614d');
 surface.texture.needsUpdate=true;
}
function woodMap(){
 const c=makeCanvas(128,512);if(!c)return null;
 const x=c.getContext('2d');if(!x)return null;
 x.fillStyle='#96724b';x.fillRect(0,0,128,512);
 let seed=17831;const r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(let i=0;i<80;i++){
  const a=r()*128,b=1+r()*4,w1=(r()-.5)*12;
  x.strokeStyle=i%3===0?'rgba(51,37,21,.24)':i%2===0?'rgba(237,206,158,.18)':'rgba(87,59,36,.20)';
  x.lineWidth=b;x.beginPath();x.moveTo(a,-4);x.bezierCurveTo(a+w1,150,a-w1,360,a,516);x.stroke();
 }
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=true;return map;
}
/** Exposes only real authored surface data and actual physical ground samples. */
export class BeachGuideSign{
 readonly root=new T.Group();
 readonly front: T.Mesh;
 readonly back: T.Mesh;
 private readonly posts:T.Mesh[]=[];
 private readonly faceSurfaces:Record<GuideSide,FaceSurface>={front:createFace(),back:createFace()};
 private readonly texWood=woodMap();
 private readonly woodMaterials:T.Material[]=[];
 private groundTimer=0;
 private grounds:[number,number,number]=[NaN,NaN,NaN];
 private language:BeachGuideLanguage='zh';
 private readonly stationWorld=new T.Vector3(BEACH_GUIDE_STATION[0],0,BEACH_GUIDE_STATION[1]);
 constructor(private readonly view:Pick<View,'scene'|'roomLighting'>,private readonly physics:Pick<Physics,'sample'>){
  this.root.name=BEACH_GUIDE_NAME;this.root.userData.r188BeachGuideSign=true;this.root.rotation.y=BEACH_GUIDE_YAW;this.root.position.copy(this.stationWorld);this.root.visible=false;
  const wood=(name:string,color:number)=>{const mat=new T.MeshStandardMaterial({name,color,map:this.texWood,roughness:.86,metalness:0});this.woodMaterials.push(mat);return mat};
  const frame=wood('Weathered honey-wood trim',0xca9f73), plank=wood('Weathered coastal wood',0xdeb288), posts=wood('Dark coastal posts',0xae8765);
  const metal=new T.MeshStandardMaterial({name:'Dark aged steel screws',color:0x4b4438,roughness:.85,metalness:.25});this.woodMaterials.push(metal);
  const add=(n:string,g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0)=>{
   const mesh=new T.Mesh(g,m);mesh.name=n;mesh.position.set(x,y,z);mesh.receiveShadow=true;mesh.castShadow=false;this.root.add(mesh);return mesh;
  };
  for(const [i,x] of [-HALF_POST,HALF_POST].entries())this.posts.push(add('BeachGuide_Post'+(i+1),new T.BoxGeometry(.069,1,.078),posts,x,.8,0));
  add('BeachGuide_SolidBacking',new T.BoxGeometry(BOARD_W,BOARD_H,.064),plank,0,BOARD_Y,0);
  for(const [i,x] of [-.558,.558].entries())add('BeachGuide_SideTrim'+(i+1),new T.BoxGeometry(.064,BOARD_H,.086),frame,x,BOARD_Y,0);
  for(const [i,y] of [BOARD_Y-.471,BOARD_Y+.471].entries())add('BeachGuide_EdgeTrim'+(i+1),new T.BoxGeometry(1.10,.048,.085),frame,0,y,0);
  const face=(side:GuideSide,sign:number)=>{
   const f=this.faceSurfaces[side],mat=new T.MeshStandardMaterial({name:'Beach guide '+side+' printed paper',color:f.texture?0xffffff:0xefe4c6,map:f.texture,roughness:.98,metalness:0,emissiveMap:f.texture,emissive:0xffffff,emissiveIntensity:f.texture?.12:0});
   const m=add(side==='front'?'BeachGuide_Front':'BeachGuide_Back',new T.PlaneGeometry(BEACH_GUIDE_FACE.width,BEACH_GUIDE_FACE.height),mat,0,BOARD_Y,sign*.041); // Above post half-depth .039; below frame lip .043.
   if(sign<0)m.rotation.y=Math.PI;
   m.userData.r188BeachGuideFace=side;m.userData.r188GuideCanvas=true;return m;
  };
  this.front=face('front',1);this.back=face('back',-1);
  for(const sign of [-1,1])for(const x of [-.558,.558])for(const y of [BOARD_Y-.42,BOARD_Y+.42]){
   const m=add('BeachGuide_TrimFastener',new T.CylinderGeometry(.008,.008,.006,8),metal,x,y,sign*.047);
   m.rotation.x=Math.PI*.5;
  }
  this.setLanguage('zh',true);
  // Same WebGPU Swash material conversion and outdoor sun/sky, as BeachShovel.
  view.roomLighting?.configureExterior(this.root);view.scene.add(this.root);
  this.refreshGround();
 }
 setLanguage(language:BeachGuideLanguage,force=false){
  if(language!=='zh'&&language!=='en')return false;
  if(!force&&language===this.language)return false;
  this.language=language;
  paintBeachGuide(this.faceSurfaces.front,language,'front');paintBeachGuide(this.faceSurfaces.back,language,'back');
  return true;
 }
 /** Each base follows the actual common sand sample (including after F6);
  * maintain an upright board and independently adjust each post length. */
 private refreshGround(){
  const [x,z]=BEACH_GUIDE_STATION,c=Math.cos(BEACH_GUIDE_YAW),s=Math.sin(BEACH_GUIDE_YAW);
  const left=this.physics.sample(x-HALF_POST*c,z+HALF_POST*s).sand,right=this.physics.sample(x+HALF_POST*c,z-HALF_POST*s).sand,center=this.physics.sample(x,z).sand;
  if(![left,right,center].every(Number.isFinite))return;
  if(this.root.visible&&Math.max(Math.abs(left-this.grounds[0]),Math.abs(center-this.grounds[1]),Math.abs(right-this.grounds[2]))<.002)return;
  this.grounds=[left,center,right];this.stationWorld.set(x,center,z);this.root.position.copy(this.stationWorld);
  const top=BOARD_Y+BOARD_H*.5-.025;
  for(const [i,height] of [left,right].entries()){
   const bottom=height-center-SUNK,actualTop=Math.max(top,bottom+.03),length=actualTop-bottom;
   this.posts[i].scale.y=length;this.posts[i].position.y=(actualTop+bottom)*.5;
  }
  this.root.visible=true;this.root.updateMatrixWorld(true);
 }
 update(dt:number){
  if(!Number.isFinite(dt)||dt<0)return;
  this.groundTimer-=dt;if(!this.root.visible||this.groundTimer<=0){this.groundTimer=.85;this.refreshGround();}
 }
 snapshot(){
  const side=(key:GuideSide,mesh:T.Mesh)=>{
   const surface=this.faceSurfaces[key],copy=BEACH_GUIDE_COPY[this.language][key];
   return {name:mesh.name,worldCenter:mesh.getWorldPosition(new T.Vector3()).toArray(),normal:new T.Vector3(0,0,1).transformDirection(mesh.matrixWorld).toArray(),canvas:!!surface.canvas,textureSize:[surface.canvas?.width??0,surface.canvas?.height??0],physicalSize:[BEACH_GUIDE_FACE.width,BEACH_GUIDE_FACE.height],paperOffset:Math.abs(mesh.position.z),paperEmissiveIntensity:(mesh.material as T.MeshStandardMaterial).emissiveIntensity,inkInsetPx:130,copy,drawn:surface.drawn.map(line=>({...line}))};
  };
  return {name:this.root.name,language:this.language,visible:this.root.visible,position:this.root.position.toArray(),yaw:this.root.rotation.y,boardWidth:BOARD_W,boardHeight:BOARD_H,ground:[...this.grounds],postSunk:SUNK,posts:this.posts.map((m,i)=>({name:m.name,ground:this.grounds[i===0?0:2],worldCenter:m.getWorldPosition(new T.Vector3()).toArray(),bottom:m.getWorldPosition(new T.Vector3()).y-m.scale.y/2,height:m.scale.y})),front:side('front',this.front),back:side('back',this.back)};
 }
 dispose(){
  this.root.removeFromParent();
  const materials=new Set<T.Material>();
  this.root.traverse(o=>{const m=o as T.Mesh;if(m.isMesh){m.geometry.dispose();for(const mat of Array.isArray(m.material)?m.material:[m.material])materials.add(mat);}});
  for(const m of this.woodMaterials)materials.add(m);materials.forEach(m=>m.dispose());
  this.texWood?.dispose();this.faceSurfaces.front.texture?.dispose();this.faceSurfaces.back.texture?.dispose();
 }
}
