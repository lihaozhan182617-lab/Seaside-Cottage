import {tr,onLanguageChange} from '../ui/locale.ts';
/** Physical, non-movable field guide resting on the original record cabinet.
 * This is a visual/interaction affordance only: FishingSystem owns the single
 * lifetime journal, UI, record portraits and persistence. No new save state.
 */
import * as T from 'three/webgpu';

export const FISHING_BOOK_NAME='R188_RoomFishingFieldGuide';
export const FISHING_BOOK_PROMPT=()=>tr("E / 左键：翻阅海钓图鉴","E / Left click: Read the fishing field guide");
export function isFishingBookHit(o:T.Object3D|null|undefined):boolean{
 for(let n=o;n;n=n.parent)if(n.userData.r188FishingFieldGuide===true)return true;
 return false
}

function coverArt(){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=672;
 const c=canvas.getContext('2d')!;
 const draw=()=>{
 c.fillStyle='#194247';c.fillRect(0,0,512,672);
 c.strokeStyle='#bda777';c.lineWidth=3;c.strokeRect(22,22,468,628);
 c.lineWidth=1;c.strokeRect(31,31,450,610);
 c.textAlign='center';c.fillStyle='#ead9ab';
 c.font='600 22px "Microsoft YaHei",sans-serif';c.fillText('R188  ·  ISLAND',256,66);
 c.font='600 50px "Microsoft YaHei",sans-serif';c.fillText(tr("海钓图鉴","Fishing Guide"),256,153);
 c.font='20px "Microsoft YaHei",sans-serif';c.fillText(tr("岛屿鱼类观察记录","Island Fish Field Notes"),256,201);
 // Original simple field-guide pen illustration; not a copied fish image.
 c.save();c.translate(255,333);
 c.strokeStyle='#ead9ab';c.lineWidth=3;c.beginPath();
 c.moveTo(-147,5);c.bezierCurveTo(-97,-59,-12,-68,53,-28);
 c.quadraticCurveTo(73,-24,96,-13);c.lineTo(145,-56);c.lineTo(129,0);c.lineTo(145,55);c.lineTo(94,19);
 c.bezierCurveTo(18,67,-83,64,-147,5);c.closePath();c.stroke();
 c.beginPath();c.moveTo(-54,-42);c.lineTo(-5,-91);c.lineTo(39,-32);
 c.moveTo(-55,44);c.quadraticCurveTo(-19,88,-2,55);c.moveTo(-73,-31);c.quadraticCurveTo(-53,9,-75,37);
 c.moveTo(-136,7);c.lineTo(-115,5);c.stroke();
 c.beginPath();c.arc(-113,-11,5,0,Math.PI*2);c.fill();
 c.lineWidth=1;c.strokeStyle='#bda777';for(let i=0;i<6;i++){c.beginPath();c.moveTo(-49, -17+i*7);c.bezierCurveTo(-12,-28+i*8,40,-19+i*6,90,2+i*2);c.stroke();}
 c.restore();
 c.strokeStyle='#8aada4';c.lineWidth=2;
 for(let j=0;j<3;j++){c.beginPath();for(let i=0;i<100;i++){const x=81+3.5*i,y=450+j*13+5*Math.sin(i*.16+j);i?c.lineTo(x,y):c.moveTo(x,y)}c.stroke()}
 c.fillStyle='#ead9ab';c.font='20px "Microsoft YaHei",sans-serif';c.fillText(tr("鱼种 · 数量 · 尺寸 · 纪录标本","Species · Count · Size · Records"),256,552);c.font='19px Georgia,serif';c.fillText('FIELD NOTES  /  No. 01',256,610);
 };
 const t=new T.CanvasTexture(canvas);t.name='R188原创海钓图鉴封面';t.colorSpace=T.SRGBColorSpace;draw();const stop=onLanguageChange(()=>{draw();t.needsUpdate=true;});return {t,stop}
}
export function mountFishingBook(model:T.Object3D){
 const group=new T.Group();group.name=FISHING_BOOK_NAME;group.userData.r188FishingFieldGuide=true;
 // Real cabinet top y=.853m. Place the field guide in FRONT of the album sleeves,
 // away from the original chrome lamp (verified original triangle clearance >40mm).
 // Book occupies x=.18..42, z=-1.325..-1.135, wholly on the cabinet (no aisle change).
 group.position.set(.30,.8531,-1.23);model.add(group);
 const cloth=new T.MeshStandardMaterial({name:'R188 guide deep teal binding',color:0x194247,roughness:.91});
 const pages=new T.MeshStandardMaterial({name:'R188 guide matte paper block',color:0xdbcfb0,roughness:.98});
 const edge=new T.MeshStandardMaterial({name:'R188 guide aged paper edge',color:0xbfb399,roughness:.98});
 const {t:map,stop}=coverArt();
 const print=new T.MeshStandardMaterial({name:'R188 guide printed cloth cover',map,color:0xffffff,roughness:.89});
 const make=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,m:T.Material)=>{
  const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),m);mesh.name=name;mesh.position.set(x,y,z);group.add(mesh);return mesh
 };
 make('Guide_BackBinding',.24,.004,.19,0,.002,0,cloth);
 make('Guide_Pages',.227,.021,.177,0,.0145,0,pages);
 make('Guide_Spine',.24,.024,.009,0,.014,.0905,cloth);
 for(let k=0;k<3;k++)make('Guide_PageRuling'+k,.2278,.0005,.1778,0,.007+k*.006,0,edge);
 make('Guide_FrontBinding',.24,.004,.19,0,.027,0,cloth);
 const face=new T.Mesh(new T.PlaneGeometry(.19,.24),print);face.name='Guide_Title';face.position.y=.02915;
 // Cover upright for a reader standing to the right of the cabinet (+X).
 // Plane local right = -Z, local up = -X, normal = +Y.
 face.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(0,0,-1),new T.Vector3(-1,0,0),new T.Vector3(0,1,0)));
 // Portrait art is displayed .19 wide along Z and .24 high along X.
 group.add(face);
 return {group,dispose(){stop();map.dispose();cloth.dispose();pages.dispose();edge.dispose();print.dispose()}}
}
