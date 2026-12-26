/** Draft to ship ONLY inside the later authorized self-contained editable
 * portable release. Never run in a historical R188_Island version directory.
 * Canonical public is raw edit-ready assets, Vite stages mirrors and fresh
 * output, and the original full runtime survives any build failure. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const normalize=x=>x.replaceAll('\\','/');
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function safe(root,rel){
 if(typeof rel!=='string'||!rel||rel.includes(':')||rel.includes('\\')||rel.startsWith('/')||rel.split('/').some(x=>!x||x==='.'||x==='..'||/[ .]$/.test(x)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(x)))throw Error('unsafe portable path '+rel);
 const f=path.resolve(root,rel),r=path.relative(root,f);if(!r||r.startsWith('..')||path.isAbsolute(r))throw Error('outside portable root');return f;
}
function regular(root,rel){
 const file=safe(root,rel),s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||!eq(fs.realpathSync.native(file),file))throw Error('nonlocal portable file '+rel);return file;
}
function walk(root,base=root){
 if(!eq(fs.realpathSync.native(root),root))throw Error('linked portable directory');
 const result=[];for(const d of fs.readdirSync(root,{withFileTypes:true})){
  const f=path.join(root,d.name);if(d.isSymbolicLink())throw Error('links not allowed: '+d.name);
  if(d.isDirectory())result.push(...walk(f,base));else if(d.isFile()){const rel=normalize(path.relative(base,f));regular(base,rel);result.push(rel);}else throw Error('unexpected file type');
 }
 return result.sort();
}
const MEDIA=/\.(?:mp3|m4a|aac|flac|wav|ogg|opus|mp4|webm|mkv|mov|avi|m4v|wma|alac|aiff|aif|mid|midi)$/i;
function mediaAllowed(rel,content,edition){
 if(/^pc\/(?:site-icons\/|game-covers-17u6\/|game-covers-17u6\.css$)/i.test(rel)||/^room\/audio\/bottle-sea\./i.test(rel)||/^assets\/gift17u7\//i.test(rel)&&edition.edition!=='friend')return false;
 if(/^assets\/gift17u7\//i.test(rel))return edition.edition==='friend'&&edition.approvedMedia?.[rel]===sha(content);
 if(!MEDIA.test(rel))return true;
 const pin=edition.approvedMedia?.[rel];return typeof pin==='string'&&pin===sha(content);
}
function staticCopy(source,dest,edition){
 const folds=new Set();for(const rel of walk(source)){
  const lc=rel.toLowerCase();if(folds.has(lc))throw Error('case-collision '+rel);folds.add(lc);
  if(rel.split('/').some(s=>s.startsWith('.'))||/(?:^|\/)(?:reports|screenshots|profiles|LocalMusic|work|versions|saves)(?:\/|$)/i.test(rel))throw Error('private or hidden data in static source '+rel);
  const b=fs.readFileSync(regular(source,rel));if(!mediaAllowed(rel,b,edition))throw Error('Unapproved static media '+rel+'; own music goes in LocalMusic, outside source.');
  const to=safe(dest,rel);fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,b,{flag:'wx'});
 }
}
/** Match the final verified static player dependency graph explicitly. Never
 * keep a stale copied music script when the editable source has changed. */
