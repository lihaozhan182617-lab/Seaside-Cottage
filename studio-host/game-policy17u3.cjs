'use strict';
const {games}=require('./games-release-draft.json');
const {releaseEvidence}=require('./release-evidence-share.cjs');
const {typedResource}=require('./site-typed-resources17u3.cjs');
const catalog=new Map(games.map(g=>[g.id,g]));
const safeURL=raw=>{try{
 if(typeof raw!=='string'||raw.length>8192||raw.includes('\\'))return null;
 const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!/%(?:2f|5c|2e|25)/i.test(u.pathname)?u:null
}catch{return null}};
const pathMatch=(pathname,p)=>p==='/'||(p.endsWith('/')?(pathname===p.slice(0,-1)||pathname.startsWith(p)):(pathname===p||pathname.startsWith(p+'/')));
function gameURL(id,raw){const g=catalog.get(id),u=safeURL(raw);return !!(g&&u&&u.origin===g.origin&&pathMatch(u.pathname,g.pathPrefix))}
function verified(g){const v=g?.verification;return !!(g&&g.releaseStatus==='verified'&&g.entryOnly===true&&g.playVerified===false&&(g.openMode!=='guest'||g.gameEntryVerified===true)&&['guest','external'].includes(g.openMode)&&gameURL(g.id,g.url)&&!(g.openMode==='guest'&&g.status==='external-only')&&v?.success===true&&v.method===(g.openMode==='guest'?'electron':'system-browser')&&releaseEvidence(g,g.openMode))}
const approved=id=>verified(catalog.get(id))?catalog.get(id):null;
const cards=()=>[...catalog.values()].filter(verified).map(({id,name,group,openMode,url,entryOnly,playVerified,gameEntryVerified})=>({id,name,group,openMode,url,entryOnly,playVerified,gameEntryVerified}));
function gameResource(id,raw,type){
 if(gameURL(id,raw))return true;
 if(type==='mainFrame'||type==='subFrame'||typeof raw!=='string')return false;
 if(/^data:(?:image\/|font\/|text\/css[;,])/i.test(raw))return true;
 try{const u=new URL(raw);return u.protocol==='blob:'&&u.origin===catalog.get(id)?.origin}catch{return false}
}
function strictProbe(site,game=false){
 const source=safeURL(site.url);if(!source)throw Error('Invalid isolated probe URL');
 const navigation=new Set([source.hostname,...(game?[]:site.exactDomains||[])]),resources=new Set([...navigation,...(game?[]:site.exactResourceDomains||[])]);
 // Never widen a shared host with a suffix. Current game paths remain project-local.
 const allowed=raw=>game?gameURL(site.id,raw):(()=>{const u=safeURL(raw);return !!(u&&navigation.has(u.hostname)&&pathMatch(u.pathname,source.pathname))})();
 const requestAllowed=(raw,type,initiatorOrigin)=>{
  if(type==='mainFrame'||type==='subFrame')return allowed(raw);
  if(game)return gameResource(site.id,raw,type);
  const u=safeURL(raw);
  return !!(typedResource(site,raw,type,initiatorOrigin)||u&&resources.has(u.hostname))||typeof raw==='string'&&/^data:(?:image\/|font\/|text\/css[;,])/i.test(raw);
 };
 return {allowed,requestAllowed}
}
module.exports={catalog,approved,cards,gameURL,gameResource,strictProbe,safeURL,pathMatch,verified};

