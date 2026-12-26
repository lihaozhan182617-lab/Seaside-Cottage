const path=require('node:path')
const fs=require('node:fs/promises')
const {insideImmediate}=require('./music-host-policy.cjs')
async function indexLibrary(directory){
 const local=await fs.lstat(directory).catch(()=>null)
 const resolved=local?.isDirectory()&&!local.isSymbolicLink()?await fs.realpath(directory).catch(()=>null):null
 const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
 const root=resolved&&same(path.resolve(directory),resolved)&&path.basename(directory)==='LocalMusic'?resolved:null
 // An immediate, non-hardlinked file only. Never traverse an adjacent folder, symlink, junction or alternate path.
 async function immediate(name){
  if(!root||typeof name!=='string'||path.basename(name)!==name)return null;
  const full=path.join(root,name),st=await fs.lstat(full).catch(()=>null);
  if(!st?.isFile()||st.isSymbolicLink()||st.nlink!==1)return null;
  const actual=await fs.realpath(full).catch(()=>null);
  if(!insideImmediate(root,actual)||!same(full,actual))return null;
  let fd;try{
   fd=await fs.open(actual,'r');const stat=await fd.stat(),after=await fs.lstat(full),again=await fs.realpath(full);
   if(!stat.isFile()||stat.nlink!==1||!after.isFile()||after.isSymbolicLink()||after.nlink!==1||!same(full,again)||stat.dev!==st.dev||stat.ino!==st.ino||stat.dev!==after.dev||stat.ino!==after.ino){await fd.close();return null}
   return {path:actual,fd,stat}
  }catch{try{await fd?.close()}catch{};return null}
 }
 const tracks=[],files=new Map(),covers=new Map()
 const names=root?await fs.readdir(root,{withFileTypes:true}).catch(()=>[]):[]
 const songs=names.filter(d=>d.isFile()&&/\.(mp3|m4a|flac|wav|ogg|aac|opus)$/i.test(d.name))
 if(!songs.length)return {tracks,files,covers,root}
 const {parseFromTokenizer}=await import('music-metadata')
 const {FileTokenizer}=await import('strtok3')
 songs.sort((a,b)=>a.name.localeCompare(b.name,'zh'))
 for(const file of songs){
  const full=await immediate(file.name)
  if(!full)continue
  let metadata,tokenizer;
  try{tokenizer=new FileTokenizer(full.fd,{maxBufferSize:64*1024*1024,fileInfo:{path:full.path,size:full.stat.size}});metadata=await parseFromTokenizer(tokenizer)}
  catch{continue}
  finally{try{if(tokenizer)await tokenizer.close();else await full.fd.close()}catch{}}
  const {common:c={},format={}}=metadata;if(!format.codec||!(Number(format.duration)>0||Number(format.sampleRate)>0))continue;
  const id=tracks.length+1,stem=path.parse(file.name).name
  const cover=c.picture?.find(p=>/^image\/(png|jpeg|webp)$/.test(p.format))
  if(cover)covers.set(id,cover)
  let lyrics=c.lyrics?.[0]?.text||''
  const lrc=names.find(d=>d.isFile()&&d.name===stem+'.lrc')
  if(lrc){const lf=await immediate(lrc.name);if(lf){try{if(lf.stat.size<=2*1024*1024)lyrics=await lf.fd.readFile('utf8')}catch{}finally{await lf.fd.close().catch(()=>{})}}}
  files.set(id,full.path)
  tracks.push({id,title:c.title||stem,artist:c.artist||'未知艺术家',album:c.album||'未标注专辑',artistMissing:!c.artist,albumMissing:!c.album,
   duration:format.duration||0,codec:format.codec||path.extname(file.name).slice(1).toUpperCase(),sampleRate:format.sampleRate,bitrate:format.bitrate,lyrics,cover:cover?'roommusic://art/'+id:'/music/default.svg',src:'roommusic://track/'+id})
 }
 return {tracks,files,covers,root}
}
module.exports=indexLibrary
