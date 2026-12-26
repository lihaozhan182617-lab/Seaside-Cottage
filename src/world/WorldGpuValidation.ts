/** Device-independent validation for Electron files, browser IndexedDB and offline transfers.
 * No texture is trusted from a matching hash alone. Full float payloads, ledger baselines and live page links are checked. */
import type { GpuSnapshotMeta } from './WorldGpuTypes.ts';
type ObjectValue=Record<string,unknown>;
const dict=(x:unknown):x is ObjectValue=>!!x&&typeof x==='object'&&!Array.isArray(x);
const u32=(x:unknown):x is number=>Number.isSafeInteger(x)&&(x as number)>=0&&(x as number)<=0xffffffff;
function fail(label:string):never{throw new Error('Invalid GPU snapshot: '+label);}
function fields(value:unknown, names:string):ObjectValue {
  const required=names.split(' ');if(!dict(value)||Object.keys(value).length!==required.length||required.some(k=>!Object.hasOwn(value,k)))fail('metadata fields ('+names+')');
  return value;
}
function range(v:unknown,lo:number,hi:number,field:string):number{
  if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)fail(field);return v;
}
function integers(v:unknown,field:string):number {if(!u32(v))fail(field);return v;}
function boolean(v:unknown,field:string):void {if(typeof v!=='boolean')fail(field);}
function numbers(v:unknown,n:number,lo:number,hi:number,field:string,integer=false):number[]{
  if(!Array.isArray(v)||v.length!==n)fail(field);
  for(let i=0;i<n;i++){range(v[i],lo,hi,field);if(integer&&!Number.isSafeInteger(v[i]))fail(field);}
  return v;
}
export function validateGpuMeta(value:unknown):GpuSnapshotMeta{
  const m=fields(value,'schema ramp sand detail water');if(m.schema!=='r188-gpu-v1')fail('schema');range(m.ramp,.0001,1e6,'wave ramp');
  const d=fields(m.detail,'origin target frame fresher');numbers(d.origin,2,-4096,4096,'detail origin',true);
  numbers(d.target,2,-500,500,'detail target');integers(d.frame,'detail frame');boolean(d.fresher,'detail fresher');
  const s=fields(m.sand,'frame heightFlip stateFlip groundFlip wake settling seaLevel filmTime transport scour levelling recovery tools');
  integers(s.frame,'sand frame');
  for(const k of ['heightFlip','stateFlip','groundFlip','wake','settling'])boolean(s[k],k);
  range(s.seaLevel,-50,50,'sand sea level');range(s.filmTime,.00001,1e6,'film time');range(s.recovery,.00001,1e9,'sand recovery');
  for(const k of ['transport','scour','levelling'])range(s[k],0,1e4,k);
  const tools=fields(s.tools,'frame strokes');const toolFrame=integers(tools.frame,'tool frame');
  if(toolFrame!==s.frame||d.frame!==s.frame)fail('sand/detail/tool tick disagreement');
  const modes=['dig','pour','smooth','press','groove','rill'];const used=new Set();
  if(!Array.isArray(tools.strokes)||tools.strokes.length>modes.length)fail('tool strokes');
  for(const v of tools.strokes){
    const q=fields(v,'mode x z seed frame');if(typeof q.mode!=='string'||!modes.includes(q.mode)||used.has(q.mode))fail('stroke mode');
    used.add(q.mode);const f=integers(q.frame,'stroke frame');if(f>toolFrame||toolFrame-f>1)fail('stroke age');
    range(q.x,-500,500,'stroke x');range(q.z,-500,500,'stroke z');range(q.seed,-10,10,'stroke seed');
  }
  const w=fields(m.water,'frame time seaLevel swellGain foamGain foamLife manning calm rim seepGain steps deepest fastest driftMix driftClock taken added poured drawn flooded measured measuredFrame ledgerLast pourRise');
  const f=integers(w.frame,'water frame');
  if(f===0||w.measuredFrame!==f-1)fail('ledger not sealed at last submitted step');
  range(w.time,0,1e9,'water time');range(w.driftClock,0,1e9,'water drift clock');range(w.driftMix,0,1,'water phase');range(w.swellGain,0,1,'swell gain');
  range(w.seaLevel,-50,50,'sea level');range(w.foamLife,.00001,1e6,'foam life');range(w.rim,.00001,72,'water rim');
  for(const k of ['foamGain','manning','calm','seepGain','deepest','fastest','measured'])range(w[k],0,1e6,k);
  for(const k of ['taken','added','poured','drawn','flooded'])range(w[k],0,1e12,k);
  range(w.steps,1,20,'substeps');if(!u32(w.steps))fail('fractional substeps');
  numbers(w.ledgerLast,4,0,0xffffffff,'ledger counters',true);numbers(w.pourRise,16,0,1e8,'pour history');
  return value as GpuSnapshotMeta;
}