function projectStaticUi({from,to,transform},bytes){
 if(to==='music/turntable.js'){
  if(from!=='src/studio/music/turntable.js'||transform!=='standalone-turntable-v1')throw Error('Turntable standalone mirror must use audited source transform');
  let text=bytes.toString('utf8'),nl=text.includes('\r\n')?'\r\n':'\n';
  const replace=(a,b)=>{if(text.split(a).length!==2)throw Error('Standalone turntable anchor drift: '+a);text=text.replace(a,b)};
  replace("import {tr} from '../../ui/locale.ts';","import {currentLanguage} from './locale.js';"+nl+"const tr=(zh,en)=>currentLanguage()==='en'?en:zh;");
  replace("import * as T from 'three/webgpu'","import * as T from 'three'");
  if(/\.\.\/\.\.\/ui\/locale\.ts|three\/webgpu/.test(text))throw Error('Standalone mirror still has bundled-only import');
  return Buffer.from(text,'utf8');
 }
 if(transform)throw Error('Unknown or mismatched static projection transform');
 return bytes;
}
function mirrorStudio(source,staticDir,edition){
 const rows=edition.staticMirrors;
 if(!Array.isArray(rows)||!rows.length)throw Error('Missing final approved static UI mirror plan');
 const seen=new Set();
 for(const row of rows){const {from,to}=row;
  if(typeof from!=='string'||!from.startsWith('src/')||!/^[-\w./]+\.(?:js|mjs|css|html|svg|json|png|webp)$/i.test(from)||typeof to!=='string'||!/^[-\w./]+\.(?:js|mjs|css|html|svg|json|png|webp)$/i.test(to))throw Error('invalid static UI mirror');
  const lower=to.toLowerCase();if(seen.has(lower))throw Error('duplicate mirror destination');seen.add(lower);
  const b=projectStaticUi(row,fs.readFileSync(regular(source,from)));if(!mediaAllowed(to,b,edition))throw Error('disallowed mirror');
  const dest=safe(staticDir,to);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,b);
 }
 for(const rel of ['music/index.html','music/controller.js','music/ui.js','music/locale.js','music/turntable.js','pc/desktop.css','pc/wall.svg'])if(!seen.has(rel))throw Error('missing mandatory real player/desktop mirror '+rel);
 const music=path.join(staticDir,'music');
 if(fs.existsSync(music))for(const rel of walk(music))if(/\.(?:js|mjs|html|css)$/i.test(rel)&&!seen.has('music/'+rel.toLowerCase()))throw Error('stale music static script '+rel);
}
function ensureAppClosed(runtime){
 if(process.platform!=='win32')throw Error('This bundled Windows x64 runtime only supports Windows.');
 const env={...process.env,R188_PORTABLE_EXE:runtime,R188_BUILD_PID:String(process.pid)};
 const out=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';$p=@(Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | Where-Object {$_.ProcessId -ne [int]$env:R188_BUILD_PID -and $_.ExecutablePath -eq $env:R188_PORTABLE_EXE});if($p.Count){exit 2}"],{env,windowsHide:true,stdio:'ignore'});
 if(out.error||out.status!==0)throw Error('Close the running R188 game before building (or process check unavailable).');
}
function safeOutputSource(root,marker){
 const f=regular(root,marker),ed=JSON.parse(fs.readFileSync(f,'utf8'));
 if(ed.schema!=='r188-portable-editable-v1'||!['friend','public'].includes(ed.edition)||!ed.sourceAccepted||ed.planningOnly===true)throw Error('Not an approved portable editable release');
 return ed;
}
async function run(){
 const args=process.argv.slice(2);if(args.length)throw Error('build accepts no arguments');
 if(!eq(fs.realpathSync.native(root),root)||/^(?:17U\d|17U_|18_)/.test(path.basename(root)))throw Error('Do not build a historical or active project version with portable tooling');
 const edition=safeOutputSource(root,'PORTABLE-EDITION.json');
 const runtime=regular(root,'runtime/electron.exe');
 if(process.env.ELECTRON_RUN_AS_NODE!=='1'||!eq(process.execPath,runtime)||!process.versions.electron)throw Error('Run build.cmd using bundled Electron Node mode');
 const lock=path.join(root,'.portable-build-active'),token=crypto.randomUUID();
 if(fs.existsSync(lock))throw Error('A build or stale crash marker exists; use the documented safe recovery procedure.');
 ensureAppClosed(runtime);
 const free=fs.statfsSync(root,{bigint:true}),available=Number(free.bavail*free.bsize);
 if(available<2*1024**3)throw Error('Need at least 2 GiB free for safe staging and prior-runtime backup.');
 fs.writeFileSync(lock,token,{flag:'wx'});
 const stamp=new Date().toISOString().replace(/[:.]/g,'-'),work=path.join(root,'.portable-builds',stamp),stagePub=path.join(work,'public'),stageDist=path.join(work,'dist'),prior=path.join(work,'prior-dist');
 const active=path.join(root,'dist');let movedOld=false,movedNew=false;
 try{
  fs.mkdirSync(work,{recursive:true});fs.mkdirSync(stagePub);
  staticCopy(path.join(root,'public'),stagePub,edition);mirrorStudio(root,stagePub,edition);
  const env={...process.env,ELECTRON_RUN_AS_NODE:'1'};
  const tsc=cp.spawnSync(process.execPath,[regular(root,'node_modules/typescript/bin/tsc'),'--noEmit','--project',regular(root,'tsconfig.json')],{cwd:root,env,stdio:'inherit',windowsHide:true});
  if(tsc.error||tsc.status!==0)throw Error('TypeScript check failed; prior runtime untouched.');
  const {build}=await import(pathToFileURL(regular(root,'node_modules/vite/dist/node/index.js')).href);
  process.chdir(root);
  await build({root,configFile:regular(root,'vite.config.ts'),configLoader:'runner',cacheDir:path.join(work,'vite-cache'),publicDir:stagePub,build:{outDir:stageDist,emptyOutDir:false,copyPublicDir:true},logLevel:'warn'});
  const index=fs.readFileSync(regular(stageDist,'index.html'),'utf8');
  const main=index.match(/(?:\.\/)?assets\/main-[\w-]+\.js/)?.[0]?.replace(/^\.\//,'');
  if(!main)throw Error('No rebuilt entrypoint');regular(stageDist,main);
  // Confirm Vite copied every static resource byte exactly before compacting.
  const staticRows=walk(stagePub).map(rel=>{const b=fs.readFileSync(regular(stagePub,rel)),d=fs.readFileSync(regular(stageDist,rel));if(!b.equals(d))throw Error('Vite public copy mismatch '+rel);return{path:rel,bytes:b.length,sha256:sha(b)};});
  const {pack}=await import(pathToFileURL(regular(root,'tools/pack16.mjs')).href);
  // Stage root basename is dist with sibling complete public, so compact
  // code can only remove verified redundant generated staging identities.
  const packed=pack(stageDist,path.join(stageDist,'.perf16'),true);
  const map=JSON.parse(fs.readFileSync(regular(stageDist,'.perf16/index.json'),'utf8'));
  // For original static logical rows compacted away, verify index identity
  // and decoded bytes again via actual original pack contract.
  const zlib=require('node:zlib');
  for(const row of staticRows){const f=safe(stageDist,row.path);
   if(fs.existsSync(f)){const b=fs.readFileSync(regular(stageDist,row.path));if(sha(b)!==row.sha256)throw Error('static identity changed');}
   else{const e=map.resources[row.path];if(!e||e.sha256!==row.sha256||e.size!==row.bytes||e.encodedSHA256+'.br'!==e.file)throw Error('missing compact identity');
    const bytes=fs.readFileSync(regular(stageDist,'.perf16/'+e.file));if(sha(bytes)!==e.encodedSHA256)throw Error('packed corruption');const plain=zlib.brotliDecompressSync(bytes,{maxOutputLength:e.size});if(plain.length!==e.size||sha(plain)!==row.sha256)throw Error('Brotli roundtrip failure');}
  }
  ensureAppClosed(runtime);
  const receipt={schema:'r188-editable-build-v1',edition:edition.edition,utc:new Date().toISOString(),toolNode:process.versions.node,toolElectron:process.versions.electron,main,mainSHA256:sha(fs.readFileSync(regular(stageDist,main))),staticRows,packed};
  fs.writeFileSync(path.join(work,'build-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  if(fs.existsSync(active)){if(!eq(fs.realpathSync.native(active),active)||!fs.lstatSync(active).isDirectory())throw Error('Prior dist redirected');fs.renameSync(active,prior);movedOld=true}
  fs.renameSync(stageDist,active);movedNew=true;
  console.log('Build complete. Old working dist preserved in .portable-builds/'+stamp+'/prior-dist. Run start.cmd.');
 }catch(e){if(movedOld&&!movedNew&&!fs.existsSync(active))fs.renameSync(prior,active);throw e}
 finally{if(fs.existsSync(lock)&&fs.readFileSync(lock,'utf8')===token)fs.unlinkSync(lock)}
}
module.exports={safe,mediaAllowed,projectStaticUi};
if(require.main===module)run().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
