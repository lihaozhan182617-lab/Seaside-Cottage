// @ts-nocheck
import * as T from 'three/webgpu';
import {vec2,vec3,vec4,float,texture,uv,positionLocal,positionWorld,positionView,normalLocal,normalWorld,normalView,materialColor,materialNormal,materialRoughness,select,smoothstep,attribute,mrt,lights,mix,output} from 'three/tsl';
const color=(m,value)=>m.color.setHex(value), clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const norm=n=>n.replaceAll(' ','_');
export function roomMaterialMRT(material){
 // Swash renderer's active MRT owns opaque.color. A local material appends the required motion attachment.
 // Stationary source meshes = no object-motion; dynamic geometry remains an explicit TAA validation item.
 material.mrtNode=mrt({'opaque.motion':vec4(0)});return material
}
export function toRoomNodeMaterial(material,{renderer,lightList=null,opaque=true}={}){
 if(material.isNodeMaterial){if(opaque)roomMaterialMRT(material);if(lightList)material.lightsNode=lights(lightList);return material}
 let m;
 if(renderer?.library?.fromMaterial)m=renderer.library.fromMaterial(material);
 else {m=material.isMeshPhysicalMaterial?new T.MeshPhysicalNodeMaterial():material.isMeshStandardMaterial?new T.MeshStandardNodeMaterial():new T.MeshBasicNodeMaterial();for(const key in material)m[key]=material[key];}
 if(!m)throw Error('Unsupported R188 material '+material.type+' '+material.name);
 if(lightList&&m.lights)m.lightsNode=lights(lightList);
 if(opaque)roomMaterialMRT(m);return m
}
function physical(m){
 if(m.isMeshPhysicalMaterial)return m;
 const p=new T.MeshPhysicalMaterial(); T.MeshStandardMaterial.prototype.copy.call(p,m);p.name=m.name;return p
}
const profiles=[
 {id:'sofa',asset:'velour_velvet',proj:0,n:1.02,r:.37,t:.26,prior:0,hit:(n,m)=>m==='棕绒'},
 {id:'duvet',asset:'rough_linen',proj:1,n:.37,r:.48,t:.15,prior:.48,uv:[.414,.515],hit:(n,m)=>m.includes('条纹')},
 {id:'sheet',asset:'stretch_poplin',proj:1,n:.38,r:.45,t:.12,prior:.46,uv:[.38,.38],hit:(n,m)=>m.includes('床笠')},
 {id:'carpet',asset:'Carpet015',proj:2,n:.48,r:.46,t:.20,prior:.53,hit:(n,m)=>m.includes('地面')&&!m.includes('/ 02')||n.startsWith('12_')&&/^(毯|场)$/.test(m)},
 {id:'oak',asset:'oak_wood_planks',proj:2,n:.30,r:.39,t:.20,prior:.72,hit:(n,m)=>m.includes('地面')&&m.includes('/ 02')},
 {id:'paint',asset:'white_plaster_02',proj:2,n:.23,r:.31,t:.095,prior:.65,hit:(n,m)=>m==='墙'},
 {id:'chair',asset:'rough_linen',proj:1,n:.35,r:.42,t:.11,prior:.55,uv:[.045,.045],hit:(n,m)=>m==='蓝织'},
 {id:'stool',asset:'velour_velvet',proj:0,n:.37,r:.42,t:.12,prior:.52,hit:(n,m)=>m==='绒黄'}
];
function finiteUnit(v,fallback){
 const len=v.dot(v),ok=len.greaterThan(1e-10).and(len.lessThan(1e8));
 return select(ok,v.mul(len.max(1e-10).sqrt().reciprocal()),fallback)
}
export async function loadRoomScans({base,textureLoader=new T.TextureLoader(),get=async(name,kind)=>{const r=await fetch(base+name);if(!r.ok)throw Error('Room34 '+name+' '+r.status);return r[kind]()}}){
 const manifest=await get('scan29/manifest.json','json');if(manifest.version!==29||Object.keys(manifest.assets).length!==6)throw Error('invalid Scan29 pack');
 const tx=new Map(await Promise.all(Object.entries(manifest.assets).map(async([id,a])=>{
  if(a.tileMeters.length!==2||a.tileMeters.some(x=>!Number.isFinite(x)||x<=0))throw Error('Scan29 units');
  const t=await textureLoader.loadAsync(base+'scan29/'+a.file);if(t.image?.width!==a.resolution[0]||t.image?.height!==a.resolution[1])throw Error('Scan29 '+id+' image size mismatch');
  Object.assign(t,{name:'CC0 Scan29 '+id,colorSpace:T.NoColorSpace,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,magFilter:T.LinearFilter,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true,premultiplyAlpha:false,flipY:true,anisotropy:8});t.needsUpdate=true;return[id,t]
 })));
 const deskEdge=await textureLoader.loadAsync(base+'details/desktop-edge27.png');Object.assign(deskEdge,{colorSpace:T.SRGBColorSpace,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,anisotropy:8});deskEdge.needsUpdate=true;
 const bytes=new Uint8Array(await get('details/cabinet32-cavity.bin','arrayBuffer'));if(bytes.length!==48*160*4)throw Error('CB32 cavity size');
 const cavity=new T.DataTexture(bytes,48,160,T.RGBAFormat,T.UnsignedByteType);Object.assign(cavity,{minFilter:T.LinearFilter,magFilter:T.LinearFilter,wrapS:T.ClampToEdgeWrapping,wrapT:T.ClampToEdgeWrapping,generateMipmaps:false,colorSpace:T.NoColorSpace,name:'CB32 measured cavity visibility'});cavity.needsUpdate=true;
 return {manifest,tx,deskEdge,cavity,dispose(){tx.forEach(t=>t.dispose());deskEdge.dispose();cavity.dispose()}}
}
function scanNode(m,p,rec,source){
 // Physical metre-scale for walls/floor; same original cloth UV repeat audit for bed/chair.
 // For upholstered microtexture use dominant projection to avoid 3× fragment samples. This is
 // explicitly a WebGPU TSL approximation of original triplanar variant, not GLSL string replay.
 const tile=vec2(...rec.tileMeters),P=positionLocal,N=normalLocal.abs();
 const st=p.proj===1?uv().mul(vec2(p.uv[0]/rec.tileMeters[0],p.uv[1]/rec.tileMeters[1])):select(N.x.greaterThanEqual(N.y.max(N.z)),P.zy.div(tile).add(vec2(.12,.37)),select(N.y.greaterThanEqual(N.z),P.xz.div(tile),P.xy.div(tile).add(vec2(.41,.19))));
 const tx=texture(source,st),ds=st.dFdx(),dt=st.dFdy(),dx=positionView.dFdx(),dy=positionView.dFdy();
 const base=finiteUnit(materialNormal,normalView.normalize());
 const p1=dy.cross(base),p0=base.cross(dx),Tn=p1.mul(ds.x).add(p0.mul(dt.x)),Bn=p1.mul(ds.y).add(p0.mul(dt.y));
 const len=Tn.dot(Tn).max(Bn.dot(Bn)).max(1e-12),enc=tx.rg.mul(2).sub(1),slope=enc.mul(float(1).sub(enc.dot(enc)).max(.12).sqrt().reciprocal());
 let n=Tn.mul(slope.x).add(Bn.mul(slope.y)).mul(len.sqrt().reciprocal());
 n=n.mul(float(.74).div(n.dot(n).max(.74)).sqrt());
 const pix=positionLocal.dFdx().length().max(positionLocal.dFdy().length()),support=smoothstep(.0015,.0105,pix).oneMinus();
 m.normalNode=finiteUnit(base.add(n.mul(p.n).mul(support)),base);
 m.roughnessNode=materialRoughness.add(tx.b.sub(rec.roughMean).mul(p.r)).clamp(.065,1);
 const fine=tx.a.sub(.85).div(.12).clamp(-1,1),tint=fine.mul(p.t).mul(float(.36).add(support.mul(.64))).add(1).clamp(.72,1.28);
 m.colorNode=materialColor.mul(tint);
 m.userData.r188Scan29={asset:p.asset,profile:p.id,tileMeters:rec.tileMeters,normalStrength:p.n,roughnessStrength:p.r,projection:p.proj===1?'original audited cloth UV':'object local metre dominant plane'};
 if(m.normalMap&&m.normalScale)m.normalScale.multiplyScalar(p.prior)
}
function materialRecipe(mesh,original){
 const n=norm(mesh.name),mat=original.name||'',p=profiles.find(p=>p.hit(n,mat));
 let special=mesh.userData.sofa33?'sofa33':n.startsWith('20_')&&n.endsWith('台面')?'desk':n.startsWith('20_')&&n.includes('榉木')?'deskWood':/^Slat\d+$/.test(n)?'slat':/Display27_LCD_Surface/.test(n)?'lcd':/Display27_Optical_Glass/.test(n)?'screenGlass':(/GalleryAcrylic/.test(mat)?'galleryGlass':/窗玻璃/.test(n)?'windowGlass':/防尘盖|侧翼|盖沿/.test(n)&&n.startsWith('31_')?'dustCover':null);
 const metal=/铬|Chrome|Polished_Nickel|Brushed_Steel|StandoffNickel|PenTrimNickel/.test(mat);
 if(!special&&metal)special=n.startsWith('32_')&&n.endsWith('画框')?'pictureChrome':n.startsWith('24_')?'basketChrome':n.startsWith('22_')?'trunkChrome':n.startsWith('31_')&&n.includes('旋钮')?'turntableKnob':'metal';
 if(!special&&mat==='皮')special='leather';
 if(!special&&/Platter/.test(n)&&/唱片/.test(mat))special='record';
 if(!special&&/31_/.test(n)&&n.endsWith('唱机底座'))special='recordBase';
 return {p,special,kind:mesh.userData.room34StaticKind||'dynamic',metal}
}
function applyFinish(m,mesh,q){
 const {special,p}=q,n=norm(mesh.name);
 if(special==='sofa33'){m.color.setRGB(.116,.067,.040);m.vertexColors=true;m.map=m.normalMap=m.roughnessMap=m.metalnessMap=m.aoMap=null;m.metalness=0;m.roughness=.825;m.side=T.FrontSide;m.sheen=1;m.sheenColor.setRGB(.276,.194,.126);m.sheenRoughness=.71;m.specularIntensity=.40;m.clearcoat=0;m.ior=1.46;}
 else if(special==='desk'){color(m,0x363635);m.roughness=.675;m.metalness=0;m.roughnessMap=m.metalnessMap=null;}
 else if(special==='deskWood'){m.color.setRGB(.99,.99,1);m.normalScale?.multiplyScalar(.4)}
 else if(special==='slat'){color(m,0xe7e5dc);m.roughness=.48;m.metalness=.055;m.roughnessMap=m.metalnessMap=null;}
 else if(special==='lcd'){m.emissive.setRGB(1,1,1);m.color.setRGB(.13,.13,.13);m.emissiveIntensity=.82;m.roughness=.68;m.metalness=0;}
 else if(special==='screenGlass'){m.transparent=true;m.opacity=.048;m.depthWrite=false;m.roughness=.108;m.metalness=0;m.ior=1.49;m.specularIntensity=.88;m.side=T.BackSide;m.forceSinglePass=true;mesh.renderOrder=3;}
 else if(special==='windowGlass'){m.transparent=true;m.opacity=.024;m.depthWrite=false;m.roughness=.23;m.metalness=0;m.specularIntensity=.16;m.side=T.DoubleSide;}
 else if(special==='galleryGlass'){m.transparent=true;m.opacity=.07;m.depthWrite=false;m.roughness=.165;m.metalness=0;m.specularIntensity=.87;m.ior=1.49;m.side=T.FrontSide;}
 else if(special==='dustCover'){m.transparent=true;m.opacity=n.includes('盖沿')?.24:n.includes('侧翼')?.15:.105;m.depthWrite=false;m.color.setHex(0xe5eee9);m.roughness=.13;m.metalness=0;m.ior=1.49;m.side=T.FrontSide;m.forceSinglePass=true;}
 else if(special==='basketChrome'||special==='trunkChrome'){m.color.setHex(special==='basketChrome'?0xaeb8bd:0xb2b9bc);m.roughness=.312;m.metalness=.958;m.roughnessMap=m.metalnessMap=null;m.normalScale?.multiplyScalar(.32)}
 else if(special==='pictureChrome'){m.metalness=.965;m.roughness=.205;m.roughnessMap=m.metalnessMap=null;m.normalScale?.multiplyScalar(.43);m.userData.r188FinishEnvScale=.9;}
 else if(special==='turntableKnob'){m.color.setHex(0xbac0c2);m.roughness=.27;m.metalness=.965;m.roughnessMap=m.metalnessMap=null;m.normalScale?.multiplyScalar(.43);}
 else if(special==='metal'&&m.name.includes('铬')){m.color.setHex(0xbac0c2);m.roughness=.235;m.metalness=.94;m.roughnessMap=m.metalnessMap=null;}
 else if(special==='leather'){m.metalness=0;m.metalnessMap=null;if(m.sheenColor){m.sheen=.05;m.sheenColor.setHex(0xa4a4a4);m.sheenRoughness=.72}}
 else if(special==='record'){m.color.setHex(0x22252a);m.roughness=.224;m.metalness=.02;m.roughnessMap=m.metalnessMap=null}
 else if(special==='recordBase'){m.color.setHex(0x232529);m.roughness=.39;m.metalness=.055;m.roughnessMap=m.metalnessMap=null}
 if(p&&m.sheenColor&&special!=='sofa33'&&p.id!=='paint'){m.sheen=1;m.sheenColor.setHex(p.id==='chair'?0xdfeaff:0xffffff).multiplyScalar(p.id==='duvet'?.31:p.id==='sheet'?.20:p.id==='chair'?.22:p.id==='carpet'?.09:p.id==='oak'?.025:.08);m.sheenRoughness=p.id==='chair'?.77:.83}
 // Apply original Stage28 accessory finishes without overriding later authored 32/33/34 replacement textures.
 if(/^D27_/.test(m.name)){const f={D27_Cobalt_Powder_Coat:[.405,0],D27_Cobalt_Front:[.425,0],D27_Polished_Nickel:[.16,.974],D27_Brushed_Steel:[.295,.96],D27_Black_Enamel:[.30,0],D27_Cable_TPE:[.70,0],D27_Injection_molded_connector:[.405,0],D27_Connector_metal:[.285,.94]}[m.name];if(f){[m.roughness,m.metalness]=f}}
}
function cabinVisibility(field,texture0){
 const p=field.local,cp=vec3(p.x,p.z.negate(),p.y),nw=normalWorld,cn=vec3(nw.x,nw.z.negate(),nw.y),sy=cp.y.sub(.5645).div(1.571),sx=cp.x.sub(.0285).div(.422);
 const occ=texture(texture0,vec2(sx,sy)).rgb;
 const inC=cp.z.greaterThan(.709).and(cp.z.lessThan(.8525)).and(cp.x.greaterThan(.022)).and(cp.x.lessThan(.453));
 const up=cn.z.greaterThan(.65).and(cp.z.lessThan(.720)),dn=cn.z.lessThan(-.65).and(cp.z.greaterThan(.839)),side=cn.x.greaterThan(.65).and(cp.x.lessThan(.038));
 return select(inC,select(up,occ.r,select(dn,occ.g,select(side,texture(texture0,vec2(cp.z.sub(.710).div(.143),sy)).b,float(1)))),float(1));
}
export function makeMaterialPort({renderer,field,scans,lightList,environment=null}){
 const cache=new Map(),records=[],reflection=new Set(),glassSet=new Set();
 function convert(mesh,original=mesh.material){
  const recipe=materialRecipe(mesh,original),{special,p,kind}=recipe,key=[original.uuid,special||'',p?.id||'',kind].join('|');if(cache.has(key))return cache.get(key);
  let a=original.clone();
  if(a.isMeshStandardMaterial&&((p&&p.id!=='paint')||special?.includes('Glass')||special==='dustCover'||special==='sofa33'||special==='leather'))a=physical(a);
  if(a.isMeshStandardMaterial)applyFinish(a,mesh,recipe);
  const m=toRoomNodeMaterial(a,{renderer,lightList,opaque:!a.transparent});
  if(m.isMeshStandardMaterial||m.isMeshPhysicalMaterial||m.isMeshStandardNodeMaterial||m.isMeshPhysicalNodeMaterial){
   if(!m.transparent){let ao=mesh.userData.sofa33?attribute('sc33VisibilityUV','vec2').x:null;if(m.name==='CB32_Enamel')ao=cabinVisibility(field,scans.cavity);
    // Same raw GI basis and measured static chart; never both counted at the same receiver.
    m.lightMap=null;m.lightMapNode=field.irradiance(kind,ao);
   }
   boolNode(mesh,special,m,scans);
   if(p&&!m.transparent&&mesh.geometry.attributes.uv)scanNode(m,p,scans.manifest.assets[p.asset],scans.tx.get(p.asset));
   for(const k of ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap'])if(m[k]){m[k].anisotropy=8;m[k].needsUpdate=true}
   if(m.metalness>.5||/Black_Enamel|Camera optical lens/.test(m.name)||m.transparent&&(special?.includes('Glass')||special==='dustCover')){reflection.add(m);if(environment){m.envMap=environment;m.envMapIntensity=m.transparent?.48:.78}}
   if(m.transparent)glassSet.add(m);
  }
  cache.set(key,m);records.push({source:original.name,mesh:mesh.name,material:m.name,kind,profile:p?.id||null,roughness:m.roughness,metalness:m.metalness,normalMap:!!m.normalMap,baseMap:!!m.map,emissiveMap:!!m.emissiveMap,srgb:m.map?.colorSpace??null,transparent:m.transparent,physical:!!m.isMeshPhysicalNodeMaterial,gi:!!m.lightMapNode});return m
 }
 function setReflection(map,intensity=.8){for(const m of reflection){m.envMap=map;m.envMapIntensity=m.transparent?.48:intensity*(m.name==='CB32_Chrome'?.98:m.name==='CB32_Runner'?.99:m.name==='PC34_BrightChrome'?.93:m.name.includes('30 Fine-bead')?1.18:m.name.includes('Black_Enamel')?.62:m.name.includes('Camera optical lens')?.68:m.userData.r188FinishEnvScale??1);m.needsUpdate=true}}
 return {convert,setReflection,records,reflection,glassSet,dispose(){[...cache.values()].forEach(m=>m.dispose())}}
}
function boolNode(mesh,special,m,scans){
 if(special==='desk'){
  const p=positionLocal,n=normalLocal.abs(),edge=smoothstep(.22,.82,n.y).oneMinus().mul(smoothstep(.0147,.0161,p.y).oneMinus()),along=select(n.x.greaterThan(.5),p.z,p.x);
  const tex=texture(scans.deskEdge,vec2(along.div(.54),p.y.add(.0175).div(.035))).rgb;
  m.colorNode=mix(materialColor,tex,edge);m.roughnessNode=mix(materialRoughness,.455,edge)
 }
 if(special==='screenGlass'||special==='galleryGlass'||special==='dustCover'||special==='windowGlass'){
  const cos=normalView.dot(positionView.negate().normalize()).abs().clamp(0,1),f=cos.oneMinus().pow(5).mul(.9615).add(.0385);
  m.opacityNode=special==='screenGlass'?f.mul(.74).clamp(.023,.70):special==='galleryGlass'?f.mul(float(1).add(f.oneMinus().pow(2))).clamp(.027,.9):special==='windowGlass'?f.mul(.3).clamp(.012,.23):f.mul(.48).add(m.opacity*.5).clamp(.04,.68);
  m.depthWrite=false;m.transparent=true;
  if(special==='dustCover'){
   // Stage26 original acrylic shader composed reflection-only radiance, not a pale diffuse sheet.
   // Keep physical dielectric specular via the PBR model; remove diffuse base in this transparent layer,
   // then divide the straight-alpha output by the Fresnel coverage as its original WebGL counterpart.
   const back=f.oneMinus().pow(2),p=positionLocal;
   const isFace=norm(mesh.name).endsWith('防尘盖'),distance=float(.175).sub(p.y.abs()).abs().min(float(.2375).sub(p.z.abs()).abs());
   const edge=isFace?smoothstep(.0005,.00165,distance).oneMinus():float(0);
   const coverage=f.mul(back.add(1)).add(.006).add(edge.mul(.24)).clamp(.027,.94);
   m.opacityNode=coverage;m.colorNode=vec3(0);
   const coat=output.rgb.mul(back.add(1)).add(vec3(.065,.08,.074).mul(edge).mul(.18));
   m.outputNode=vec4(coat.div(coverage.max(.018)),coverage);
   m.userData.r188Optical26='spec-only Fresnel, original acrylic FrontSide';
  }
  // Screen's authored normals face opposite room, keep r31 BackSide; transparent layers don't write motion.
 }
}
