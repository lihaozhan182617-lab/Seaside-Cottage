export function bindWindow(root,$,sync){
 const panel=$('browser')
 let rect,full=false,drag
 const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
 function layout(){
  const W=root.clientWidth,H=root.clientHeight-46
  if(!W)return
  rect??={x:Math.round(W*.1),y:Math.round(H*.07),w:Math.round(W*.82),h:Math.round(H*.86)}
  rect.w=clamp(rect.w,Math.min(510,W),W);rect.h=clamp(rect.h,Math.min(300,H),H)
  rect.x=clamp(rect.x,0,W-rect.w);rect.y=clamp(rect.y,0,H-rect.h)
  const {x,y,w,h}=full?{x:0,y:0,w:W,h:H}:rect
  Object.assign(panel.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
  panel.classList.toggle('full',full);sync()
 }
 function restore(){
  panel.hidden=false;$('task').classList.add('active');layout()
  panel.animate([{opacity:.55,clipPath:'inset(8% 8% 0 round 12px)'},{opacity:1,clipPath:'inset(0)'}],{duration:160})
 }
 function minimize(){
  finish();panel.hidden=true;sync();$('task').classList.remove('active')
  $('task').animate([{opacity:.4},{opacity:1}],{duration:200})
 }
 $('min').onclick=minimize
 $('max').onclick=()=>{full=!full;layout()}
 $('titlebar').ondblclick=e=>{if(!e.target.closest('button'))$('max').click()}
 function begin(e,edge){
  if(full||e.button||e.target.closest('button'))return
  drag={x:e.clientX,y:e.clientY,start:{...rect},edge}
  if(e.isTrusted)panel.setPointerCapture(e.pointerId);root.classList.add('dragging');sync()
 }
 $('titlebar').onpointerdown=e=>begin(e,'move')
 for(const edge of ['n','s','e','w','ne','nw','se','sw']){
  const grip=document.createElement('div')
  grip.className='grip '+edge;grip.style.cursor=edge+'-resize'
  grip.onpointerdown=e=>begin(e,edge);panel.append(grip)
 }
 window.addEventListener('pointermove',e=>{
  if(!drag)return
  const {start:r,edge}=drag,dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(edge==='move'){rect.x=r.x+dx;rect.y=r.y+dy}
  else{
   if(edge.includes('e'))rect.w=Math.min(r.w+dx,root.clientWidth-r.x)
   if(edge.includes('s'))rect.h=Math.min(r.h+dy,root.clientHeight-46-r.y)
   if(edge.includes('w')){rect.x=clamp(r.x+dx,0,r.x+r.w-510);rect.w=r.x+r.w-rect.x}
   if(edge.includes('n')){rect.y=clamp(r.y+dy,0,r.y+r.h-300);rect.h=r.y+r.h-rect.y}
  }
  layout()
 },true)
 function finish(){if(!drag)return;drag=null;root.classList.remove('dragging');sync()}
 for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,finish,true)
 panel.addEventListener('lostpointercapture',finish)
 return {layout,restore,minimize,close(){minimize();full=false;rect=null}}
}
