'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const COMMIT='43de6b6ff9ce85756360b4a750c2d28e41ec39f0',N=512;
const pins=Object.freeze({'tools.wgsl':'6f088818c41632ddc57c854205c258cfc30367838b9ca706875eac6868309f6f','solid.wgsl':'990d5ab114f9ebcede86c1b56dfb8e404e33fe2ae12176dfaf4afd29f6de300a','earth.wgsl':'d3d708ec318c93ed886460525269d5738ce71e0bb6492968b671fd3f95945966','LICENSE':'66a3107d5ad6a058aab753eaac2047ccb2ed0e39465dd0fe5844da3e300d5172'});
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function sources(){
 const value={};
 for(const [name,hash] of Object.entries(pins)){
  const f=path.join(__dirname,name),st=fs.lstatSync(f);if(st.isSymbolicLink()||!st.isFile()||fs.realpathSync(f).toLowerCase()!==f.toLowerCase())throw Error('Unexpected linked input '+name);
  const bytes=fs.readFileSync(f);if(sha(bytes)!==hash)throw Error('Pinned source SHA mismatch '+name);value[name]=bytes;
 }
 return value;
}
// Parameters are a dry static swatch, not reconstructed live Island state. Meter coordinates.
const CASES=Object.freeze([
 {name:'sandy-dry',kind:'official EARTH_SANDY WGSL (not Rust sand_01)',material:4,spanM:.4,origin:[0,0,0],normal:[0,1,0],deepM:0,looseKgM2:0,sat:0.08,filmM:0,wear:0,cover:0},
 {name:'solid-stone-dry',kind:'official SOLID_STONE WGSL (not Rust Rock Face preset)',material:25,spanM:.25,origin:[0,0,0],normal:[0,0,1],half:[.125,.125,.08],tint:[.30,.255,.20],seed:7,face:0,burn:0,wet:0,wear:0}
]);
function computeSource(c,src){
 const n=N,px=c.spanM/n,xyz=c.origin.map(Number);
 const wrapper=c.material===4?
  'let a=EarthAt(vec3f(x+'+xyz[0]+'.0,0.0,z+'+xyz[2]+'.0),0.0,vec3f(0.0,1.0,0.0),'+px+',EARTH_SANDY,0.0,0.08,0.0,0.0,0.0); let q=earth_look(a); let tn=vec3f(q.normal.x,-q.normal.z,q.normal.y); result[k]=Out(vec4f(q.albedo,q.rough),vec4f(tn,q.height));':
  'let a=SolidAt(vec3f(x-0.125,0.125-z,0.08),vec3f(0.0,0.0,1.0),vec3f(0.125,0.125,0.08),vec3f(0.30,0.255,0.20),SOLID_STONE,7u,SOLID_FINISHED,'+px+',0.0,0.0,0.0); let q=solid_look(a); result[k]=Out(vec4f(q.albedo,q.rough),vec4f(q.normal,q.height));';
 const kernel='\n// Adapter only: preserve above official files byte-for-byte; all numbers in metres.\nstruct Out { ar:vec4f, nh:vec4f };\n@group(0) @binding(0) var<storage,read_write> result:array<Out>;\n@compute @workgroup_size(8,8) fn bake(@builtin(global_invocation_id) id:vec3u){if(id.x>='+n+'u||id.y>='+n+'u){return;}let k=id.y*'+n+'u+id.x;let x=(f32(id.x)+0.5)*'+px+';let z=(f32(id.y)+0.5)*'+px+';'+wrapper+'}\n';
 // Concatenate original source byte buffers with newline separator; no editing, minifying or replacing.
 const body=Buffer.concat([src['tools.wgsl'],Buffer.from('\n'),src[c.material===4?'earth.wgsl':'solid.wgsl'],Buffer.from(kernel)]);
 return {code:body.toString('utf8'),sha256:sha(body),adapterSHA256:sha(Buffer.from(kernel)),pixelWidthM:px};
}
function srgb(v){v=Math.max(0,Math.min(1,v));return v<=0.0031308?12.92*v:1.055*v**(1/2.4)-.055}
const to8=v=>Math.round(Math.min(1,Math.max(0,v))*255);
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc32(b){let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function chunk(tag,b){const t=Buffer.from(tag),n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(b.length);crc.writeUInt32BE(crc32(Buffer.concat([t,b])));return Buffer.concat([n,t,b,crc])}
function png(n,raw,kind){const bytes=kind==='gray16'?2:4,bit=kind==='gray16'?16:8;if(raw.length!==n*n*bytes)throw Error('PNG input size mismatch');const ih=Buffer.alloc(13);ih.writeUInt32BE(n,0);ih.writeUInt32BE(n,4);ih[8]=bit;ih[9]=kind==='gray16'?0:6;const stride=n*bytes,filtered=Buffer.alloc((stride+1)*n);for(let y=0;y<n;y++)raw.copy(filtered,y*(stride+1)+1,y*stride,(y+1)*stride);return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(filtered,{level:6})),chunk('IEND',Buffer.alloc(0))])}
function analyze(raw,n=N){
 if(raw.length!==n*n*32)throw Error('Actual raw readback size mismatch');const count=n*n,a=Buffer.alloc(count*4),b=Buffer.alloc(count*4),height=Buffer.alloc(count*2);
 const min=Array(8).fill(Infinity),max=Array(8).fill(-Infinity),sum=Array(8).fill(0);let normalLengthMin=Infinity,normalLengthMax=-Infinity;
 for(let i=0;i<count;i++){
  const v=Array.from({length:8},(_,k)=>raw.readFloatLE((i*8+k)*4));
  if(v.some(x=>!Number.isFinite(x)))throw Error('Nonfinite GPU texel '+i);
  if(v.slice(0,3).some(x=>x<.0029||x>.9201)||v[3]<.0399||v[3]>1.0001)throw Error('Albedo or rough out of official range '+i);
  const len=Math.hypot(...v.slice(4,7));if(len<.999||len>1.001||v[6]<0||v.slice(4,7).some(x=>Math.abs(x)>1.0001))throw Error('Nonunit/invalid tangent normal '+i);
  normalLengthMin=Math.min(normalLengthMin,len);normalLengthMax=Math.max(normalLengthMax,len);
  for(let k=0;k<8;k++){min[k]=Math.min(min[k],v[k]);max[k]=Math.max(max[k],v[k]);sum[k]+=v[k]}
  for(let k=0;k<3;k++){a[i*4+k]=to8(srgb(v[k]));b[i*4+k]=to8(v[4+k]*.5+.5)}
  a[i*4+3]=255;b[i*4+3]=to8(v[3]);
 }
 if(max[7]-min[7]<1e-8)throw Error('Constant microheight; reject suspicious output');
 for(let i=0;i<count;i++)height.writeUInt16BE(Math.round((raw.readFloatLE((i*8+7)*4)-min[7])/(max[7]-min[7])*65535),i*2);
 return {stats:{n,finitePixels:count,channels:['linearR','linearG','linearB','roughness','tangentX','tangentY','tangentZ','heightM'],min,max,mean:sum.map(x=>x/count),normalLengthMin,normalLengthMax,heightM:{min:min[7],max:max[7],scale:max[7]-min[7],bias:min[7],format:'gray16 normalized; physical metre evidence is original raw F32'}},files:{'albedo.rgba8.png':png(n,a,'rgba8'),'normal-rough.rgba8.png':png(n,b,'rgba8'),'height.gray16.png':png(n,height,'gray16')}};
}
function selftest(){
 const src=sources();if(!src['tools.wgsl'].toString().startsWith('// SPDX-License-Identifier: MPL-2.0'))throw Error('Missing upstream SPDX');
 const n=4,r=Buffer.alloc(n*n*32);for(let i=0;i<n*n;i++)[.2,.3,.4,.6,0,0,1,.0001*i].forEach((x,k)=>r.writeFloatLE(x,(i*8+k)*4));
 const {stats,files}=analyze(r,n);for(const [name,b] of Object.entries(files)){if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==n||b.readUInt32BE(20)!==n)throw Error('PNG header '+name);let offset=8,idat=[];while(offset<b.length){const len=b.readUInt32BE(offset),tag=b.toString('ascii',offset+4,offset+8),bytes=b.subarray(offset+4,offset+8+len);if(crc32(bytes)!==b.readUInt32BE(offset+8+len))throw Error('PNG CRC '+name);if(tag==='IDAT')idat.push(bytes.subarray(4));offset+=12+len}const data=zlib.inflateSync(Buffer.concat(idat));if(data.length!==(n*(name.startsWith('height')?2:4)+1)*n)throw Error('PNG payload');}
 const q=Buffer.from(r);q.writeFloatLE(NaN,0);let rejected=false;try{analyze(q,n)}catch{rejected=true}if(!rejected)throw Error('Nonfinite not rejected');
 return {passed:true,method:'CPU synthetic fixture only; no actual material or GPU generation.',nTest:n,height:stats.heightM,sourcePins:pins,adapter:CASES.map(c=>({case:c.name,...Object.fromEntries(Object.entries(computeSource(c,src)).filter(([k])=>k!=='code'))}))};
}
module.exports={COMMIT,N,pins,CASES,sha,sources,computeSource,analyze,selftest};
if(require.main===module)console.log(JSON.stringify(selftest(),null,2));
