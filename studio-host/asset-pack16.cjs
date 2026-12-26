'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {checkedFile}=require('./static-path.cjs');
const roots=new Map();const metrics={compressedGets:0,rangeReads:0,identityGets:0,cacheHits:0,wireBytes:0};const decoding=new Map(),ready=new Map();let memory=0;
const cap=32*1024*1024,limit=24*1024*1024;
function manifest(root){if(!roots.has(root)){try{const verified=checkedFile(root,path.join(root,'.perf16','index.json'));if(verified.status!=='inside')throw Error('asset manifest outside root');const r=JSON.parse(fs.readFileSync(verified.file,'utf8'));roots.set(root,r.schema===1&&r.codec==='br'?r.resources:null)}catch{roots.set(root,null)}}return roots.get(root)}
function range(s,size){if(!s)return null;const m=/^bytes=(\d*)-(\d*)$/.exec(s);if(!m||(!m[1]&&!m[2]))return false;const a=m[1]?Number(m[1]):Math.max(0,size-Number(m[2])),b=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;return Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&a<size&&a<=b?[a,b]:false}
function accepts(s){const a=Object.create(null);for(const t of (s||'').toLowerCase().split(',')){const [n,...params]=t.trim().split(';');if(!n)continue;let q=1;for(const p of params){const m=/^\s*q\s*=\s*(\S+)\s*$/.exec(p);if(m){q=Number(m[1]);if(!Number.isFinite(q)||q<0||q>1)q=0}}a[n]=q}const br=a.br??a['*']??0,identity=a.identity??(a['*']===0?0:1);return{br,identity,chooseBr:br>0&&(a.identity===undefined||br>=identity)}}
async function decoded(f,e){
 if(ready.has(f)){const b=ready.get(f);ready.delete(f);ready.set(f,b);metrics.cacheHits++;return b}
 if(decoding.has(f))return decoding.get(f);if(e.size>64*1024*1024)throw Error('unpacked entry over build bound');
 const pending=(async()=>{const compressed=await fs.promises.readFile(f);const b=await new Promise((ok,no)=>zlib.brotliDecompress(compressed,{maxOutputLength:e.size},(err,x)=>err?no(err):ok(x)));if(b.length!==e.size)throw Error('asset length mismatch');if(b.length<=limit){while(memory+b.length>cap&&ready.size){const k=ready.keys().next().value;memory-=ready.get(k).length;ready.delete(k)}ready.set(f,b);memory+=b.length}return b})();
 decoding.set(f,pending);try{return await pending}finally{decoding.delete(f)}
}
function serve(req,res,root,rel,full,types){
 if(rel.split('/').includes('.perf16')){res.writeHead(404);res.end();return true}
 const idx=manifest(root),e=idx&&Object.hasOwn(idx,rel)&&idx[rel];if(!e||!/^([a-f0-9]{64})\.br$/.test(e.file))return false;
 const packed=checkedFile(root,path.join(root,'.perf16',e.file));if(packed.status!=='inside'){res.writeHead(404);res.end();return true}const abs=packed.file;
 const raw=checkedFile(root,full);if(raw.status==='outside'){res.writeHead(403);res.end();return true}const orig=raw.status==='inside'?fs.statSync(raw.file,{throwIfNoEntry:false}):null;if(orig&&(orig.size!==e.size||Math.abs(Math.floor(orig.mtimeMs)-e.mtime)>2000))return false;
 const ext=path.extname(rel);const kind=types[ext.slice(1)]||types[ext]||'application/octet-stream';
 const q=accepts(req.headers['accept-encoding']),r=range(req.headers.range,e.size);
 if(r===false){res.writeHead(416,{'Content-Range':'bytes */'+e.size});res.end();return true}
 const coded=!r&&q.chooseBr;if(!coded&&!q.identity){res.writeHead(406,{Vary:'Accept-Encoding'});res.end();return true}
 const h={'Content-Type':kind,'Cache-Control':ext==='.html'?'no-cache':'private,max-age=3600','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Vary':'Accept-Encoding','ETag':'"'+(coded?e.encodedSHA256:e.sha256)+'"'}; 
 // Keep HTML/CSP on the unmodified host path. The compressor intentionally excludes HTML from this handler.
 if(ext==='.html')return false;
 if(req.headers['if-none-match']===h.ETag&&!r){res.writeHead(304,h);res.end();return true}
 if(coded){h['Content-Encoding']='br';h['Content-Length']=e.encoded}else{h['Content-Length']=r?r[1]-r[0]+1:e.size;if(r)h['Content-Range']='bytes '+r[0]+'-'+r[1]+'/'+e.size}
 if(req.method==='HEAD'){res.writeHead(r?206:200,h);res.end();return true}
 if(coded||orig){
   const src=coded?abs:raw.file;const stream=fs.createReadStream(src,r&&!coded?{start:r[0],end:r[1]}:undefined);
   stream.once('open',()=>{if(res.destroyed){stream.destroy();return}res.writeHead(r?206:200,h);metrics.wireBytes+=h['Content-Length'];if(coded)metrics.compressedGets++;else if(r)metrics.rangeReads++;else metrics.identityGets++;stream.pipe(res)});
   stream.once('error',()=>{if(!res.headersSent){res.writeHead(500);res.end()}else res.destroy()});res.once('close',()=>stream.destroy());
 }else decoded(abs,e).then(b=>{if(res.destroyed)return;res.writeHead(r?206:200,h);metrics.wireBytes+=h['Content-Length'];if(r)metrics.rangeReads++;else metrics.identityGets++;res.end(r?b.subarray(r[0],r[1]+1):b)}).catch(()=>{if(!res.headersSent){res.writeHead(500);res.end()}else res.destroy()});
 return true;
}
module.exports={serve,accepts,range,metrics};
