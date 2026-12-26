/** Approved stage04 bytes, one Swash scene. No second water plane or rigid terrain mesh. */
import type { Scene } from './types.ts';
import { farMapWgsl } from './farMap.ts';
import type { Placement } from '../layout.ts';
import {buildCoastField} from '../bottleSea/coast.ts';

const bathymetry = /* wgsl */ `
fn island_far04(p: vec2f) -> f32 {
 let r=max(abs(p.x),abs(p.y))-36.0;
 let shelf=-2.2-9.0*smoothstep(0.0,82.0,r);
 let e=p.x-36.0;
 let centre=12.386046548037456-0.10*e-0.00032*e*e;
 let q=(p.y-centre)/(16.0+0.08*max(e,0.0));
 return shelf-16.8*exp(-q*q)*smoothstep(0.0,112.0,r)*smoothstep(36.0,95.0,p.x);
}
`;
const map={centre:[0,0] as [number,number],size:320};
const terrain= /* wgsl */ `
${bathymetry}
fn scene_height(p: vec2f) -> f32 { return -2.2; }
fn scene_shore(p: vec2f) -> f32 { return -36.0; }
fn scene_far(p: vec2f) -> f32 { return island_far04(p); }
fn scene_farSplit(p: vec2f) -> vec2f { return vec2f(scene_far(p),0.0); }
const SCENE_COVER = false;
const SCENE_TOP = 6.0;
${farMapWgsl(map)}
fn scene_cover(p: vec2f) -> vec4f { return vec4f(0.0); }
fn scene_surf(p: vec2f) -> f32 { return 0.0; }
`;
const shelter= /* wgsl */ `
fn scene_shelter(xz: vec2f, heading: vec2f) -> f32 {
 let r=xz-vec2f(1.0,9.5);
 let along=dot(r,heading);let across=abs(dot(r,vec2f(-heading.y,heading.x)));
 let width=20.0+0.12*max(along,0.0);
 let shade=smoothstep(2.0,16.0,along)*(1.0-smoothstep(width*0.55,width*1.25,across))*exp(-max(along,0.0)/120.0);
 return 1.0-0.8*shade;
}
fn scene_phaseWeight(outward: f32)->f32 { return smoothstep(0.0,8.0,outward); }
fn scene_waveDepth(p: vec2f,r: f32) -> f32 {
 let e=max(abs(p.x),abs(p.y))-36.0;
 let shelf=2.2+9.0*smoothstep(0.0,82.0,e);
 let a=p.x-36.0;
 let centre=12.386046548037456-0.10*a-0.00032*a*a;
 let q=(p.y-centre)/(16.0+0.08*max(a,0.0));
 return shelf+16.8*exp(-q*q)*smoothstep(0.0,112.0,e)*smoothstep(36.0,95.0,p.x);
}
`;
const loose:Placement[] = [
 {kind:'stone',x:6,z:3.4,size:.22},{kind:'stone',x:8.5,z:4.1,size:.28},
 {kind:'stone',x:10.2,z:4.8,size:.17},{kind:'pebble',x:11.4,z:4.3,size:.09},
 {kind:'stone',x:12,z:3.6,size:.22},{kind:'stone',x:13.5,z:4.3,size:.32},
 {kind:'stone',x:19,z:13.7,size:.25},{kind:'stone',x:18.3,z:14.1,size:.18},
 {kind:'stone',x:-9,z:20,size:.28},{kind:'stone',x:-7,z:21,size:.17},
 {kind:'stone',x:-18,z:8,size:.24},{kind:'stone',x:-17,z:6,size:.17},
 {kind:'stone',x:0,z:-1.1,size:.26},{kind:'stone',x:2.7,z:-1.2,size:.18},
 {kind:'stone',x:5,z:1.15,size:.20}
];
export const ISLAND:Scene={
 id:'island',name:{de:'Seaside Cottage',en:'Seaside Cottage',zh:'海边小屋'},blurb:{de:'Insel mit Haus, Strand und Ozean',en:'An island cottage with a continuous beach and ocean',zh:'拥有小屋、连续沙滩与海洋的岛屿'},
 terrain,shelter,layout:(ground)=>loose.filter(p=>ground(p.x,p.z)>-.7),view:{eye:[-3.480313169806236,3.04,9.808160659982975],target:[-3.220313169806236,2.34,7.288160659982975]},
 // Synthetic south-latitude sky orientation: noon at 12.44 reproduces the original room reference direction.
 sky:{latitude:-21.7,noon:12,south:90},reach:230,top:6,farMap:map,distantSurf:1
};

export interface AuthoredData {
 origin:Float32Array;far:Float32Array;farRGBA:Float32Array;layout:any;collision:any;meta:any;
}
async function json(name:string):Promise<any>{const r=await fetch('./island04/'+name);if(!r.ok)throw Error('Island04 '+name+' HTTP '+r.status);return r.json()}
async function checkedF32(name:string,entry:any,n:number):Promise<Float32Array>{
 const r=await fetch('./island04/terrain/'+name);if(!r.ok)throw Error(name+' HTTP '+r.status);
 const b=await r.arrayBuffer();if(b.byteLength!==4*n*n||b.byteLength!==entry.bytes)throw Error(name+' bytes invalid');
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==entry.sha256)throw Error(name+' SHA mismatch');
 // Same SHA and finite checks. On a little-endian host, let the returned float view own the verified fetch buffer.
 const le=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
 const a=le?new Float32Array(b):new Float32Array(n*n),d=le?null:new DataView(b);
 for(let i=0;i<a.length;i++){if(d)a[i]=d.getFloat32(4*i,true);if(!Number.isFinite(a[i]))throw Error(name+' nonfinite');}
 return a;
}
export async function loadIslandData():Promise<AuthoredData>{
 const [meta,layout,collision]=await Promise.all([json('terrain/terrain.json'),json('terrain/layout.json'),json('collision.json')]);
 if(meta.coordinate.x!=='east'||meta.coordinate.z!=='south'||meta.coordinate.units!=='metres'||meta.coordinate.endianness!=='little'||meta.coordinate.gridOrder!=='row-major [z][x]'||meta.near.firstCenterXZ.some((x:number)=>x!==-35.96484375)||meta.far.firstCenterXZ.some((x:number)=>x!==-159.5)||meta.near.n!==1024||meta.near.domainM!==72||meta.near.cellM!==72/1024||meta.far.n!==320||meta.coordinate.heightAxis!=='Y'||meta.coordinate.seaLevelY!==0)throw Error('Wrong terrain contract');
 const [bed,sdf,far]=await Promise.all([checkedF32('near-bed.f32',meta.files.nearBed,1024),checkedF32('near-sdf.f32',meta.files.nearSdf,1024),checkedF32('far-bed.f32',meta.files.farBed,320)]);
 const origin=new Float32Array(bed.length*2),farRGBA=buildCoastField(far,sdf,layout);
 for(let i=0;i<bed.length;i++){origin[i*2]=bed[i];origin[i*2+1]=sdf[i]}
 // Bottle Sea read-only coast channels share the single authored FarMap; x remains exact.
 return{origin,far,farRGBA,meta,layout,collision};
}