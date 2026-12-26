import type {KernelGroup} from '../gpu/kernel.ts';
interface Loan{Q:GPUBuffer;A:GPUBuffer;target:GPUBuffer}
export class ProbeSlotPool{constructor(device:GPUDevice);readonly metrics:Record<string,number>;take(n:number):Loan; group(s:Loan,refs:unknown[],create:()=>KernelGroup):KernelGroup;release(s:Loan):void;}