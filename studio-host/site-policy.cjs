'use strict';
// Work-only final catalog policy. Every entry starts pending/hidden until actual isolated verification.
const sites=require('./websites.json');
const {releaseEvidence}=require('./release-evidence-share.cjs');
const {typedResource}=require('./site-typed-resources17u3.cjs');
const HTTPS=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port}catch{return false}};
const enabled=s=>{const v=s.verification;return s.status==='verified'&&['guest','external'].includes(s.openMode)&&HTTPS(s.url)&&v?.success===true&&v.method===(s.openMode==='guest'?'electron':'system-browser')&&releaseEvidence(s,s.openMode)};
function createPolicy({probeId=null,isolatedQA=false}={}){
 if(probeId!==null||isolatedQA)throw Error('QA navigation not available in public runtime');
 const active=sites.filter(s=>enabled(s)&&s.openMode==='guest');
 // Preserve old original suffix behavior only for individually verified legacy site(s), or the single isolated probe.
 // New hosts carry exactDomains / exactResourceDomains only.
 const nav=active.flatMap(s=>s.domains||[]),exactNav=active.flatMap(s=>s.exactDomains||[]),res=[...nav,...active.flatMap(s=>s.resourceDomains||[])],exactRes=[...exactNav,...active.flatMap(s=>s.exactResourceDomains||[])];
 function inList(raw,suffixes,exact){
  try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(exact.includes(u.hostname)||suffixes.some(d=>u.hostname===d||u.hostname.endsWith('.'+d)));}catch{return false}
 }
 const allowed=raw=>inList(raw,nav,exactNav);
 const requestAllowed=(raw,type,initiatorOrigin)=>type==='mainFrame'||type==='subFrame'?allowed(raw):inList(raw,res,exactRes)||active.some(s=>typedResource(s,raw,type,initiatorOrigin))||/^(?:data|blob):/.test(raw);
 const catalog=()=>sites.filter(enabled).map(s=>({...s,requiresLogin:s.verification?.requiresLogin===true}));
 const externalURL=id=>sites.find(s=>s.id===id&&enabled(s)&&s.openMode==='external')?.url??null;
 return{allowed,requestAllowed,catalog,externalURL};
}
module.exports={...createPolicy(),createPolicy};

