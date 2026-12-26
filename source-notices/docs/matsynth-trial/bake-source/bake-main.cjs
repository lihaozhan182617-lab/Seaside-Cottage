'use strict';
// Existing Electron executable, completely separate app/userData. Never used by 17U3 launcher.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),{app,BrowserWindow,session}=require('electron'),lib=require('./bake-lib.cjs');
const allowedRoot=path.join(process.env.USERPROFILE,'Desktop','R188_Island','work','17U4_MatsynthTrial_Planning','official-wgsl');
if(path.resolve(__dirname).toLowerCase()!==allowedRoot.toLowerCase()||fs.realpathSync(__dirname).toLowerCase()!==allowedRoot.toLowerCase())throw Error('Wrong independent bake location');
const ids=process.argv.filter(x=>x.startsWith('--matsynth-bake-run='));
if(ids.length!==1||!process.argv.includes('--explicit-offline-bake'))throw Error('Explicit independent GPU run required');
const id=ids[0].slice('--matsynth-bake-run='.length);
if(!/^matsynth-bake-[a-z0-9-]{6,45}$/.test(id))throw Error('Unique explicit run ID required');
const dest=path.join(__dirname,'run-'+id);
if(fs.existsSync(dest))throw Error('Refuse overwrite existing output/profile');
const src=lib.sources();
fs.mkdirSync(dest,{recursive:false});const userData=path.join(dest,'electron-profile'),sessionData=path.join(dest,'electron-session');
fs.mkdirSync(userData);fs.mkdirSync(sessionData);
app.setPath('userData',userData);app.setPath('sessionData',sessionData);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-networking');
const report={schema:1,run:id,commit:lib.COMMIT,sourcePins:lib.pins,start:new Date().toISOString(),pid:process.pid,state:'starting',caseResults:[],errors:[],hardware:[],method:'Official pinned WGSL executed unchanged inside separate sandboxed hidden Chromium. Thin appended compute adapter writes float32 albedo+rough, tangent normal+metre height. Static dry material swatches only; not Rust presets, not actual Island scene.'};
const rep=path.join(dest,'bake-report.json'),save=()=>fs.writeFileSync(rep,JSON.stringify(report,null,2));
save();
let aborted=false,checker=null,checking=false,win=null,low=0,blocked=0;
function fail(e){if(aborted)return;aborted=true;clearInterval(checker);report.state='failed';report.errors.push(String(e?.stack||e));report.end=new Date().toISOString();report.blockedRequests=blocked;save();if(win&&!win.isDestroyed())win.destroy();app.exit(3)}
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
function safety(){
 const project=path.join(process.env.USERPROFILE,'Desktop','R188_Island','versions');
 const cmd='$ErrorActionPreference="Stop";Add-Type -AssemblyName System.Windows.Forms;$p=[Windows.Forms.SystemInformation]::PowerStatus;$m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory;$rows=@(Get-CimInstance Win32_Process -Filter "name=\x27electron.exe\x27");$own=[Collections.Generic.HashSet[uint32]]::new();[void]$own.Add('+process.pid+');do{$changed=$false;foreach($x in $rows){if($own.Contains([uint32]$x.ParentProcessId)-and $own.Add([uint32]$x.ProcessId)){$changed=$true}}}while($changed);$foreign=@($rows|where{$_.ExecutablePath -like ('+quote(project)+'+"\\*") -and !$own.Contains([uint32]$_.ProcessId)});@{available=[double]$m.AvailableBytes;ac=$p.PowerLineStatus.ToString();battery=[double]($p.BatteryLifePercent*100);remaining=$p.BatteryLifeRemaining;disk=[double](Get-PSDrive C).Free;foreign=$foreign.Count}|ConvertTo-Json -Compress';
 return new Promise((resolve,reject)=>cp.execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:15000,maxBuffer:32768},(err,out)=>{if(err)reject(err);else try{resolve(JSON.parse(out))}catch(e){reject(e)}}));
}
async function guard(first=false){const q=await safety();report.hardware.push({...q,utc:new Date().toISOString()});save();if(q.foreign)throw Error('Other Island process launched; stop only this bake');if(q.ac!=='Online'&&(q.battery<=25||(q.remaining>=0&&q.remaining<900)))throw Error('AC offline low or short battery');if(q.disk<2.5*1024**3)throw Error('Disk reserve below 2.5GiB');if(first&&(q.available<4*1024**3||q.ac!=='Online'))throw Error('Initial idle RAM/AC requirement not met');low=q.available<1024**3?low+1:0;if(low>=3)throw Error('RAM below 1GiB for three consecutive readings')}
async function gpuBake(code,n){
 if(!isSecureContext||!navigator.gpu)throw Error('WebGPU unavailable in secure isolated local page');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!adapter||adapter.info?.isFallbackAdapter!==false)throw Error('No real nonfallback GPU adapter');
 const device=await adapter.requestDevice();let validation=[],lost=null;
 device.addEventListener('uncapturederror',e=>validation.push(e.error.message));device.lost.then(x=>{if(x.reason!=='destroyed')lost={reason:x.reason,message:x.message}});
 let out,back;device.pushErrorScope('validation');
 try{
  const mod=device.createShaderModule({code});const info=await mod.getCompilationInfo();const compiler=info.messages.map(x=>({type:x.type,message:x.message,line:x.lineNum,column:x.linePos}));if(compiler.some(x=>x.type==='error'))throw Error(JSON.stringify(compiler));
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:mod,entryPoint:'bake'}});
  const bytes=n*n*32;
  out=device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});back=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:out}}]});
  const started=performance.now(),e=device.createCommandEncoder(),p=e.beginComputePass();p.setPipeline(pipeline);p.setBindGroup(0,bind);p.dispatchWorkgroups(Math.ceil(n/8),Math.ceil(n/8));p.end();e.copyBufferToBuffer(out,0,back,0,bytes);device.queue.submit([e.finish()]);await back.mapAsync(GPUMapMode.READ);
  const payload=new Uint8Array(back.getMappedRange()).slice();back.unmap();
  await device.queue.onSubmittedWorkDone();const scope=await device.popErrorScope();if(scope||validation.length||lost)throw Error('WebGPU validation/loss '+JSON.stringify({scope:scope?.message,validation,lost}));
  globalThis.__matsynthBakePayload=payload;return{bytes,compiler,wallMs:performance.now()-started,adapter:{vendor:adapter.info?.vendor,architecture:adapter.info?.architecture,device:adapter.info?.device,description:adapter.info?.description,isFallbackAdapter:adapter.info?.isFallbackAdapter},validation,lost};
 }finally{out?.destroy();back?.destroy();device.destroy()}
}
async function transfer(wc,bytes){
 const chunks=[];for(let i=0;i<bytes;i+=131072){const s=await wc.executeJavaScript('((offset,size)=>{const u=globalThis.__matsynthBakePayload;if(!u||offset+size>u.length)throw Error("Missing readback");let s="";for(let i=offset;i<offset+size;i+=8192)s+=String.fromCharCode(...u.subarray(i,Math.min(i+8192,offset+size)));return btoa(s)})('+i+','+Math.min(131072,bytes-i)+')');chunks.push(Buffer.from(s,'base64'))}
 await wc.executeJavaScript('delete globalThis.__matsynthBakePayload');const raw=Buffer.concat(chunks);if(raw.length!==bytes)throw Error('IPC transfer byte mismatch');return raw;
}
const put=(name,bytes)=>{const f=path.join(dest,name);if(path.dirname(f)!==dest)throw Error('Invalid output target');fs.writeFileSync(f,bytes,{flag:'wx'});const actual=fs.readFileSync(f);if(lib.sha(actual)!==lib.sha(bytes))throw Error('Written hash mismatch '+name);return{file:name,bytes:actual.length,sha256:lib.sha(actual)}};
(async()=>{
 await app.whenReady();await guard(true);checker=setInterval(()=>{if(aborted||checking)return;checking=true;guard().catch(fail).finally(()=>checking=false)},5000);
 const ses=session.fromPartition('matsynth-isolated-'+id),url=require('node:url').pathToFileURL(path.join(__dirname,'bake-shell.html')).href;
 ses.webRequest.onBeforeRequest((details,cb)=>{const allowed=details.url===url&&details.resourceType==='mainFrame';if(!allowed)blocked++;cb({cancel:!allowed})});
 ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 win=new BrowserWindow({show:false,width:16,height:16,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,target)=>{if(target!==url)event.preventDefault()});win.webContents.on('render-process-gone',(_e,d)=>fail(Error(JSON.stringify(d))));
 app.on('child-process-gone',(_e,d)=>{if(d.type==='GPU'&&!['clean-exit','normal-exit'].includes(d.reason))fail(Error(JSON.stringify(d)))});
 await win.loadURL(url);report.state='running';save();
 for(const c of lib.CASES){
  await guard();if(aborted)throw Error('guard aborted');
  const plan=lib.computeSource(c,src),item={case:c,sourceSHA256:plan.sha256,adapterSHA256:plan.adapterSHA256,pixelWidthM:plan.pixelWidthM,state:'running'};
  report.caseResults.push(item);save();
  const rawResult=await Promise.race([win.webContents.executeJavaScript('('+gpuBake.toString()+')('+JSON.stringify(plan.code)+','+lib.N+')'),new Promise((_,rej)=>setTimeout(()=>rej(Error('GPU bake timeout')),90000))]);
  if(!rawResult||rawResult.bytes!==lib.N*lib.N*32||rawResult.validation?.length||rawResult.lost)throw Error('Invalid actual GPU result');
  const raw=await transfer(win.webContents,rawResult.bytes);const result=lib.analyze(raw);item.gpu=rawResult;item.stats=result.stats;item.files=[put(c.name+'.ar-nh.f32le',raw),...Object.entries(result.files).map(([name,bytes])=>put(c.name+'.'+name,bytes))];item.state='passed';save();
 }
 if(blocked)report.note='Blocked incidental nonlocal requests: '+blocked+'; no forwarded network requests.';
 clearInterval(checker);report.state='passed';report.end=new Date().toISOString();report.blockedRequests=blocked;save();win.destroy();app.exit(0);
})().catch(fail);
