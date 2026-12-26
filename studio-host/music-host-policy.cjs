'use strict';
const path=require('node:path');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function insideImmediate(root,file){
 if(typeof root!=='string'||typeof file!=='string')return false;
 return same(path.dirname(file),root)&&!!path.basename(file)&&!path.isAbsolute(path.relative(root,file));
}
function mediaTarget(method,raw){
 if(!['GET','HEAD'].includes(method))return {status:405};
 try{const u=new URL(raw);
  if(u.protocol!=='roommusic:'||!['track','art'].includes(u.hostname)||u.port||u.username||u.password||u.search||u.hash||!/^\/(?:0|[1-9]\d*)$/.test(u.pathname))return{status:404};
  const id=Number(u.pathname.slice(1));return Number.isSafeInteger(id)&&id>=0?{status:200,id,kind:u.hostname,head:method==='HEAD'}:{status:404}
 }catch{return{status:404}}
}
function trustedFrame(e,win,origin,pathname){
 try{if(!win||win.isDestroyed()||!win.webContents||win.webContents.isDestroyed()||e.sender!==win.webContents||!e.senderFrame||e.senderFrame.detached||e.senderFrame.parent||e.senderFrame!==win.webContents.mainFrame)return false;
  let u=new URL(e.senderFrame.url),o=new URL(origin);return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.origin===o.origin&&!u.username&&!u.password&&u.pathname===pathname;
 }catch{return false}
}
const int=v=>Number.isSafeInteger(v)&&v>=0;
const noarg=new Set(['sync','toggle','play','pause','stop','arm','next','previous','mute','shuffle','repeat']);
function musicCommand(action,value){
 if(noarg.has(action))return true;
 if(['track','select','add','remove'].includes(action))return int(value);
 if(action==='move')return Array.isArray(value)&&value.length===2&&value.every(int);
 if(action==='volume')return Number.isFinite(value)&&value>=0&&value<=1;
 if(action==='seek')return Number.isFinite(value)&&value>=0;
 if(action==='loop')return typeof value==='boolean';
 return false;
}
function musicState(v){
 return !!v&&typeof v==='object'&&(v.id===null||int(v.id))&&Array.isArray(v.queue)&&v.queue.every(int)&&Number.isSafeInteger(v.index)&&['started','playing','want','muted','loop','shuffle','lifted'].every(k=>typeof v[k]==='boolean')&&['one','all','off'].includes(v.mode)&&Number.isFinite(v.volume)&&v.volume>=0&&v.volume<=1&&Number.isFinite(v.duration)&&v.duration>=0&&Number.isFinite(v.current)&&v.current>=0&&typeof v.error==='string';
}
module.exports={insideImmediate,mediaTarget,trustedFrame,musicCommand,musicState};
