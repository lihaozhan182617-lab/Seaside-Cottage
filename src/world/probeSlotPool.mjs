/** Fixed-size loans, not a stale water cache. Every request still writes its real coordinates,
 * dispatches the original authority kernel, waits for its own new GPU map and gets the actual sim tick.
 * Distinct simultaneous callers never rebind or remap an already loaned buffer; no query can be dropped.
 * At most 6 idle+busy reusable slots per device, overflow is temporary, max 8 bind groups per slot. */
export class ProbeSlotPool{
 constructor(device,cap=6){this.device=device;this.cap=cap;this.slots=[];this.tick=0;this.metrics={requests:0,hits:0,created:0,disposed:0,groups:0,groupHits:0,peakLoans:0,loans:0};}
 take(n){if(!Number.isInteger(n)||n<1||n>256)throw Error('invalid water query shape');const m=this.metrics;m.requests++;
  let s=this.slots.find(x=>!x.busy&&x.n===n);if(s){m.hits++}else{
   if(this.slots.length>=this.cap){const idle=this.slots.filter(x=>!x.busy).sort((a,b)=>a.last-b.last)[0];if(idle){this.drop(idle);this.slots.splice(this.slots.indexOf(idle),1)}}
   const d=this.device,u=GPUBufferUsage;const keep=this.slots.length<this.cap;
   s={n,keep,busy:false,last:0,cached:[],Q:d.createBuffer({label:'probe16.points',size:n*8,usage:u.COPY_DST|u.STORAGE}),A:d.createBuffer({label:'probe16.answers',size:n*80,usage:u.STORAGE|u.COPY_SRC}),target:d.createBuffer({label:'probe16.read',size:n*80,usage:u.COPY_DST|u.MAP_READ})};m.created++;if(keep)this.slots.push(s);
  }s.busy=true;s.last=++this.tick;m.peakLoans=Math.max(m.peakLoans,++m.loans);return s;
 }
 group(s,refs,create){let x=s.cached.find(k=>k.refs.length===refs.length&&k.refs.every((r,i)=>r===refs[i]));if(x){this.metrics.groupHits++;return x.v}
  const v=create();if(s.cached.length===8)s.cached.shift();s.cached.push({refs:refs.slice(),v});this.metrics.groups++;return v;}
 release(s){if(!s.busy)throw Error('double release');if(s.target.mapState==='mapped')s.target.unmap();s.busy=false;this.metrics.loans--;s.last=++this.tick;if(!s.keep)this.drop(s);}
 drop(s){s.cached.length=0;s.Q.destroy();s.A.destroy();s.target.destroy();this.metrics.disposed++;}
}