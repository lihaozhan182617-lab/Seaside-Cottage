import {tr,onLanguageChange} from '../ui/locale.ts';
/** Original R188 34 action/light contract, independent of DOM input loop, collision, GPU and clock. */
import { Color,SRGBColorSpace } from 'three/webgpu';
export const LIGHT_GROUPS=['window','ceiling','bed','desk'] as const;
export type LightGroup=typeof LIGHT_GROUPS[number];
export type GroupRef=LightGroup|0|1|2|3;
export const DEFAULT_KELVIN=[6500,3200,2700,4200] as const;
const NAMES=()=>[tr("窗光","Window light"),tr("顶灯","Ceiling light"),tr("床头灯","Bedside lamp"),tr("台灯","Desk lamp")];
const cap=(x:number,l:number,h:number)=>Math.min(h,Math.max(l,x));
const slot=(v:GroupRef)=>{const i=typeof v==='number'?v:LIGHT_GROUPS.indexOf(v);if(!Number.isInteger(i)||i<0||i>3)throw Error('Unknown R188 original light group: '+v);return i;};
/** Original 34 cinematic.js Kelvin function, unchanged channel formula + actual Three sRGB->linear. */
export function originalKelvin(k:number):[number,number,number]{
 if(!Number.isFinite(k))throw Error('Nonfinite light Kelvin');
 k=cap(k,2200,8500);const t=k/100;
 const r=t<=66?255:329.698727446*Math.pow(t-60,-.1332047592),g=t<=66?99.4708025861*Math.log(t)-161.1195681661:288.1221695283*Math.pow(t-60,-.0755148492),b=t>=66?255:t<=19?0:138.5177312231*Math.log(t-10)-305.0447927307;
 return new Color().setRGB(cap(r,0,255)/255,cap(g,0,255)/255,cap(b,0,255)/255,SRGBColorSpace).toArray() as [number,number,number];
}
export interface LightMixSnapshot{
 weights:number[];kelvin:number[];rgbMultipliers:number[][];
 windowDirect:{weight:number;rgbMultiplier:number[]};
}
/** Relative color ratio preserves the already accepted Stage06 default illumination precisely.
 * Real brightness / color adjusts source radiance, not screen exposure. Local fixture phase is separate.
 */
