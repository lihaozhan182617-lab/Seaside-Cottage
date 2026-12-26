import { BrowserWorldStore } from './browserStore.mjs'
import { CHUNK,SCHEMA,WORLD_KEY,BPP,makeLayout,validateMeta } from '../../studio-host/world-layout.mjs'
import type { WorldLayout,Meta } from '../../studio-host/world-layout.mjs'
export { CHUNK,SCHEMA,WORLD_KEY,BPP,makeLayout,validateMeta }
export type { WorldLayout,LayoutPart,Quality,Meta } from '../../studio-host/world-layout.mjs'

export interface SlotSummary {available:boolean;invalid:number;generation:number;quality:string|null;time:number|null;committedAt:string|null}
export interface StartWrite {id:string;layout:WorldLayout;warning:string|null}
export interface StartRead extends StartWrite {meta:Meta;generation:number}
export interface Saved {generation:number;bytes:number;committedAt:string}
export interface WorldStorage {
 list(slot:string):Promise<SlotSummary>
 begin(slot:string,meta:unknown):Promise<StartWrite>
 push(id:string,partId:string,partOffset:number,bytes:Uint8Array|ArrayBuffer):Promise<boolean>
 commit(id:string):Promise<Saved>
 abort(id:string):Promise<boolean>
 open(slot:string):Promise<StartRead>
 pull(id:string,partId:string,partOffset:number,requestedSize?:number):Promise<Uint8Array>
 close(id:string):Promise<boolean>
}
declare global {interface Window {islandWorld?:WorldStorage}}
const bridge=typeof window==='undefined'?undefined:window.islandWorld
const browser=bridge?null:new BrowserWorldStore()
export const storageBackend=bridge?'electron':'indexeddb'
export const worldStorage:WorldStorage=bridge||browser!
if(browser&&typeof window!=='undefined')window.addEventListener('pagehide',()=>{void browser.dispose().catch(()=>{})})

