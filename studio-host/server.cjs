const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
const {checkedFile}=require('./static-path.cjs');
const root=path.resolve(__dirname,'../dist');
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',wasm:'application/wasm',glb:'model/gltf-binary',ktx2:'image/ktx2',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',m4a:'audio/mp4',ogg:'audio/ogg',woff2:'font/woff2',webm:'video/webm'};
module.exports=http.createServer((req,res)=>{
 const reject=n=>{res.writeHead(n);res.end()};
 if(req.headers.host!=='127.0.0.1:'+req.socket.localPort)return reject(403);
 if(!['GET','HEAD'].includes(req.method))return reject(405);
 let rel;try{rel=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).replace(/^\/+/, '');if(!rel||rel.endsWith('/'))rel+='index.html'}catch{return reject(400)}
 if(rel.includes('\\')||rel.includes(':')||rel.includes('\0'))return reject(400);
 const f=path.resolve(root,rel),delta=path.relative(root,f);
 if(delta.startsWith('..')||path.isAbsolute(delta))return reject(403);
 const canonical=checkedFile(root,f);if(canonical.status==='outside')return reject(403);
 if(require('./asset-pack16.cjs').serve(req,res,root,rel,f,mime))return;
 if(canonical.status!=='inside')return reject(404);
 fs.stat(canonical.file,(e,s)=>{if(e||!s.isFile())return reject(404);let start=0,end=s.size-1,status=200;
  const head={'Content-Type':mime[path.extname(f).slice(1)]||'application/octet-stream','Cache-Control':rel.endsWith('.html')?'no-cache':'private,max-age=3600','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'};
  if(rel.endsWith('.html')) head['Content-Security-Policy']="default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: roommusic:; media-src 'self' blob: roommusic:; connect-src 'self' data: blob: roommusic:; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
  const range=require('./asset-pack16.cjs').range(req.headers.range,s.size);if(range===false){res.writeHead(416,{'Content-Range':'bytes */'+s.size});res.end();return}if(range){[start,end]=range;status=206;head['Content-Range']='bytes '+start+'-'+end+'/'+s.size}
  head['Content-Length']=end-start+1;res.writeHead(status,head);if(req.method==='HEAD'||!s.size)return res.end();
  const stream=fs.createReadStream(canonical.file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res)
 })
});