export class RoomLightMix07{
 private weights=[1,1,1,1];
 private temperatures:number[]=Array.from(DEFAULT_KELVIN);
 private listeners=new Set<(v:LightMixSnapshot)=>void>();
 private ref=DEFAULT_KELVIN.map(originalKelvin);
 private cachedRatios:number[][]|null=null;
 private ratios(){
  return this.cachedRatios??=this.temperatures.map((k,i)=>k===DEFAULT_KELVIN[i]?[1,1,1]:originalKelvin(k).map((x,c)=>x/Math.max(this.ref[i][c],.0001)));
 }
 snapshot():LightMixSnapshot{
  const ratios=this.ratios(); // still give callers their own arrays
  return {weights:this.weights.slice(),kelvin:this.temperatures.slice(),rgbMultipliers:ratios.map(r=>r.slice()),windowDirect:{weight:this.weights[0],rgbMultiplier:ratios[0].slice()}};
 }
 windowDirect(){return{weight:this.weights[0],rgbMultiplier:this.ratios()[0].slice()};}
 /** Each group has original brightness slider 0..1.6, increments .05. */
 setWeight(g:GroupRef,v:number){
  if(!Number.isFinite(v))throw Error('Invalid light brightness');
  const i=slot(g),next=Math.round(cap(v,0,1.6)*20)/20;if(this.weights[i]!==next){this.weights[i]=next;this.publish();}return this.snapshot();
 }
 /** Original independent CCT slider 2200..8500 K, 100 K steps. */
 setTemperature(g:GroupRef,v:number){
  if(!Number.isFinite(v))throw Error('Invalid light color temperature');
  const i=slot(g),next=Math.round(cap(v,2200,8500)/100)*100;if(this.temperatures[i]!==next){this.temperatures[i]=next;this.cachedRatios=null;this.publish();}return this.snapshot();
 }
 reset(){this.weights=[1,1,1,1];this.temperatures=Array.from(DEFAULT_KELVIN);this.cachedRatios=null;this.publish();return this.snapshot();}
 subscribe(fn:(v:LightMixSnapshot)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 private publish(){const s=this.snapshot();for(const f of this.listeners)f(s);}
}
/** Actual visible light controls; no document-level keyboard/pointer handlers, no second update loop.
 * The host decides when the panel opens and pauses only the appropriate gameplay controls.
 */
export function mountRoomLightControls(host:HTMLElement,controller:RoomLightMix07,{onOpenChange}:{onOpenChange?:(shown:boolean)=>void}={}){
 const el=document.createElement('section');el.id='room07-light-controls';el.hidden=true;el.tabIndex=-1;el.setAttribute('role','dialog');el.setAttribute('aria-label',tr("室内原有灯光控制","Room lighting controls"));
 Object.assign(el.style,{position:'absolute',left:'12%',top:'13%',maxWidth:'min(560px, 85vw)',width:'min(520px, 82vw)',zIndex:'20',padding:'16px',border:'1px solid #ffffff45',borderRadius:'12px',background:'rgba(20,32,37,.94)',color:'#f5f1e8',font:'14px system-ui',boxShadow:'0 8px 36px #0004',overflow:'auto',maxHeight:'73vh'});
 const title=document.createElement('h3');title.textContent=tr("房间光线","Room lighting");el.append(title);
 const hint=document.createElement('p');hint.textContent=tr("四组原有光线独立控制。开关状态、真实百叶遮挡和户外共享阳光不变。","Adjust the four original light groups independently. Switch states, physical blinds and shared outdoor sunlight remain unchanged.");hint.style.cssText='opacity:.82;font-size:13px';el.append(hint);
 const languageRows:(()=>void)[]=[];
 const controls: {weight:HTMLInputElement;temp:HTMLInputElement;wVal:HTMLElement;tVal:HTMLElement}[]=[];
 for(let i=0;i<4;i++){
  const row=document.createElement('div');row.dataset.group=LIGHT_GROUPS[i];row.style.cssText='display:grid;grid-template-columns:74px 1fr;gap:8px;border-top:1px solid #ffffff20;padding:9px 0;align-items:center';
  const name=document.createElement('strong');name.textContent=NAMES()[i];row.append(name);languageRows.push(()=>{name.textContent=NAMES()[i]});
  const stack=document.createElement('div');stack.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:12px';
  function slider(kind:string,caption:()=>string,min:string,max:string,step:string){const label=document.createElement('label');label.style.display='grid';const span=document.createElement('span');span.textContent=caption();span.style.fontSize='12px';const val=document.createElement('b');val.style.color='#f1d8a0';span.append(' ',val);const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.step=step;input.dataset[kind]=LIGHT_GROUPS[i];input.setAttribute('aria-label',NAMES()[i]+tr(""," ")+caption());languageRows.push(()=>{if(span.firstChild)span.firstChild.textContent=caption();input.setAttribute('aria-label',NAMES()[i]+tr(""," ")+caption());});label.append(span,input);stack.append(label);return{input,val};}
  const w=slider('roomWeight',()=> tr("亮度","Brightness"),'0','1.6','.05'),t=slider('roomTemp',()=> tr("色温","Colour temperature"),'2200','8500','100');
  w.input.addEventListener('input',()=>controller.setWeight(i as GroupRef,Number(w.input.value)));t.input.addEventListener('input',()=>controller.setTemperature(i as GroupRef,Number(t.input.value)));
  controls.push({weight:w.input,temp:t.input,wVal:w.val,tVal:t.val});row.append(stack);el.append(row);
 }
 const buttons=document.createElement('div');buttons.style.cssText='display:flex;justify-content:flex-end;gap:12px;margin-top:10px';const reset=document.createElement('button'),close=document.createElement('button');reset.type=close.type='button';reset.textContent=tr("恢复默认","Reset defaults");close.textContent=tr("完成","Done");reset.id='room07-light-reset';close.id='room07-light-close';
 reset.onclick=()=>controller.reset();close.onclick=()=>show(false);buttons.append(reset,close);el.append(buttons);host.append(el);
 const sync=(s:LightMixSnapshot)=>controls.forEach((c,i)=>{c.weight.value=String(s.weights[i]);c.temp.value=String(s.kelvin[i]);c.wVal.textContent=Math.round(s.weights[i]*100)+'%';c.tVal.textContent=s.kelvin[i]+' K';});
 const un=controller.subscribe(sync);sync(controller.snapshot());
 const unLanguage=onLanguageChange(()=>{el.setAttribute("aria-label",tr("室内原有灯光控制","Room lighting controls"));title.textContent=tr("房间光线","Room lighting");hint.textContent=tr("四组原有光线独立控制。开关状态、真实百叶遮挡和户外共享阳光不变。","Adjust the four original light groups independently. Switch states, physical blinds and shared outdoor sunlight remain unchanged.");reset.textContent=tr("恢复默认","Reset defaults");close.textContent=tr("完成","Done");languageRows.forEach(f=>f());});
 function show(open=true){if(el.hidden===!open)return;el.hidden=!open;onOpenChange?.(open);if(open)controls[0].weight.focus({preventScroll:true});}
 el.addEventListener('keydown',e=>{e.stopPropagation();if(e.code==='Escape'){e.preventDefault();show(false);}});
 return {element:el,show,toggle:()=>show(Boolean(el.hidden)),get isOpen(){return !el.hidden;},dispose(){if(!el.hidden)show(false);unLanguage();un();el.remove();}};
}
/** Mathematically stores the original event order and expected interaction. The 23 legacy QA
 * events are not 23 separate unique action IDs; Door is its own additional physical event pair.
 */
export const ORIGINAL_MARKER_COUNTS={Blind:34,Record:9,CeilingLamp:3,Chair:2,MysterySeat:2,Door:1,BedLamp:1,TaskLamp:1,Monitor:1,Drawer1:1,Drawer2:1,Drawer3:1,Drawer4:1} as const;
export const ORIGINAL_MOUSE_IDS=['Mouse27_Left','Mouse27_Right','Mouse27_Wheel','Mouse27_Thumb0','Mouse27_Thumb1'] as const;
export const ORIGINAL_ACTIONS_23=[
 ...Array.from({length:4},(_,i)=>{const y=.955+Math.floor(i/2)*.79,h=i%2?.55:.21,id='Drawer'+(i+1);return [
  {id,key:'e',target:id,expected:true,eye:[1.28,1.56,-y],aim:[.4495,h,-y],effect:'drawer +.285m / carrier +.1425m'},
  {id,key:'e',target:id,expected:false,eye:[1.28,1.56,-y],aim:[.7345,h,-y],effect:'drawer/carrier restore'}
 ]}).flat(),
 {id:'Chair',key:'e',target:'Chair',expected:true,eye:[1.32,1.56,-2.04],aim:[1.24,.72,-2.94],effect:'seat +90deg'},
 {id:'Chair',key:'q',target:'Roll',expected:true,eye:[1.32,1.56,-2.04],aim:[1.04,.48,-2.94],effect:'base +.082m X +.19m Z / 5 rolling axes'},
 {id:'Blind',key:'q',target:'Tilt',expected:true,eye:[1.56,1.56,-2.21],aim:[1.6,1.63,-4.2],effect:'26 slats tilt 1.54rad'},
 {id:'Blind',key:'e',target:'Blind',expected:true,eye:[1.56,1.56,-2.21],aim:[1.6,1.63,-4.2],effect:'lift 1.215m / tape shorten'},
 {id:'Blind',key:'e',target:'Blind',expected:false,eye:[1.56,1.56,-2.21],aim:[1.6,1.63,-4.2],effect:'lower slats and rail'},
 {id:'TaskLamp',key:'e',target:'TaskLamp',expected:true,eye:[1.45,1.56,-2.08],aim:[.243,1.01,-2.366],effect:'desk point light and emitter on'},
 {id:'BedLamp',key:'e',target:'BedLamp',expected:false,eye:[1.54,1.56,-2.69],aim:[1.45,.73,-3.95],effect:'bed light/emitter off'},
 {id:'CeilingLamp',key:'e',target:'CeilingLamp',expected:false,eye:[1.3,1.56,-.98],aim:[1.59,1.29,0],effect:'wall rocker and light off'},
 {id:'CeilingLamp',key:'e',target:'CeilingLamp',expected:true,eye:[1.3,1.56,-.98],aim:[1.6,2.55,-2.1],effect:'ceiling emitter/light on'},
 {id:'Monitor',key:'e',target:'Monitor',expected:false,eye:[1.513,1.56,-2.94],aim:[.36,1.28,-2.94],effect:'real LCD emission zero'},
 {id:'Monitor',key:'e',target:'Monitor',expected:true,eye:[1.513,1.56,-2.94],aim:[.36,1.28,-2.94],effect:'real LCD emission restored'},
 {id:'Record',key:'e',target:'Record',expected:true,eye:[1.05,1.56,-1.37],aim:[.231,.93,-1.7],effect:'platter 3.49066rad/s & arm engage'},
 {id:'Record',key:'e',target:'Record',expected:false,eye:[1.05,1.56,-1.37],aim:[.231,.93,-1.7],effect:'arm return .66rad / platter stops'},
 {id:'MysterySeat',key:'e',target:'MysterySeat',expected:true,eye:[1.25,1.56,-.53],aim:[1.81,.37,-1.45],effect:'star visible .55m & face camera'},
 {id:'MysterySeat',key:'e',target:'MysterySeat',expected:false,eye:[1.25,1.56,-.53],aim:[1.81,.37,-1.45],effect:'star hidden .19m'}
] as const;
export const ORIGINAL_DOOR_ACTIONS=[
 {id:'Door',target:'Door',key:'e',expected:true,eye:[1.29,1.56,-.48],aim:[.935,1.13,0],effect:'outward hinge -90deg'},
 {id:'Door',target:'Door',key:'e',expected:false,eye:[1.29,1.56,-.48],aim:[.935,1.13,0],effect:'closed hinge 0deg'}
] as const;
