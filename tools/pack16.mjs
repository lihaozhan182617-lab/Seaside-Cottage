/** Build-time, local only. Never follows links; never reads/compresses audio, saves or logs.
 * Index maps stable original resource URLs to immutable content-addressed Brotli streams.
 * Product dist stays audit-friendly. A separate portable projection can omit duplicated identity files.
 */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import zlib from 'node:zlib';import {fileURLToPath} from 'node:url';
export const eligible=r=>!r.split('/').some(x=>x.startsWith('.')||/^(save|saves|reports|profiles|music-library)$/i.test(x))&&/\.(glb|f32|ktx2|u8|wasm|js|json|css|svg|bin)$/i.test(r);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const onlyPublic=r=>{if(/\.(mp3|flac|wav|mp4|ogg|opus|m4a|aac)$/i.test(r))return false;return true};
function walk(p,root=p){return fs.readdirSync(p,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(d=>{const f=path.join(p,d.name);if(d.name.startsWith('.'))return[];if(d.isSymbolicLink())throw Error('No links in distribution: '+d.name);return d.isDirectory()?walk(f,root):d.isFile()?[path.relative(root,f).replaceAll('\\','/')]:[]})}
export function pack(root,out,compact=false){
 root=path.resolve(root);out=path.resolve(out);if(!fs.existsSync(path.join(root,'index.html')))throw Error('Expected built public dist');
 if(compact){if(path.dirname(out)!==root||path.basename(out)!=='.perf16'||path.basename(root)!=='dist')throw Error('Compact projection must belong to new build dist');const ix=path.join(out,'index.json');if(fs.existsSync(ix)){const prev=JSON.parse(fs.readFileSync(ix));if(Object.keys(prev.resources).some(r=>!fs.existsSync(path.join(root,r))))throw Error('Build dist freshly before recompacting. Nothing was modified.')}} 
 if(!fs.existsSync(out))fs.mkdirSync(out,{recursive:true});const rows={},blob=new Map();let total=0,chosen=0,rawSum=0,zSum=0,excludedAudioStat=0;
 for(const r of walk(root)){const f=path.join(root,r),st=fs.statSync(f);total+=st.size;if(!onlyPublic(r)){excludedAudioStat+=st.size;continue}if(!eligible(r)||st.size<1024)continue;
  const raw=fs.readFileSync(f);const key=hash(raw);let e=blob.get(key);
  if(!e){const z=zlib.brotliCompressSync(raw,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:5,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:raw.length}});if(z.length+160>=raw.length*.96)continue;
   const back=zlib.brotliDecompressSync(z);if(!back.equals(raw)||hash(back)!==key)throw Error('Roundtrip '+r);
   const zhash=hash(z);const file=zhash+'.br';const op=path.join(out,file);if(fs.existsSync(op)){if(hash(fs.readFileSync(op))!==zhash)throw Error('Existing corrupt '+op)}else fs.writeFileSync(op,z,{flag:'wx'});
   e={size:raw.length,encoded:z.length,sha256:key,encodedSHA256:zhash,file};blob.set(key,e);zSum+=z.length;
  }rows[r]={...e,mtime:Math.floor(st.mtimeMs)};chosen++;rawSum+=e.size;
 }
 const manifest={schema:1,codec:'br',quality:5,resources:rows};const text=JSON.stringify(manifest);fs.writeFileSync(path.join(out,'index.json'),text);
 const indexSize=Buffer.byteLength(text);const physical=total-rawSum+zSum+indexSize;let publicReplacedBytes=0,publicReplacedCount=0;
 if(compact){
 const publicRoot=path.join(path.dirname(root),'public');const guard=path.resolve(root)+path.sep;
 const remove=[];for(const [r,e] of Object.entries(rows)){
  // Main JS, all index/metadata/CSS/text, licenses and every media file keep their original paths on disk.
  if(!/\.(glb|f32|ktx2|bin|u8)$/i.test(r))continue;
  const f=path.join(root,r),source=path.join(publicRoot,r);if(!fs.existsSync(source))continue;
  if(!fs.realpathSync.native(f).toLowerCase().startsWith(guard.toLowerCase())||fs.lstatSync(f).isSymbolicLink()||!fs.lstatSync(f).isFile())throw Error('outside new dist');
  if(hash(fs.readFileSync(source))!==e.sha256||hash(fs.readFileSync(f))!==e.sha256)throw Error('original public/identity mismatch '+r);remove.push([f,e.size]);
 }
 // Remove only redundant generated output after each Brotli stream has been fully decoded,
 // byte-compared and the independent canonical source in public was positively located and hashed.
 for(const [f,n]of remove){fs.unlinkSync(f);publicReplacedBytes+=n;publicReplacedCount++}
 }return {generatedGraphicsReplaced:publicReplacedCount,replacedBytesStillInCanonicalPublic:publicReplacedBytes,actualDistBytesAfter:total-publicReplacedBytes+zSum+indexSize,actualDistNetSavedBytes:publicReplacedBytes-zSum-indexSize,sourceDistBytes:total,eligiblePackedFiles:chosen,distinctStreams:blob.size,originalBytesOfPackedFiles:rawSum,uniqueStreamBytes:zSum,indexSize,retainedRawBytes:total-rawSum,portableProjectionBytes:physical,netSavedBytes:total-physical,compactPercent:100*physical/total,sidecarsWhileKeepingOriginalsBytes:zSum+indexSize,audioNotOpenedBytes:excludedAudioStat,allSelectedRoundTripSHA256:true,manifestSHA256:hash(text)};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2).filter(x=>!x.startsWith('--')),root=path.resolve(args[0]||'dist'),out=path.resolve(args[1]||path.join(root,'.perf16'));const compact=process.argv.includes('--compact-public'),s=pack(root,out,compact);console.log(JSON.stringify(s,null,2));const file=args[2]||(compact?path.join(path.dirname(root),'reports','runtime-resource-size.json'):null);if(file){fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});fs.writeFileSync(path.resolve(file),JSON.stringify(s,null,2))}}
