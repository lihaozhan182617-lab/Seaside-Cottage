/** R188 independent 17U4 material experiment. The loaded maps are official-baked visual swatches only.
 * No sand physics, geometry, user save, settings, network service or media changes. */
import { ClampToEdgeWrapping, NearestFilter, NoColorSpace, SRGBColorSpace, TextureLoader, Vector3, type Texture } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { tr, onLanguageChange } from '../../ui/locale.ts';
export type MatsynthTrialSurface = {albedo:Texture; normalRough:Texture; meanLinear:Vector3; mix:ReturnType<typeof uniform>};
export type MatsynthTrialMaps = {rock:MatsynthTrialSurface; sand:MatsynthTrialSurface};
const mix=uniform(0);
const base='./assets/matsynth-trial/';
const commit='43de6b6ff9ce85756360b4a750c2d28e41ec39f0';
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
let ready: MatsynthTrialMaps|null=null, failure:string|null=null, loading:Promise<void>|null=null;
let button:HTMLButtonElement|null=null, buttonEnabled=false, roomPanel=false;
export const getMatsynthTrial=()=>ready;
function syncButton(){if(!button)return;button.hidden=!buttonEnabled||!!document.pointerLockElement||roomPanel;button.disabled=!ready;const b=ready&&mix.value===1;button.textContent=b?tr('材质试验 B · Matsynth','Material trial B · Matsynth'):tr('材质试验 A · 原始','Material trial A · Original');button.setAttribute('aria-label',tr('切换局部材质试验','Toggle local material trial'));button.setAttribute('aria-pressed',String(!!b));button.title=ready?tr('单击切换真实官方材质的局部 A/B。默认原始。','Click to toggle the local A/B trial of verified official materials. Original is default.'):tr('官方材质资源尚未核验加载。保留原始材质。','Official material assets are not ready. The original material is retained.');}
export function setMatsynthRoomPanel(open:boolean){roomPanel=open===true;syncButton()}
export function setMatsynthTrial(value:boolean){mix.value=ready&&value===true?1:0;syncButton();return mix.value===1;}
export function matsynthTrialStatus(){return{available:!!ready,enabled:mix.value===1,sourceCommit:commit,failure,areaOnly:true,stored:false};}
export function installMatsynthControls(visible:boolean,onChange:()=>void){
 buttonEnabled=visible;
 const test={status:matsynthTrialStatus,set:(on:boolean)=>{const old=mix.value;const enabled=setMatsynthTrial(on);if(old!==mix.value)onChange();return enabled;}};
 // Independent opt-in trial only; exposes the A/B scalar, not data, credentials or filesystem.
 (window as Window&{__matsynthTrial?:typeof test}).__matsynthTrial=test;
 if(visible&&ready&&!button){button=document.createElement('button');button.type='button';button.id='matsynth-trial-toggle';Object.assign(button.style,{position:'fixed',left:'16px',bottom:'14px',zIndex:'30',padding:'8px 12px',border:'1px solid #9da79a',borderRadius:'6px',background:'#25322ce8',color:'#f0f4e8',font:'13px system-ui,sans-serif',cursor:'pointer'});button.addEventListener('pointerdown',e=>e.stopPropagation());button.addEventListener('click',e=>{e.stopPropagation();test.set(mix.value!==1)});document.body.append(button);document.addEventListener('pointerlockchange',syncButton);onLanguageChange(syncButton);syncButton();}
}
function valid(v:any,span:number){return v&&v.width===512&&v.height===512&&v.spanM===span&&Array.isArray(v.meanLinear)&&v.meanLinear.length===3&&v.meanLinear.every((x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>=0.003&&x<=0.92)&&hex(v.albedoSHA256)&&hex(v.normalRoughSHA256);}
async function readMap(file:string,albedo:boolean){const route=base+file;const t=await new TextureLoader().loadAsync(route);if(t.image?.width!==512||t.image?.height!==512){t.dispose();throw Error('Matsynth swatch has unexpected dimensions')};t.colorSpace=albedo?SRGBColorSpace:NoColorSpace;t.flipY=false;t.wrapS=t.wrapT=ClampToEdgeWrapping;/* Bare WGSL texture bindings in r188: these metadata filters suppress unused implicit samplers only. The raw shaders explicitly sample with the original mapSmp/detailSmp, retaining actual linear/trilinear mips. */t.magFilter=NearestFilter;t.minFilter=NearestFilter;t.generateMipmaps=true;t.anisotropy=1;t.needsUpdate=true;return t;}
export function prepareMatsynthTrial(){if(loading)return loading;loading=(async()=>{
 const held:Texture[]=[];try{const res=await fetch(base+'metadata.json',{cache:'no-cache',credentials:'same-origin',redirect:'error'});if(!res.ok||new URL(res.url).origin!==location.origin)throw Error('Missing local verified metadata');const m=await res.json();if(m.schema!=='r188-matsynth-trial-v1'||m.upstreamCommit!==commit||!hex(m.sourceReportSHA256)||!valid(m.rock,.25)||!valid(m.sand,.4))throw Error('Invalid official map metadata');
 const load=async(n:string,a:boolean)=>{const t=await readMap(n,a);held.push(t);return t;};
 // Sequential load so a partial failure cannot leak an unresolved texture. No network host is present.
 const ra=await load('rock_albedo.png',true),rn=await load('rock_normal_rough.png',false),sa=await load('sand_albedo.png',true),sn=await load('sand_normal_rough.png',false);
 ready={rock:{albedo:ra,normalRough:rn,meanLinear:new Vector3(...m.rock.meanLinear as [number,number,number]),mix},sand:{albedo:sa,normalRough:sn,meanLinear:new Vector3(...m.sand.meanLinear as [number,number,number]),mix}};
 }catch(e){for(const t of held)t.dispose();ready=null;mix.value=0;failure=e instanceof Error?e.message:'Matsynth trial unavailable';console.warn('[matsynth-trial] 原材质保留:',failure)}
})();return loading;}