import {tr,onLanguageChange} from '../ui/locale.ts';
import type { WorldSession } from './WorldSession.ts';
import {ready as safeToPause} from './gameplay.ts';
const node=<K extends keyof HTMLElementTagNameMap>(tag:K,text='')=>{const x=document.createElement(tag);x.textContent=text;return x};
const M=1024*1024;
export function mountWorldMenu(world:WorldSession){
 const root=node('dialog');root.id='r188-world-menu';root.setAttribute('aria-label',tr("海岛存档","Island saves"));
 const css=node('style');css.textContent=`
 #r188-world-menu{box-sizing:border-box;width:min(450px,90vw);max-height:85vh;overflow:auto;color:#f4eedf;background:#192a2c;border:1px solid #789292;border-radius:12px;padding:20px 22px;box-shadow:0 18px 80px #101517aa;font:14px/1.55 system-ui,sans-serif}
 #r188-world-menu::backdrop{background:#13202788}#r188-world-menu h2{margin:0 0 4px;font-size:21px}#r188-world-menu small{color:#bfd1ce}
 #r188-world-menu section{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:13px 0}#r188-world-menu select,#r188-world-menu button{border-radius:5px;background:#2f4648;color:#f5f0e5;border:1px solid #668080;padding:8px 12px;font:inherit}
 #r188-world-menu select{width:100%;margin:7px 0}#r188-world-menu button{cursor:pointer}#r188-world-menu button:disabled{opacity:.48;cursor:not-allowed}
 #r188-world-menu button:focus-visible,#r188-world-menu select:focus-visible{outline:2px solid #e1bd84;outline-offset:2px}
 #r188-world-menu [data-role=status]{min-height:2.5em;margin:6px 0;overflow-wrap:anywhere}#r188-world-menu progress{width:100%}
 `;document.head.append(css);
 const title=node('h2',tr("海岛存档","Island saves")),hint=node('small',tr("保存真实海水、足迹、物件、房间和船。图鉴单独累计，读档不会播放音乐。","Save real seawater, footprints, objects, room and boat. The field guide is cumulative; loading does not play music."));
 const sel=node('select');sel.setAttribute('aria-label',tr("存档槽","Save slot"));['1','2','3'].forEach(s=>{const o=node('option',tr("存档 ","Slot ")+s);o.value=s;sel.append(o)});
 const status=node('div'),bar=node('progress'),row=node('section'),row2=node('section'),slotInfo=node('small');bar.hidden=true;status.setAttribute('role','status');status.dataset.role='status';status.setAttribute('aria-live','polite');
 root.append(title,hint,sel,slotInfo,row,bar,status,row2);document.body.append(root);
 let info:any=null,refreshID=0,armed='',until=0;
 const actions:HTMLButtonElement[]=[];
 const languageButtons:{button:HTMLButtonElement;label:()=>string}[]=[];
 let statusRender=()=>'';let slotError:string|null=null;
 const setStatus=(f:()=>string)=>{statusRender=f;status.textContent=f()};
 function button(parent:HTMLElement,id:string,label:()=>string,fn:()=>void){const b=node('button',label());languageButtons.push({button:b,label});b.type='button';b.dataset.action=id;parent.append(b);b.addEventListener('click',fn);return b}
 function confirmAction(id:string,text:()=>string){if(armed===id&&performance.now()<until){armed='';return true}armed=id;until=performance.now()+12000;setStatus(()=>text()+tr(" 再按一次确认。"," Press again to confirm."));return false}
 function busy(on:boolean){sel.disabled=on;actions.forEach(b=>b.disabled=on);cancel.disabled=!on;close.disabled=on||world.compromised;bar.hidden=!on}
 function renderSlotInfo(){const v=info;if(slotError){slotInfo.textContent=tr("读取存档目录失败：","Could not read save list: ")+slotError;return;}slotInfo.textContent=v?(v.available?tr("已有存档 · ","Save available · ")+v.quality+' · '+new Date(v.committedAt??0).toLocaleString()+(v.invalid?tr(" · 有损坏备份"," · Damaged backup exists"):''):v.invalid?tr("存档损坏，原文件已保留","Save damaged; original file preserved"):tr("空存档","Empty slot")) : '';}
 async function refresh(){const id=++refreshID;try{const v=await world.list(sel.value);if(id!==refreshID)return;info=v;
  slotError=null;renderSlotInfo();

  if(!world.busy){load.disabled=!v.available;exp.disabled=!v.available}
 }catch(e){if(id===refreshID){info=null;slotError=String(e);renderSlotInfo();load.disabled=exp.disabled=true}}}
 async function task(name:()=>string,fn:()=>Promise<any>){if(world.busy)return;armed='';busy(true);bar.removeAttribute('value');setStatus(()=>name()+tr("中…"," in progress…"));
  try{const r=await fn();setStatus(()=>name()+tr("完成。"," complete.")+(r.warning?' '+r.warning:''))}
  catch(e){setStatus(()=>(e instanceof Error&&e.name==='AbortError')?tr("已取消。","Cancelled."):(e instanceof Error?e.message:String(e)))}
  finally{busy(false);await refresh()}
 }
 const save=button(row,'save',()=>tr("保存到此槽","Save to this slot"),()=>{if((info?.available||info?.invalid)&&!confirmAction('save',()=>tr("将更新此槽，上一代有效档仍保留。","This updates the slot; the previous valid save remains.")))return;void task(()=>tr("保存","Save"),()=>world.save(sel.value))});
 const load=button(row,'load',()=>tr("载入此槽","Load this slot"),()=>{if(!confirmAction('load',()=>tr("当前未保存的改动会丢失。","Current unsaved changes will be lost.")))return;void task(()=>tr("载入","Load"),()=>world.load(sel.value))});
 const exp=button(row,'export',()=>tr("导出备份文件","Export backup"),async()=>{let h:any;try{const picker=(window as any).showSaveFilePicker;if(picker)h=await picker.call(window,{suggestedName:tr("R188-世界-","R188-world-")+sel.value+'.r188world',types:[{description:tr("海岛世界档","Island world save"),accept:{'application/octet-stream':['.r188world']}}]})}catch(e){if((e as any)?.name!=='AbortError')setStatus(()=>String(e));return}await task(()=>tr("导出","Export"),()=>world.exportFile(sel.value,h))});
 const file=node('input');file.type='file';file.accept='.r188world';file.hidden=true;root.append(file);
 const imp=button(row,'import',()=>tr("从备份文件导入","Import backup"),()=>{if((info?.available||info?.invalid)&&!confirmAction('import',()=>tr("导入将更新所选存档槽，不会立刻改动眼前的世界。","This updates the selected save slot without immediately changing the current world.")))return;file.click()});
 file.onchange=()=>{const f=file.files?.[0];if(f)void task(()=>tr("导入","Import"),()=>world.importFile(sel.value,f));file.value=''};
 actions.push(save,load,exp,imp);
 const cancel=button(row2,'cancel',()=>tr("取消进行中的操作","Cancel current operation"),()=>{world.cancel();setStatus(()=>tr("安全点会响应取消。正在提交或还原的数据不能中断。","Cancellation takes effect at a safe point. Committing or restoring data cannot be interrupted."))});
 const close=button(row2,'close',()=>tr("回到游戏（F6）","Back to game (F6)"),()=>{if(!world.busy&&!world.compromised)root.close()});
 cancel.disabled=true;
 function open(){if(root.open)return;
  if(!world.compromised){try{safeToPause(world.game)}catch(error){const n=node('div',error instanceof Error?error.message:String(error));n.setAttribute('role','status');n.style.cssText='position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:20;background:#1d3032;color:#fff3dc;padding:10px 18px;border-radius:8px;font:14px system-ui;pointer-events:none';document.body.append(n);setTimeout(()=>n.remove(),2800);return}}
  sel.disabled=false;armed='';setStatus(()=>'');root.showModal();world.setPanel(true);if(document.pointerLockElement)void document.exitPointerLock();sel.focus();void refresh()}
 root.addEventListener('cancel',e=>{if(world.busy||world.compromised)e.preventDefault()});root.addEventListener('close',()=>{world.setPanel(false);world.app.canvas.focus()});
 sel.addEventListener('change',()=>{info=null;armed='';setStatus(()=>'');void refresh()});
 const phases=():Record<string,string>=>({open:tr("校验存档目录","Validating save manifest"),save:tr("读取世界","Reading world"),verify:tr("校验数据","Validating data"),upload:tr("还原世界","Restoring world"),commit:tr("提交并复核","Committing and verifying"),export:tr("导出","Export"),import:tr("写入","Writing"), 'verify-file':tr("校验文件","Validating file")});
 let displayed=-1,lastPhase='';
 world.onProgress=p=>{if(!root.open)return;const pc=p.total?Math.floor(100*p.done/p.total):0;if(pc===displayed&&lastPhase===p.phase)return;displayed=pc;lastPhase=p.phase;bar.max=100;bar.value=pc;setStatus(()=>(phases()[p.phase]||p.phase)+' '+pc+'%'+(p.total>M?' · '+(p.done/M).toFixed(0)+' / '+(p.total/M).toFixed(0)+' MiB':''))};
 window.addEventListener('keydown',e=>{
  if(e.code!=='F6'||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.repeat||world.game.studio?.pc.active)return;
  e.preventDefault();e.stopImmediatePropagation();if(root.open){if(!world.busy&&!world.compromised)root.close()}else open();
 },true);
 // Also reachable from the ordinary real Pause menu. No permanent HUD overlay.
 function mountPauseLink(){const list=document.querySelector('.sw-pause__list');if(!list)return;let b=list.querySelector<HTMLButtonElement>('[data-r188-world-saves]');if(!b){b=node('button');b.dataset.r188WorldSaves='true';b.className='sw-pause__item';b.type='button';b.addEventListener('click',open);list.append(b);}b.textContent=tr("海岛存档  ·  F6","Island saves · F6");}
 mountPauseLink();
 onLanguageChange(()=>{mountPauseLink();queueMicrotask(mountPauseLink);});
 onLanguageChange(()=>{root.setAttribute('aria-label',tr('海岛存档','Island saves'));sel.setAttribute('aria-label',tr('存档槽','Save slot'));title.textContent=tr('海岛存档','Island saves');hint.textContent=tr('保存真实海水、足迹、物件、房间和船。图鉴单独累计，读档不会播放音乐。','Save real seawater, footprints, objects, room and boat. The field guide is cumulative; loading does not play music.');for(const o of sel.options)o.textContent=tr('存档 ','Slot ')+o.value;for(const v of languageButtons)v.button.textContent=v.label();renderSlotInfo();status.textContent=statusRender();});
 return open;
}
