import {tr,onLanguageChange} from '../ui/locale.ts';
// Optional, source-derived Tidewater minimap markers. No new key, 3D object, renderer or world save writes.
import {compassBasis,marker,points} from './compass.mjs';
const IDs=['home','dock','boat'],labels=()=>({home:tr("家","Home"),dock:tr("码头","Pier"),boat:tr("船","Boat")});
const glyph={home:'◆',dock:'■',boat:'●'};
const colors={home:'#ffdc88',dock:'#88e0de',boat:'#f1e8df'};
const html=(tag,css,txt='')=>{const e=document.createElement(tag);e.style.cssText=css;e.textContent=txt;return e};
export class Navigation{
 constructor(app){
  this.app=app;this.enabled=false;this.checked={home:true,dock:true,boat:true};this.wait=0;
  this.box=html('aside','position:fixed;right:22px;bottom:30px;width:108px;height:108px;display:none;pointer-events:none;z-index:6;background:rgba(14,38,44,.82);color:white;border:1px solid #b4cfcc72;border-radius:50%;font:10px system-ui;text-align:center;box-shadow:inset 0 0 20px #0512159a');this.box.setAttribute('aria-label',tr("海岛导航","Island navigation"));document.body.append(this.box);
  this.box.append(html('b','position:absolute;top:43%;left:43%;width:14%;height:16%;color:#fff;line-height:17px','▲'));
  this.caption=html('small','position:absolute;top:100%;left:0;width:100%;white-space:nowrap;color:white;text-shadow:0 1px 2px #102a32');this.box.append(this.caption);
  this.legend=html('div','position:absolute;bottom:10px;right:118px;background:rgba(14,38,44,.83);width:max-content;border-radius:7px;padding:5px 8px;text-align:left;line-height:1.5');this.box.append(this.legend);this.lines={};
  this.north=html('span','position:absolute;left:50%;top:50%;color:#ffe2ab;font-weight:700','N');this.box.append(this.north);
  this.markers={};for(const id of IDs){const c=html('span','position:absolute;left:50%;top:50%;color:'+colors[id]+';white-space:nowrap;text-shadow:0 1px 3px black;font-weight:700');this.markers[id]=c;this.box.append(c);this.lines[id]=html('div','color:'+colors[id]);this.legend.append(this.lines[id])}
  onLanguageChange(()=>{this.box.setAttribute("aria-label",tr("海岛导航","Island navigation"));this.wait=0;this.update(1);});
 }
 choices(panel){
  const area=html('fieldset','border:1px solid #43808a80;display:flex;gap:12px;flex-wrap:wrap;padding:9px 12px;border-radius:8px');area.append(html('legend','color:#b5d6d1',tr("导航（可选）","Navigation (optional)")));
  const box=(s,value,fn)=>{const label=html('label','display:inline-flex;gap:5px;align-items:center;cursor:pointer');const chk=document.createElement('input');chk.type='checkbox';chk.checked=value;chk.addEventListener('change',()=>fn(chk.checked));label.append(chk,document.createTextNode(s));area.append(label);return chk};
  const all=box(tr("显示指南针","Show compass"),this.enabled,on=>{this.enabled=on;this.wait=0;for(const c of choices)c.disabled=!on;this.update(1)});
  const choices=IDs.map(id=>box(labels()[id],this.checked[id],on=>{this.checked[id]=on;this.wait=0;}));for(const c of choices)c.disabled=!all.checked;panel.append(area);
 }
 update(dt){
  const a=this.app,f=a.fishing;
  const active=this.enabled&&!!a.controls&&a.controls.enabled&&!a.controls.paused&&!f?.journalOpen&&!a.photoMode?.active&&!a.insideRoom()&&!a.inputBlocked();
  const display=active?'block':'none';if(this.box.style.display!==display)this.box.style.display=display;
  if(!active)return;
  this.wait-=dt;if(this.wait>0)return;this.wait=.1;
  const c=a.view.camera,b=compassBasis(c.matrixWorld.elements),pos=c.position,ps=points(a.world.scene.authored?.layout,a.boat);
  this.caption.textContent=Math.round(b.heading)%360+'°';const put=(el,h,size)=>{el.style.transform='translate(calc(-50% + '+(h.sx*size).toFixed(1)+'px),calc(-50% + '+(h.sy*size).toFixed(1)+'px))'};
  put(this.north,marker(b,pos,{x:pos.x,z:pos.z-1000}),45);
  for(const id of IDs){const e=this.markers[id],v=marker(b,pos,ps[id],a.boat?.mode==='helm'?115:45),on=this.checked[id]&&v&&!(id==='boat'&&['helm','deck'].includes(a.boat?.mode));
    const line=this.lines[id];line.style.display=e.style.display=on?'':'none';if(!on)continue;put(e,v,36);e.textContent=glyph[id];e.title=labels()[id]+' '+Math.round(v.metres)+' m';line.textContent=glyph[id]+' '+e.title;}
 }
}

