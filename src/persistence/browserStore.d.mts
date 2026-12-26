import type { WorldStorage } from './worldStorage'
export interface BrowserWorldStore extends WorldStorage {}
export class BrowserWorldStore {
 constructor(options?:{layout?:(q:string)=>import('../../studio-host/world-layout.mjs').WorldLayout;name?:string})
 dispose():Promise<void>
}

