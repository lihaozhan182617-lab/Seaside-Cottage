'use strict';
// Validated renderer-to-host UI values, not a new browser or privilege surface.
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const tabId=v=>Number.isSafeInteger(v)&&v>=0;
const url=(v,allowed)=>typeof v==='string'&&v.length<=8192&&allowed(v);
function activation(v,allowed){
 if(!plain(v)||!tabId(v.id)||!(v.url===''||url(v.url,allowed))||v.drop!==undefined&&!tabId(v.drop))return null;
 return {id:v.id,url:v.url,drop:v.drop};
}
function rect(v,w,h){
 if(!plain(v))return null;const {x,y,width,height}=v;
 return [x,y,width,height,w,h].every(Number.isSafeInteger)&&x>=0&&y>=0&&width>0&&height>0&&x+width<=w&&y+height<=h?{x,y,width,height}:null;
}
module.exports={tabId,url,activation,rect};
