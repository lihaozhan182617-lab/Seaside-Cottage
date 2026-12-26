export type Quality='low'|'medium'|'high'|'ultra';
export interface LayoutPart {id:string;offset:number;bytes:number;format:'r32float'|'rg32float'|'rgba16float'|'rgba32float'|'buffer';width?:number;height?:number;mip?:number}
export interface WorldLayout {bytes:number;parts:LayoutPart[]}
export type Meta={schema:string;worldKey:string;scene:'island';quality:Quality;time:number;gpu:any;game:any};
export const CHUNK:number,MAX:number,SCHEMA:string,WORLD_KEY:string,BPP:Record<string,number>,GRID:Record<Quality,number[]>,SLOT_IDS:string[],MAX_MANIFEST:number,HEX:RegExp;
export function makeLayout(quality:string):WorldLayout;
export function validateSlot(slot:string):string;
export function validateMeta(m:unknown,key?:string):Meta;
export function range(p:LayoutPart,offset:number,requested?:number):number;
export function validId(id:unknown):boolean;

