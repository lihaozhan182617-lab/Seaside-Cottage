/** Conservative portal culling: the real walls/window/blinds/door remain. Interior furniture may only be hidden
 * when the camera is outside and cannot see through either actual opening. No LOD/resolution reduction in room. */
import { Vector3, type PerspectiveCamera, type Object3D } from 'three/webgpu';
const O=[-4.770313169806236,1.48,10.288160659982975] as const;
const name=(o:Object3D)=>String(o.userData.name||o.name);
const world=(x:number,y:number,z:number)=>new Vector3(x+O[0],y+O[1],z+O[2]);
const north=[world(.9,.9,-4.30),world(2.30,.9,-4.30),world(.9,2.30,-4.30),world(2.30,2.30,-4.30)];
const south=[world(.485,0,.25),world(1.385,0,.25),world(.485,2.1,.25),world(1.385,2.1,.25)];
export class RoomVisibility {
  private visible=true;
  private readonly interior:Array<{o:Object3D,was:boolean}>;
  private last={detailVisible:true,reason:'interior',hiddenGroups:0};
  constructor(readonly model:Object3D,private readonly door:()=>number){
    // Architecture 01/02/03/40/41, original DoorPivot and glass/blinds always remain, including their actual shadows.
    this.interior=model.children.filter(o=>!(/^(01[ _]|02[ _]|03[ _]|40[ _]|41[ _]|90[ _]|DoorPivot$)/.test(name(o)))).map(o=>({o,was:o.visible}));
  }
  private projected(points:Vector3[],c:PerspectiveCamera):boolean{
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,front=0;
    for(const w of points){
      const view=w.clone().applyMatrix4(c.matrixWorldInverse);
      if(view.z<-.015){front++;const p=w.clone().project(c);minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)}
    }
    // If a near plane slices a portal, retain the details conservatively.
    return front>0&&(front<points.length||(maxX>=-1.25&&minX<=1.25&&maxY>=-1.25&&minY<=1.25));
  }
  update(c:PerspectiveCamera):void{
    const p=c.position,x=p.x-O[0],y=p.y-O[1],z=p.z-O[2],outsideX=Math.max(0,-.25-x,x-3.45),outsideZ=Math.max(0,-4.45-z,z-.25),outsideY=Math.max(0,-.10-y,y-2.7);
    // Preserve all interior detail near any wall/corner or while traversing the threshold.
    let show=Math.hypot(outsideX,outsideY,outsideZ)<.85,why=show?'inside / near boundary':'outside, solid house occlusion';
    if(!show&&z<-4.30&&this.projected(north,c)){show=true;why='actual north window in view'}
    if(!show&&z>.10&&this.door()>.025&&this.projected(south,c)){show=true;why='actual open door in view'}
    if(show!==this.visible){
      this.visible=show;
      for(const {o,was} of this.interior)o.visible=show&&was;
    }
    this.last={detailVisible:show,reason:why,hiddenGroups:show?0:this.interior.filter(r=>r.was).length};
  }
  snapshot(){return this.last}
}
