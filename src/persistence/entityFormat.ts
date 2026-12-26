import {tr} from '../ui/locale.ts';
/** Stage 15: local bounded codecs; no file names or engine handles in snapshots. */
import type { Vec3 } from '../app/contracts.ts';
import type { Body } from '../render/BodyPool.ts';
export type V3 = [number,number,number];
export type Q4 = [number,number,number,number];
export const xyz = (v:Vec3):V3=>[v.x,v.y,v.z];
export const v3 = (a:ArrayLike<number>):Vec3=>({x:a[0],y:a[1],z:a[2]});
export const bodyKeys = new WeakMap<Body,string>();
export function ensure(ok:unknown,why:string):asserts ok { if(!ok)throw Error(tr("世界存档：","World save: ")+why) }
export function num(v:unknown,lo=-1e8,hi=1e8):v is number{return typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi}
export const uint=(v:unknown,hi=0xffffffff):v is number=>num(v,0,hi)&&Number.isSafeInteger(v);
export function tuple(v:unknown,len:number,lo=-1e8,hi=1e8):v is number[]{return Array.isArray(v)&&v.length===len&&v.every(x=>num(x,lo,hi))}
export const quat=(q:unknown)=>tuple(q,4,-1.001,1.001)&&Math.abs(Math.hypot(...q)-1)<.001;
export function keys(o:unknown,list:string):o is Record<string,any>{if(!o||typeof o!=='object'||Array.isArray(o))return false;const ks=list.split(' ');return Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))}
export function clipClock(o:unknown){return num(o,0,1e10)}
export const near=(a:number,b:number,e=1e-5)=>Math.abs(a-b)<=e*Math.max(1,Math.abs(a),Math.abs(b));