export interface GpuPart{id:string;format:string;bytes:number;offset:number;width?:number;height?:number;mip?:number}
const PAGES=384*384,BANK=8192;
/** If maps/owners are unreferenced their former slot-to-page link may legally be stale. Every *live* page must refer
 * to one owner of precisely that page. Owner fractions of .5 mean NEW (see actual detail.wgsl), not half a page. */
export class GpuPayloadValidator{
  private pages:Uint32Array|null=null;private owners:Float32Array|null=null;private ledger=false;
  constructor(private readonly meta:GpuSnapshotMeta){}
  feed(p:GpuPart,offset:number,bytes:Uint8Array<ArrayBuffer>):void{
    if((bytes.byteOffset|bytes.byteLength|offset)&3)fail('component alignment '+p.id);
    const b=bytes.buffer,at=bytes.byteOffset,n=bytes.byteLength;
    if(p.id==='detail.bankPages'){
      this.pages??=new Uint32Array(PAGES);const u=new Uint32Array(b,at,n/4);
      for(let i=0;i<u.length;i++)if(u[i]>BANK)fail('out-of-range bank slot at page '+(offset/4+i));
      this.pages.set(u,offset/4);return;
    }
    if(p.id==='detail.bankOwner'){
      this.owners??=new Float32Array(BANK*2);this.owners.set(new Float32Array(b,at,n/4),offset/4);return;
    }
    if(p.id==='water.ledger'){
      if(offset!==0||n!==32)fail('incomplete ledger');
      const raw=new Uint32Array(b,at,8),num=new Float32Array(b,at,8),w=this.meta.water;
      if(w.ledgerLast.some((v,i)=>v!==raw[i])||num[4]!==w.measured||num[5]!==w.fastest||raw[6]!==0||raw[7]!==0)fail('GPU/CPU water ledger disagreement');
      this.ledger=true;return;
    }
    if(p.id==='detail.bank'){
      // detail.wgsl save()/restore(): two signed two's-complement integers per u32, 2e-5 m per step.
      // All i16 patterns except -32768 are representable by round(clamp(h/quantum,-32767,+32767)).
      const q=new Int16Array(b,at,n/2);for(let i=0;i<q.length;i++)if(q[i]===-32768)fail(p.id+' reserved signed quantum at byte '+(offset+i*2));
      return;
    }
    if(p.format==='rgba16float'){
      const u=new Uint16Array(b,at,n/2);for(let i=0;i<u.length;i++)if((u[i]&0x7c00)===0x7c00)fail(p.id+' nonfinite f16 at byte '+(offset+i*2));
      return;
    }
    if(p.format!=='buffer'){
      if(!['r32float','rg32float','rgba32float'].includes(p.format))fail('unknown texture '+p.id);
      const u=new Uint32Array(b,at,n/4);
      // Reject NaN, infinity, and extreme finite magnitudes that would immediately overflow the solver.
      for(let i=0;i<u.length;i++)if((u[i]&0x7fffffff)>0x4e6e6b28)fail(p.id+' invalid f32 at byte '+(offset+i*4));
      return;
    }
    const mask=p.id==='sand.tileFlags'?1:p.id==='sand.tileHidden'?32:p.id==='detail.tileState'?15:p.id==='detail.tileMarks'?1:null;
    if(mask!==null){
      const u=new Uint32Array(b,at,n/4);for(let i=0;i<u.length;i++)if((u[i]&~mask)!==0)fail('unknown flags '+p.id);
    }
    // bankHead is a wrapping u32 allocation counter (not a bounded page index); both excess maps are signed atomic volumes.
  }
  finish():{residentPages:number;occupiedBankSlots:number}{
    if(!this.pages||!this.owners||!this.ledger)fail('missing page table, owners, or sealed ledger');
    const p=this.pages,o=this.owners;let residentPages=0,occupiedBankSlots=0;
    for(let i=0;i<BANK;i++){
      const owner=o[i*2],wipe=o[i*2+1],page=Math.floor(owner);
      if(!Number.isFinite(owner)||!Number.isFinite(wipe)||wipe<0||wipe>1e9||owner<0||page>PAGES||
        (owner!==page&&(page===0||owner!==page+.5)))fail('invalid bank owner record '+i);
      if(owner!==0)occupiedBankSlots++;
    }
    for(let i=0;i<PAGES;i++)if(p[i]){
      if(Math.floor(o[(p[i]-1)*2])!==i+1)fail('bank ownership mismatch at page '+i);
      residentPages++;
    }
    return {residentPages,occupiedBankSlots};
  }
}
