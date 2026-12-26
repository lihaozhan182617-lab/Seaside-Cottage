/** Actual geometry proxy only for the existing raw GPU sun depth pass; no visible mesh or extra collider/water map. */
import { BufferGeometry, Float32BufferAttribute, Matrix4, type Mesh, type Object3D, type Material } from 'three/webgpu';
import type { Body, BodyPool } from './BodyPool.ts';

interface Entry {anchor:Object3D;root:Object3D;body:Body;triangles:number;name:string}
const originalName=(o:Object3D)=>String(o.userData.name||o.name);
const visible=(mesh:Object3D,stop:Object3D)=>{for(let p:Object3D|null=mesh;p;p=p.parent){if(!p.visible)return false;if(p===stop)break}return true};
function combine(meshes:Mesh[],root:Object3D):BufferGeometry {
  const inverse=new Matrix4().copy(root.matrixWorld).invert();
  const xyz:number[]=[],tri:number[]=[];
  for(const mesh of meshes){
    const g=mesh.geometry,p=g.getAttribute('position'),ix=g.index;
    if(!p?.count)continue;
    const m=new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld).elements;
    const start=xyz.length/3;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      xyz.push(m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]);
    }
    for(let i=0;i<(ix?.count??p.count);i++)tri.push(start+(ix?ix.getX(i):i));
  }
  const result=new BufferGeometry();result.setAttribute('position',new Float32BufferAttribute(new Float32Array(xyz),3));result.setIndex(tri);return result;
}
function anchorFor(mesh:Object3D,root:Object3D):Object3D {
  for(let p:Object3D|null=mesh;p&&p!==root;p=p.parent){
    const n=originalName(p);
    if(/(^DoorPivot$|^Drawer[1-4]$|^ChairBase$|^ChairSeat$|^Slat[ _.\-]?\d+|百叶.*(叶片|帘片)|^MysterySeat$|^MonitorPivot$|^RecordLid$)/i.test(n)||p.userData.roomDynamicShadow===true)return p;
  }
  let a=mesh;while(a.parent&&a.parent!==root)a=a.parent;return a;
}
export class RoomShadowRig {
  entries:Entry[]=[];
  meshes=0;
  constructor(private pool:BodyPool) {}
  mount(root:Object3D,why:string):void{
    root.updateMatrixWorld(true);
    const groups=new Map<Object3D,Mesh[]>();
    root.traverse(o=>{
      const m=o as Mesh;
      if(!m.isMesh||!visible(m,root)||m.userData.roomNoShadow===true)return;
      if(why==='room34'&&!m.castShadow)return;
      const materials=Array.isArray(m.material)?m.material:[m.material];
      if(materials.some((x:Material)=>x.transparent&&x.opacity<.92))return;
      const n=originalName(m);
      if(/窗玻璃|玻璃面板|屏幕反射|acrylic|optical.glass/i.test(n))return;
      const a=why==='room34'?anchorFor(m,root):root;let list=groups.get(a);if(!list)groups.set(a,list=[]);
      list.push(m);this.meshes++;
    });
    for(const [anchor,meshes] of groups){
      const geometry=combine(meshes,anchor),n=(geometry.index?.count??0)/3;
      if(!n)continue;
      // Only low range used; no second shape copy and no solver registration.
      const shape=this.pool.addShape([],geometry);
      const b=this.pool.addBody(shape,anchor.matrixWorld.clone(),{fixed:anchor===root,castShadow:true});
      b.hydraulic=false;b.prints=false;b.rests=false;
      this.entries.push({anchor,root,body:b,triangles:n,name:why+'/'+originalName(anchor)});
      geometry.dispose();
    }
  }
  sync():void{
    for(const a of this.entries){
      a.anchor.updateWorldMatrix(true,false);
      a.body.matrix.copy(a.anchor.matrixWorld);
      a.body.visible=visible(a.anchor,a.root);
    }
    this.pool.flush();
  }
  snapshot(){return{meshes:this.meshes,groups:this.entries.length,triangles:this.entries.reduce((s,e)=>s+e.triangles,0),activeTriangles:this.entries.reduce((s,e)=>s+(e.body.visible?e.triangles:0),0),casters:this.entries.map(e=>({name:e.name,triangles:e.triangles,visible:e.body.visible}))};}
}
