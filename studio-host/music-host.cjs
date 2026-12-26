const {app,BrowserWindow,ipcMain,session,net}=require('electron')
const fs=require('node:fs')
const {Readable}=require('node:stream')
const path=require('node:path')
const policy=require('./music-host-policy.cjs')
const rangeOf=require('./asset-pack16.cjs').range
module.exports=function install(room,origin,testing){
 const library=process.argv.includes('--original-only')?Promise.resolve({tracks:[],files:new Map(),covers:new Map()}):require('./library.cjs')(path.resolve(__dirname,'../LocalMusic'))
 session.defaultSession.protocol.handle('roommusic',async req=>{
  const target=policy.mediaTarget(req.method,req.url);if(target.status!==200)return new Response(null,{status:target.status,headers:target.status===405?{Allow:'GET, HEAD'}:{}})
  const {files,covers,root}=await library,{id,kind,head}=target;
  if(kind==='track'&&files.has(id)){
   const file=files.get(id),real=await fs.promises.realpath(file).catch(()=>null)
   if(!policy.insideImmediate(root,real))return new Response(null,{status:404})
   const local=await fs.promises.lstat(file).catch(()=>null);
   if(!local?.isFile()||local.isSymbolicLink()||local.nlink!==1)return new Response(null,{status:404})
   let fd;
   try{
    fd=await fs.promises.open(real,'r');const stat=await fd.stat(),size=stat.size;
    if(!stat.isFile()||stat.nlink!==1||stat.dev!==local.dev||stat.ino!==local.ino||!size||!Number.isSafeInteger(size)){await fd.close();return new Response(null,{status:404})}
    const resolved=await fs.promises.realpath(file).catch(()=>null)
    if(!policy.insideImmediate(root,resolved)||resolved!==real){await fd.close();return new Response(null,{status:404})}
    const range=rangeOf(req.headers.get('range'),size);
    if(range===false){await fd.close();return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})}
    const [start,end]=range||[0,size-1],type={mp3:'mpeg',m4a:'mp4',opus:'ogg'}[path.extname(file).slice(1).toLowerCase()]||path.extname(file).slice(1);
    const headers={'Content-Type':'audio/'+type,'Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'};
    if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    if(head){await fd.close();return new Response(null,{headers,status:range?206:200})}
    const stream=fd.createReadStream({start,end,autoClose:true}),body=Readable.toWeb(stream);fd=null;
    return new Response(body,{headers,status:range?206:200})
   }catch{try{await fd?.close()}catch{}return new Response(null,{status:404})}
  }
  const cover=covers.get(id)
  if(kind==='art'&&cover)return new Response(head?null:cover.data,{headers:{'Content-Type':cover.format,'Content-Length':String(cover.data.byteLength),'Access-Control-Allow-Origin':origin.slice(0,-1),'X-Content-Type-Options':'nosniff'}})
  return new Response(null,{status:404})
 })
 let player=null
 function open(){
  if(player){if(player.isMinimized())player.restore();if(!testing){player.show();player.focus()}return}
  player=new BrowserWindow({title:'唱片室 · 海边小屋',width:1080,height:740,minWidth:780,minHeight:570,show:!testing,
   autoHideMenuBar:true,backgroundColor:'#121617',webPreferences:{offscreen:testing,preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:!testing}})
  if(testing){player.webContents.setFrameRate(30);player.webContents.on('paint',()=>{})}
  player.removeMenu()
  player.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  player.webContents.on('will-navigate',e=>e.preventDefault())
  player.on('closed',()=>{player=null})
  if(testing)player.webContents.on('console-message',d=>{if(d.level==='error')console.error('UI',process.argv.includes('--authorized-library-audit')?'Local-library audit UI error (details withheld)':d.message)})
  player.loadURL(origin+'music/')
 }
 const valid=(e,win,sub)=>policy.trustedFrame(e,win,origin,sub==='room'?'/':'/music/')
 ipcMain.handle('library',async e=>valid(e,room,'room')||valid(e,player,'music')?(await library).tracks:[])
 ipcMain.on('music',(e,action,data)=>{
  if(valid(e,room,'room')){
   if(action==='show')open()
   if(action==='state'&&player&&!player.isDestroyed()&&policy.musicState(data))player.webContents.send('music-state',data)
  }else if(valid(e,player,'music')&&policy.musicCommand(action,data)){
   room.webContents.send('music-command',action,data)
  }
 })
 room.webContents.on('did-start-navigation',(_e,_url,same,main)=>{if(main&&!same)player?.close()})
 room.on('close',()=>player?.close())
 return {open,get:()=>player}
}
