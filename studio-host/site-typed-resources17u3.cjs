'use strict';
// Exactly the static requests observed in actual official public homepages and approved
// for one bounded retry. No broad suffix, nav, unknown type, account, media or telemetry.
const types=(...list)=>Object.freeze(list);
const images=types('image'),scripts=types('script'),styles=types('stylesheet'),ss=types('script','stylesheet'),ssi=types('script','stylesheet','image');
const rule=(origin,hosts)=>Object.freeze({origin,hosts:Object.freeze(hosts)});
const rules=Object.freeze({
 bilibili:rule('https://www.bilibili.com',{'s1.hdslb.com':ss,'i0.hdslb.com':images,'i1.hdslb.com':images,'i2.hdslb.com':images}),
 '4399':rule('https://www.4399.com',{'imga.5054399.com':images,'imga1.5054399.com':images,'imga2.5054399.com':images,'imga3.5054399.com':images,'imga4.5054399.com':images,'imga5.5054399.com':images}),
 deepseek:rule('https://chat.deepseek.com',{'fe-static.deepseek.com':ssi}),
 doubao:rule('https://www.doubao.com',{'lf-flow-web-cdn.doubao.com':ssi}),
 xiaohongshu:rule('https://www.xiaohongshu.com',{'fe-static.xhscdn.com':ssi,'cdn.xiaohongshu.com':ss,'sns-webpic-qc.xhscdn.com':images,'sns-avatar-qc.xhscdn.com':images}),
 douban:rule('https://www.douban.com',{'asset.doubanio.com':ssi,'img3.doubanio.com':types('image','script'),'img9.doubanio.com':images,'img2.doubanio.com':images}),
 zhihu:rule('https://www.zhihu.com',{'static.zhihu.com':ssi,'pic2.zhimg.com':images,'pic3.zhimg.com':images,'unpkg.zhimg.com':ss}),
 pinterest:rule('https://www.pinterest.com',{'s1.pinimg.com':ss}),
 instagram:rule('https://www.instagram.com',{'static.cdninstagram.com':ssi}),
 baidu:rule('https://www.baidu.com',{'pss.bdstatic.com':ssi,'ms.bdstatic.com':types('script','font'),'psstatic.cdn.bcebos.com':images}),
 'netease-cloud':rule('https://music.163.com',{'p1.music.126.net':images,'p2.music.126.net':images,'s4.music.126.net':images,'s3.music.126.net':scripts,'s2.music.126.net':styles})
});
function safe(raw){try{if(typeof raw!=='string'||raw.includes('\\'))return null;const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!/%(?:2f|5c|2e|25)/i.test(u.pathname)?u:null}catch{return null}}
function typedResource(site,raw,type,initiatorOrigin){
 const v=site&&Object.hasOwn(rules,site.id)?rules[site.id]:null,source=safe(site?.url),u=safe(raw);
 if(!v||!source||!u||source.origin!==v.origin||initiatorOrigin!==v.origin)return false;
 return Object.hasOwn(v.hosts,u.hostname)&&v.hosts[u.hostname].includes(type);
}
function requestOrigin(details,currentGuest){
 try{
  if(!currentGuest||currentGuest.isDestroyed()||details.webContentsId!==currentGuest.id)return null;
  const given=details.initiatorOrigin;
  if(typeof given==='string'&&given!=='null'){
   const u=safe(given);
   return u&&given===u.origin?u.origin:null; // native Chromium origin, not request headers
  }
  const frame=details.frame,top=frame?.top;
  const a=safe(frame?.url),b=safe(top?.url);
  return a&&b&&a.origin===b.origin?a.origin:null;
 }catch{return null}
}
module.exports={typedResource,rules,requestOrigin};