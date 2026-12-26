// Shared disk, browser and GPU contract. Bump the explicit schema/identity for incompatible changes.
export const SCHEMA='r188-island-world-v1', CHUNK=4*1024*1024, MAX=1024*1024*1024;
export const GRID={low:[768,1024,2048],medium:[1024,2048,4096],high:[1536,2048,4096],ultra:[2048,2048,4096]};
export const BPP={r32float:4,rg32float:8,rgba16float:8,rgba32float:16};
export const SLOT_IDS=['1','2','3'];
export function makeLayout(quality){
 if(!Object.hasOwn(GRID,quality))throw Error('Unknown quality');
 const [w,s,d]=GRID[quality], out=[];
 const texture=(id,format,n,mips=1)=>{for(let mip=0;mip<mips;mip++){const side=n>>mip;out.push({id:mips>1?id+'.m'+mip:id,format,width:side,height:side,mip,bytes:side*side*BPP[format]})}};
 const pair=(id,format,n)=>{texture(id+'.a',format,n);texture(id+'.b',format,n)};
 const buffer=(id,bytes)=>out.push({id,format:'buffer',bytes});
 // BOTH sand ping-pong sides: tile skipping means inactive data may carry prior history.
 pair('sand.height','r32float',s);pair('sand.state','rgba16float',s);pair('sand.ground','rgba32float',512);
 texture('sand.seepage','r32float',1024);texture('sand.hidden','rg32float',s);
 buffer('sand.tileFlags',(s/16)**2*4);buffer('sand.tileHidden',(s/16)**2*4);
 buffer('sand.excess.0',(s/4)**2*4);buffer('sand.excess.1',(s/4)**2*4);
 texture('detail.texture','r32float',d,4);buffer('detail.tileState',(d/32)**2*4);buffer('detail.tileMarks',(d/32)**2*4);
 buffer('detail.bank',8192*32*32*2);buffer('detail.bankPages',384*384*4);buffer('detail.bankOwner',8192*8);buffer('detail.bankHead',4);
 // Water writes full grids from active side. Preserve both roles by writing loaded logical read into a AND b; restored flipped=false.
 for(const [id,fmt] of [['state','rgba32float'],['foam','rgba16float'],['drift','rgba32float'],['damp','r32float'],['load','r32float']])texture('water.'+id,fmt,w);
 for(const id of ['zones','rollers'])texture('water.'+id,'rgba16float',Math.ceil(w/(w>=1536?8:4)));
 // Previous surface and raft feed the next solver step. Keep visible surface/flow/slope to avoid reset and first-frame discontinuity.
 texture('water.surface','rg32float',w,6);texture('water.flow','rgba16float',w);texture('water.slope','rgba16float',w);
 texture('water.raft','rgba16float',Math.ceil(w/Math.max(2,Math.round(.375/(72/w)))));
 buffer('water.ledger',32);
 let bytes=0;for(const part of out){part.offset=bytes;bytes+=part.bytes}
 if(bytes>MAX)throw Error('Snapshot layout exceeds limit');
 return {parts:out,bytes};
}

export const WORLD_KEY='8ac5febed03424cee8b96d575fedd82a21e9023522177144065ed1786041f722';

export function validateSlot(slot) {
 if(!SLOT_IDS.includes(slot))throw Error('只能使用存档槽 1、2 或 3');return slot;
}
export function validateMeta(m,key=WORLD_KEY) {
 const error=what=>{throw Error('存档元数据无效: '+what)};
 const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
 const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
 if(!exact(m,['schema','worldKey','scene','quality','time','gpu','game'])||m.schema!==SCHEMA||m.worldKey!==key||m.scene!=='island'||!Object.hasOwn(GRID,m.quality)||!Number.isFinite(m.time)||m.time<0||m.time>1e10||!plain(m.gpu)||!plain(m.game))error('世界/场景/网格/时钟');
 let n=0;
 const forbidden=/^(?:__proto__|prototype|constructor|uri|url|path|file|filepath|filename|lyrics|playlist|track|song|src|history|cookie|playing|autoplay|want|credentials)$/i;
 function walk(v,d){
  if(++n>110000||d>16)error('结构超限');
  if(v===null||typeof v==='boolean')return;
  if(typeof v==='number'){if(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER)error('数值越界');return}
  if(typeof v==='string'){if(v.length>180||/[\x00-\x1f\\/]/.test(v)||/^(?:https?|roommusic|file|data|blob):/i.test(v))error('非游戏文本/路径');return}
  if(Array.isArray(v)){if(v.length>20000)error('数组过大');for(const c of v)walk(c,d+1);return}
  if(!plain(v)||Object.keys(v).length>512)error('对象无效');
  for(const [k,c] of Object.entries(v)){
   if(!/^[A-Za-z0-9_.:-]{1,100}$/.test(k)||forbidden.test(k))error('不支持的字段 '+k);
   if(k==='music'&&!(exact(c,['volume','muted'])&&typeof c.muted==='boolean'&&Number.isFinite(c.volume)&&c.volume>=0&&c.volume<=1))error('音乐仅可保存音量和静音');
   walk(c,d+1);
  }
 }
 walk(m,0);const json=JSON.stringify(m);
 if(new TextEncoder().encode(json).byteLength>2*1024*1024)error('元数据超过 2 MiB');
 return JSON.parse(json);
}
// Domain adapters additionally validate each game's finite physical state before changing the running world.
export const MAX_MANIFEST=4*1024*1024;
export const HEX=/^[a-f0-9]{64}$/;
export const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
export function range(part,off,requested){
 if(!part||!Number.isSafeInteger(off)||off<0||off>=part.bytes)throw Error('读取段或偏移无效');
 const n=requested===undefined?Math.min(CHUNK,part.bytes-off):requested;
 if(!Number.isSafeInteger(n)||n<1||n>CHUNK||n>part.bytes-off)throw Error('读取分块越界');
 return n;
}

