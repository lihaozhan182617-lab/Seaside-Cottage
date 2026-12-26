/**
 * Retry the existing locally bundled sound effects once after 0.5s and once after 2s.
 * One generation per AudioContext; pending work from a detached owner is never decoded
 * by its successor. No music, timers, background playback, or dynamic URLs.
 *
 * Deliberately small: callers provide their existing closed list of recording ids and
 * a fixed local prefix. Only an already running AudioEngine can initiate work.
 */
type State<K extends string> = {
 context:AudioContext;
 buffers:Partial<Record<K,AudioBuffer>>;
 jobs:Map<K,Promise<void>>;
 failures:Map<K,{count:number;due:number}>;
 abort:AbortController;
};
const delays=[500,2000] as const;
export class FixedSampleBank<K extends string>{
 private state?:State<K>;
 private nextPoll=0;
 constructor(private readonly names:readonly K[],private readonly prefix:string,
   private readonly error:(id:K,status:'retry'|'exhausted')=>void,private readonly now=()=>performance.now()){}
 bind(context:AudioContext):Partial<Record<K,AudioBuffer>>{
  if(this.state?.context===context)return this.state.buffers;
  this.release();
  this.state={context,buffers:{},jobs:new Map(),failures:new Map(),abort:new AbortController()};
  return this.state.buffers;
 }
 /** Stowing the rod retains decoded successes. Outstanding work and retry budgets
  * are canceled; an explicit equipment action can make a new bounded attempt. */
 cancelMissing(){
  const old=this.state;if(!old)return;
  old.abort.abort();
  this.state={context:old.context,buffers:old.buffers,jobs:new Map(),failures:new Map(),abort:new AbortController()};
  this.nextPoll=0;
 }
 release(){this.state?.abort.abort();this.state=undefined;this.nextPoll=0;}
 get loading(){return !!this.state?.jobs.size;}
 private alive(g:State<K>){return this.state===g&&!g.abort.signal.aborted&&g.context.state!=='closed';}
 private ensure(g:State<K>,id:K,now:number){
  const failure=g.failures.get(id);
  if(!this.alive(g)||g.context.state!=='running'||g.buffers[id]||g.jobs.has(id)||
     (failure&&(failure.count>=3||now<failure.due||(typeof document!=='undefined'&&document.hidden))))return;
  // Promise.resolve defers starting fetch until the exact job has been installed in the generation map.
  let job:Promise<void>;
  job=Promise.resolve().then(async()=>{
   if(!this.alive(g))return;
   try{
    const r=await fetch(this.prefix+id+'.ogg',{signal:g.abort.signal});
    if(!this.alive(g))return;
    if(!r.ok)throw new Error('sample response '+r.status);
    const bytes=await r.arrayBuffer();
    if(!this.alive(g))return;
    // Capture g.context; do not read a mutable owner context from an awaited callback.
    const decoded=await g.context.decodeAudioData(bytes);
    if(!this.alive(g))return;
    g.buffers[id]=decoded;g.failures.delete(id);
   }catch{
    if(!this.alive(g))return;
    const count=(g.failures.get(id)?.count??0)+1;
    g.failures.set(id,{count,due:this.now()+(delays[count-1]??Infinity)});
    // Fixed anonymous effect id and bounded status; no external request/path or private media.
    this.error(id,count>=3?'exhausted':'retry');
   }
  }).finally(()=>{if(this.state===g&&g.jobs.get(id)===job)g.jobs.delete(id);});
  g.jobs.set(id,job);
 }
 /** One initial prewarm, then cold missing-only retries while a caller is actually active.
  * Ordinary updates cost only one monotonic clock read/comparison each 200ms. */
 poll(active:boolean,force=false){
  const g=this.state;if(!g||!active||g.context.state!=='running')return;
  const now=this.now();if(!force&&now<this.nextPoll)return;
  this.nextPoll=now+200;
  for(const id of this.names)this.ensure(g,id,now);
 }
 async warm(){
  const g=this.state;if(!g)return;
  this.poll(true,true);await Promise.all([...g.jobs.values()]);
 }
}
