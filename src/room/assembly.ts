// @ts-nocheck
import * as T from 'three/webgpu';
import {installInput27} from './input27.ts';
const norm=n=>n.replaceAll(' ','_'), is=(o,n)=>o?.name===n||o?.name.startsWith(n+'.');
function assert(ok,msg){if(!ok)throw Error('room34 assembly: '+msg)}
function meshList(root){const a=[];root.traverse(o=>{if(o.isMesh)a.push(o)});return a}
const get=(root,n)=>{const o=root.getObjectByName(n)||root.getObjectByName(norm(n));assert(o,'missing '+n);return o};
const retire=(mesh,stage)=>{mesh.visible=false;mesh.castShadow=false;mesh.receiveShadow=false;mesh.userData['r188Retired'+stage]=true};
function attachTo(model,pack,parent){model.add(pack);model.updateMatrixWorld(true);parent.updateMatrixWorld(true)}
export async function assembleRoom(g,assets,rig,camera){
 const model=g.scene,original=meshList(model),retired={},groups={};
 model.updateMatrixWorld(true);
 const hide=(items,stage,expected)=>{assert(items.length===expected,'stage'+stage+' retired expected '+expected+', found '+items.map(o=>o.name).join('/'));retired[stage]=items.map(o=>o.name);items.forEach(o=>retire(o,stage))};
 const oldMonitor=get(model,'Monitor'),work=get(model,'30_工作区占位'),task=get(model,'TaskLamp'),platter=get(model,'Platter');
 const oldScreen=oldMonitor.children.find(c=>c.name.endsWith('屏幕'));
 assert(oldScreen?.isMesh,'missing original screen emissive anchor');
 const deskPack=assets.display.scene,monitor=deskPack.children.find(o=>is(o,'Monitor27')),mini=deskPack.children.find(o=>is(o,'MiniCompute27'));
 let lcd,glass;monitor?.traverse(o=>{if(is(o,'Display27_LCD_Surface'))lcd=o;if(is(o,'Display27_Optical_Glass'))glass=o});
 assert(monitor&&mini&&lcd?.isMesh&&glass?.isMesh&&lcd.material.emissiveMap,'display_compute30 optical pack');
 const oldMon=meshList(oldMonitor);
 attachTo(model,deskPack,oldMonitor);oldMonitor.attach(monitor);work.attach(mini);oldMonitor.userData.r188Desktop27=true;oldMon.forEach(o=>retire(o,27));retired.monitor=oldMon.map(o=>o.name);
 hide(original.filter(o=>/^(30_工作区占位_·_(漆|黑钢)_·_合批)$/.test(norm(o.name))),27,2);
 // Preserve all authored replacement assemblies at original exact local/world coordinates.
 const input=await installInput27({asset:assets.input,world:model,camera,batch:true});
 const accessories=assets.accessories.scene;
 const aNames=['Lamp','FileBoxes','Plant','DeskSmall','Cables'];
 const aGroups=Object.fromEntries(aNames.map(n=>[n,get(accessories,'R18827_'+n)]));
 const aOld=new Set(['TaskLamp_·_铬_·_合批','TaskLamp_·_黑钢_·_合批','30_工作区占位_·_铬_·_合批','30_工作区占位_·_靛_·_合批','32_窗侧占位_·_叶_·_合批','32_窗侧占位_·_花盆','32_窗侧占位_·_盆土']);
 const aRetired=original.filter(o=>aOld.has(norm(o.name)));hide(aRetired,'27Accessories',7);
 // Original hidden shell stays in graph as a pure action hit anchor if needed by collision/ray layer.
 aRetired.filter(o=>o.name.startsWith('TaskLamp')).forEach(o=>o.userData.r188HitOnly27=true);
 attachTo(model,accessories,task);task.attach(aGroups.Lamp);
 groups.accessories=aNames.map(n=>({name:n,parent:aGroups[n].parent.name,meshes:meshList(aGroups[n]).length}));
 const lived=assets.livedin.scene,lNames=['WallGallery','RecordSleeves','BasketBooks','ReadingCart','DeskNotes','PlatterLabel'],lGroups=Object.fromEntries(lNames.map(n=>[n,get(lived,'R18828_'+n)]));
 const lOld=new Set(['31_唱机与挂画_·_漆_·_合批','31_唱机与挂画_·_唱片_·_合批','31_唱机与挂画_·_靛_·_合批','24_收纳车_·_毯_·_合批']);
 hide(original.filter(o=>lOld.has(norm(o.name))),28,4);
 const lbl=meshList(platter).filter(o=>/盘标|盘标记号/.test(o.name));lbl.forEach(o=>retire(o,28));retired.recordLabel=lbl.map(o=>o.name);
 attachTo(model,lived,platter);platter.attach(lGroups.PlatterLabel);
 groups.livedin=lNames.map(n=>({name:n,parent:lGroups[n].parent.name,meshes:meshList(lGroups[n]).length}));
 // Cabinet Stage32 replacement: nine parts categories assigned to unchanged four 285mm pivot axes.
 const drawers=Array.from({length:4},(_,i)=>get(model,'Drawer'+(i+1))),frame=drawers[0].parent;
 assert(drawers.every(o=>o.parent===frame&&Math.abs(o.userData.travel_m-.285)<1e-6),'drawers home');
 const cabinetOld=frame.children.filter(o=>o.isMesh&&o.name.startsWith('21_')).concat(...drawers.map(d=>d.children.filter(o=>o.isMesh&&/^(21_|Drawer[1-4]_)/.test(o.name))));
 const cab=assets.cabinet.scene,cabMeshes=meshList(cab);hide(cabinetOld,32,19);
 model.add(cab);model.updateMatrixWorld(true);const carriers=drawers.map((d,i)=>{let pivot=new T.Group();pivot.name='CB32_Carrier'+(i+1);frame.add(pivot);return pivot});model.updateMatrixWorld(true);
 const cat={};for(const o of cabMeshes){const k=o.userData.cb32_group,i=Number(k?.slice(1))-1;assert(/^(Fixed|[DM][1-4])$/.test(k),'cabinet group '+k);const anchor=k==='Fixed'?frame:k[0]==='D'?drawers[i]:carriers[i];anchor.attach(o);o.userData.cab32Part=true;cat[k]=(cat[k]||0)+1}
 assert(Object.keys(cat).length===9,'nine cabinet groups');
 const homes=drawers.map(d=>d.position.x),carrierHomes=carriers.map(d=>d.position.x);
 groups.cabinet={counts:cat,batches:cabMeshes.length,travelM:.285};
 // Sofa stage33 uses independent two closed shell meshes. Keep all authored position/normal/color/uv/visibility.
 const sofaOld=original.filter(o=>norm(o.name).startsWith('13_')&&o.material?.name==='棕绒');assert(sofaOld.length===1,'sofa source');
 const sofaPack=assets.sofa.scene,sofaMeshes=meshList(sofaPack);assert(sofaMeshes.length===2&&sofaMeshes.every(o=>o.geometry.attributes.position&&o.geometry.attributes.normal&&o.geometry.attributes.color&&o.geometry.attributes.uv1),'closed sofa shells attributes');
 const oldSofaMat=sofaOld[0].material,sofaParent=sofaOld[0].parent;
 model.add(sofaPack);model.updateMatrixWorld(true);for(const o of sofaMeshes){sofaParent.attach(o);o.geometry.setAttribute('sc33VisibilityUV',o.geometry.attributes.uv1);o.material=oldSofaMat.clone();o.userData.sofa33=true}
 hide(sofaOld,33,1);groups.sofa={batches:sofaMeshes.length,parent:sofaParent.name,materials:sofaMeshes.map(m=>m.material.name)};
 // Stage34 genuine 1440 raised curls and independent castors, two continuous chrome tubes.
 const base=get(model,'ChairBase'),seat=get(model,'ChairSeat'),stool=get(model,'MysterySeat');assert(seat.parent===base&&stool.getObjectByName('HiddenStar'),'chair/stool anchors');
 const old34=[...base.children.filter(o=>o.isMesh),...seat.children.filter(o=>o.isMesh&&o.material?.name==='铬'),...stool.children.filter(o=>o.isMesh)];hide(old34,34,5);assert(old34.every(o=>o.material?.name!=='蓝织'),'do not retire seat textile');
 const pack34=assets.pile.scene,mesh34=meshList(pack34);assert(rig?.length===5&&mesh34.length>=12,'castor rig data');
 model.add(pack34);model.updateMatrixWorld(true);
 const pos=v=>new T.Vector3(v[0],v[2],-v[1]),wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 const cast=rig.map(w=>{const fork=new T.Group(),wheel=new T.Group();fork.name='PC34_kingpin'+w.i;wheel.name='PC34_axle'+w.i;base.add(fork);fork.position.copy(base.worldToLocal(pos(w.pinBlender)));fork.updateWorldMatrix(true,false);fork.add(wheel);wheel.position.copy(fork.worldToLocal(pos(w.axleBlender)));wheel.updateWorldMatrix(true,false);return{fork,wheel,heading:pos(w.restForwardBlender).normalize(),axis:pos(w.axisBlender).normalize(),yaw:0,spin:0,travel:0}});
 for(const o of mesh34){const k=o.userData.motion34,anchor=k==='Pouf'?stool:k==='Base'?base:k==='Seat'?seat:k?.startsWith('Wheel')?cast[Number(k.slice(5))]?.wheel:k?.startsWith('Fork')?cast[Number(k.slice(4))]?.fork:null;assert(anchor,'pile motion34 '+k);anchor.attach(o)}
 const prev=base.position.clone(),delta=new T.Vector3(),direction=new T.Vector3(),up=new T.Vector3(0,1,0);
 groups.pileChair={batches:mesh34.length,casters:cast.length};
 // Original supplementary seam/knit detail remains; hide only sofa sections explicitly retired in Stage33.
 const seams=assets.seams.scene;model.add(seams);model.updateMatrixWorld(true);
 const chairDetail=get(seams,'Detail_Chair');seat.attach(chairDetail);
 const seamOld=meshList(seams).filter(o=>norm(o.name).startsWith('13_')&&o.material?.name?.startsWith('R188 Detail sofa'));seamOld.forEach(o=>retire(o,33));retired.sofaSeams=seamOld.map(o=>o.name);
 // Retain the small genuine plate geometry at the original record-player hinge; earlier desk objects are superseded.
 const deck=get(model,'31_唱机与挂画'),plateMat=new T.MeshStandardMaterial({name:'Stage24 turntable recessed plates',color:0x41454a,roughness:.54,metalness:0});
 for(const z of [-1.008,-1.381]){const q=new T.Mesh(new T.BoxGeometry(.023,.010,.042),plateMat);q.name='R188_24_TurntableHingePlate';q.position.set(.048,.054,z);q.userData.r188Decorative=true;deck.add(q)}
 // Preserve original visual axes; use action tags already serialized and inherited.
 get(model,'HiddenStar').visible=false;
 // set default blind pose exactly to Stage31 angle; 26 slat node IDs retained.
 for(let i=0;i<26;i++)get(model,'Slat'+String(i).padStart(2,'0')).rotation.x=Math.atan(1.75);
 function update(dt,camera){
  for(let i=0;i<4;i++)carriers[i].position.x=carrierHomes[i]+.5*(drawers[i].position.x-homes[i]);
  delta.copy(base.position).sub(prev);prev.copy(base.position);const dl=delta.length();
  if(dl>=8e-8)for(const c of cast){let aim=wrap(Math.atan2(-delta.z,delta.x)-Math.atan2(-c.heading.z,c.heading.x)),dif=wrap(aim-c.yaw);if(Math.abs(dif)>Math.PI*.58)dif=wrap(dif+Math.PI);c.yaw=wrap(c.yaw+dif*(1-Math.exp(-dl/.024)));c.fork.rotation.y=c.yaw;direction.copy(c.heading).applyAxisAngle(up,c.yaw);const d=delta.dot(direction);c.spin=wrap(c.spin+d/.025);c.travel+=Math.abs(d);c.wheel.quaternion.setFromAxisAngle(c.axis,c.spin)}
  input.update(dt)
 }
 model.updateMatrixWorld(true);
 return {model,input,lcd,glass,oldScreen,drawers,carriers,chairBase:base,chairSeat:seat,stool,cast,retired,groups,update,stats(){return {groups,retired,carriers:carriers.map(o=>o.position.x),cast:cast.map(c=>({yaw:c.yaw,spin:c.spin,travel:c.travel})),input:input.snapshot()}}}
}
