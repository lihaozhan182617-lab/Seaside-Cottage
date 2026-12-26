const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('pc',{
 send:(action,arg)=>ipcRenderer.send('pc',action,arg),
 sites:()=>ipcRenderer.invoke('sites'),
 listen:callback=>ipcRenderer.on('state',(_,data)=>callback(data))
})

contextBridge.exposeInMainWorld('studio',{
 library:()=>ipcRenderer.invoke('library'),
 send:(action,value)=>ipcRenderer.send('music',action,value),
 command:fn=>{ipcRenderer.on('music-command',(_,action,value)=>fn(action,value))},
 listen:fn=>{ipcRenderer.on('music-state',(_,data)=>fn(data))}
})

contextBridge.exposeInMainWorld('fishingJournal',{
 load:()=>ipcRenderer.invoke('fishing-journal-load'),
 save:(record,expected)=>ipcRenderer.invoke('fishing-journal-save',record,expected)
})
if(process.isMainFrame && location.protocol==='http:' && location.hostname==='127.0.0.1' && location.pathname==='/'){
 const gc=(op,...args)=>ipcRenderer.invoke('game-center:'+op,...args)
 contextBridge.exposeInMainWorld('gameCenter',{
  catalog:()=>gc('catalog'),record:()=>gc('record'),favorite:(id,on)=>gc('favorite',id,on),clear:which=>gc('clear',which),
  request:(id,mode)=>gc('request',id,mode),close:id=>gc('close',id),focus:id=>gc('focus',id),bounds:(id,b)=>gc('bounds',id,b),
  listen:fn=>{if(typeof fn!=='function')return ()=>{};const listener=(_e,data)=>fn(data);ipcRenderer.on('game-center:state',listener);return ()=>ipcRenderer.removeListener('game-center:state',listener)}
 })
 contextBridge.exposeInMainWorld('r188Language',{
  get:()=>ipcRenderer.invoke('language:get'),
  set:language=>language==='zh'||language==='en'?ipcRenderer.invoke('language:set',language):Promise.resolve(false)
 })
 const call=(op,...args)=>ipcRenderer.invoke('world-v1:'+op,...args)
 contextBridge.exposeInMainWorld('islandWorld',{
  list:s=>call('list',s),begin:(s,m)=>call('begin',s,m),push:(id,p,o,b)=>call('push',id,p,o,b),
  commit:id=>call('commit',id),abort:id=>call('abort',id),open:s=>call('open',s),
  pull:(id,p,o,n)=>n===undefined?call('pull',id,p,o):call('pull',id,p,o,n),close:id=>call('close',id)
 })
}

