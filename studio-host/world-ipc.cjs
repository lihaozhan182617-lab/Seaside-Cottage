'use strict';
const ops=['list','begin','push','commit','abort','open','pull','close'];
function trustedWorldFrame(event,wc,origin){
 try{if(!wc||wc.isDestroyed()||event.sender!==wc||!event.senderFrame||event.senderFrame.detached||event.senderFrame!==wc.mainFrame||event.senderFrame.parent)return false;
  const u=new URL(event.senderFrame.url),o=new URL(origin);return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.origin===o.origin&&!u.username&&!u.password&&u.pathname==='/';
 }catch{return false}
}
const safeError=e=>e?.code?new Error(({ENOSPC:'磁盘空间不足，原存档未改动',EBUSY:'存档被占用',EACCES:'没有存档权限',EPERM:'无法写入或打开存档',ENOENT:'存档文件缺失'})[e.code]||'存档文件操作失败'):new Error(typeof e?.message==='string'&&!/[\\/]/.test(e.message)&&e.message.length<256?e.message:'存档文件或数据异常');
function installWorldIPC({wc,ipcMain,origin,root}){
 let epoch=0,seq=Promise.resolve(),storePromise=null,queued=0;
 const serial=fn=>{const p=seq.then(fn);seq=p.catch(()=>{});return p};
 const store=()=>storePromise??=import('./world-store.mjs').then(async({WorldStore})=>{const s=new WorldStore(root);await s.ready;return s}).catch(e=>{storePromise=null;throw e});
 const revoke=()=>{epoch++;return serial(async()=>{if(storePromise)await (await storePromise).dispose()}).catch(()=>{})};
 const argc={list:[1,1],begin:[2,2],push:[4,4],commit:[1,1],abort:[1,1],open:[1,1],pull:[3,4],close:[1,1]};
 for(const op of ops)ipcMain.handle('world-v1:'+op,async(e,...args)=>{
  if(!trustedWorldFrame(e,wc,origin))throw Error('仅本地游戏主页面可访问存档');
  const gen=epoch,[lo,hi]=argc[op];if(args.length<lo||args.length>hi||queued>=4)throw Error('存档调用无效或过于频繁');
  if(op==='push'&&(!(args[3] instanceof Uint8Array||args[3] instanceof ArrayBuffer)||args[3].byteLength>4194304))throw Error('存档分块过大或类型无效');
  queued++;
  try{return await serial(async()=>{
   if(gen!==epoch||!trustedWorldFrame(e,wc,origin))throw Error('游戏页面已切换');
   const s=await store();if(gen!==epoch)throw Error('游戏页面已切换');
   const value=await s[op](...args);if(gen!==epoch)throw Error('游戏页面已切换');return value;
  })}catch(err){throw safeError(err)}finally{queued--}
 });
 wc.on('did-start-navigation',(ev,_url,same,main)=>{if((ev.isMainFrame??main)&&!(ev.isSameDocument??same))void revoke()});
 wc.on('render-process-gone',revoke);wc.once('destroyed',revoke);
 return {revoke};
}
module.exports={installWorldIPC,trustedWorldFrame};

