import {currentLanguage} from './locale.js';
const tr=(zh,en)=>currentLanguage()==='en'?en:zh;
import * as T from 'three'
import {defaultCover} from './controller.js'

export function attachTurntable(root,world,music){
 const platter=root.getObjectByName('Platter'),arm=root.getObjectByName('ToneArm')
 let knob,base,label,sleeve
 root.traverse(o=>{
  if(o.name.startsWith('31_')&&o.name.endsWith('旋钮'))knob=o
  if(o.name.endsWith('唱机底座'))base=o
 })
 platter.getObjectByName('R18828_PlatterLabel').traverse(o=>{
  if(!o.isMesh)return
  if(o.material.name.startsWith('M28_OriginalRecordLabel'))label=o
 })
 world.getObjectByName('R18828_RecordSleeves').traverse(o=>{
  if(o.isMesh&&o.material.name.startsWith('M28_Art_blue_hours'))sleeve=o
 })
 if(!knob||!base||!arm||!platter||!label||!sleeve)throw Error('未找到唱机原有部件')
 const surfaces=[label,sleeve]
 const originals=surfaces.map(o=>o.material)
 const textures=surfaces.map((o,i)=>{
  const c=document.createElement('canvas');c.width=c.height=i?512:256
  const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.flipY=false
  const m=o.material.clone();m.map=tex;m.color.set(0xffffff);o.material=m
  return tex
 })
 let requested=null,applied,artistCover
 function setCover(){
  const t=music.current
  if(requested===t?.id)return
  requested=t?.id
  if(!t){surfaces.forEach((o,i)=>{o.material.map=originals[i].map;o.material.color.copy(originals[i].color)});applied=null;artistCover=null;return}
  const img=new Image();img.crossOrigin='anonymous'
  img.onload=()=>{
   if(requested!==t.id)return
   textures.forEach((tex,i)=>{
    const c=tex.image,ctx=c.getContext('2d'),n=c.width
    const crop=Math.min(img.width,img.height)
    ctx.drawImage(img,(img.width-crop)/2,(img.height-crop)/2,crop,crop,0,0,n,n)
    if(!i){
     ctx.fillStyle='#11171cd9';ctx.fillRect(0,161,n,49)
     ctx.fillStyle='#ffe3ab';ctx.textAlign='center';ctx.font='bold 16px sans-serif'
     ctx.fillText(String(t.id).padStart(2,'0')+'  /  '+t.title,128,190,166)
    }
    surfaces[i].material.map=tex;surfaces[i].material.color.set(0xffffff);tex.needsUpdate=true
   })
   applied=t.id;artistCover=t.cover
  }
  img.onerror=()=>{if(requested===t.id&&t.id!==0&&img.src!==defaultCover&&!img.src.endsWith('/default.svg')){img.onerror=null;img.src=defaultCover}}
  img.src=t.cover
 }
 music.listeners.add(setCover);setCover()
 const ease=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
 function tick(dt){
  music.tick(dt)
  if(music.playing)platter.rotation.y=(platter.rotation.y-dt*2*Math.PI*100/180)%(Math.PI*2)
  // Pitch around the existing bearing, then swing clear of the disc.
  arm.rotation.set(0,.66*ease((music.arm-.24)/.76),.074*ease(music.arm/.24),'YXZ')
  knob.rotation.y=(.5-(music.muted?0:music.volume))*4.5
 }
 function part(o){
  if(o===knob)return 'volume'
  if(o===sleeve)return 'next'
  if(o===base)return 'open'
  for(let p=o;p;p=p.parent){
   if(p===arm||p.name.endsWith('唱臂座'))return 'arm'
   if(p===platter)return 'disc'
  }
  return ''
 }
 function act(which,dir=0){
  if(which==='open')music.open()
  if(which==='disc')music.command('toggle')
  if(which==='arm')music.command('arm')
  if(which==='next')music.command('next')
  if(which==='volume'){
   if(dir)music.command('volume',Math.round((music.volume+.05*dir)*100)/100)
   else music.command('mute')
  }
 }

 function prompt(which){
  return {disc:tr('点击：'+(music.want?'暂停':'播放')+'，按 Q 切片','Click: '+(music.want?'pause':'play')+' · Q next record'),arm:tr('点击：'+(music.lifted?'放下唱臂':'抬起唱臂'),'Click: '+(music.lifted?'lower':'lift')+' tonearm'),
   volume:tr('滚轮：音量 '+Math.round(music.volume*100)+'%　点击：'+(music.muted?'取消静音':'静音'),'Wheel: volume '+Math.round(music.volume*100)+'% · Click: '+(music.muted?'unmute':'mute')),
   next:tr('点击：下一张唱片','Click: next record'),open:tr('点击：打开唱片室','Click: open record room')}[which]||tr('E：播放 / 暂停','E: play / pause')
 }
 function dispose(){music.listeners.delete(setCover);requested=null;surfaces.forEach((o,i)=>{o.material.dispose();o.material=originals[i];textures[i].dispose()})}
 tick(0)
 return {tick,part,act,prompt,sleeve,dispose,platter,arm,knob,base,
  snapshot:()=>({angle:platter.rotation.y,lift:arm.rotation.z,yaw:arm.rotation.y,knob:knob.rotation.y,applied,artistCover,labelVersion:textures[0].version,sleeveVersion:textures[1].version})}
}
