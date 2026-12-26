/** Persistent solver state at a completed command-buffer boundary. Resources are never serialized as JS objects. */
export interface DetailMeta {
  origin:[number,number]; target:[number,number]; frame:number; fresher:boolean;
}
export type BrushKind = 'dig'|'pour'|'smooth'|'press'|'groove'|'rill';
export interface ToolMeta {
  frame:number; strokes:{mode:BrushKind;x:number;z:number;seed:number;frame:number}[];
}
export interface SandMeta {
  frame:number;heightFlip:boolean;stateFlip:boolean;groundFlip:boolean;wake:boolean;settling:boolean;
  seaLevel:number;filmTime:number;transport:number;scour:number;levelling:number;recovery:number;
  tools:ToolMeta;
}
export interface WaterMeta {
  frame:number;time:number;seaLevel:number;swellGain:number;foamGain:number;foamLife:number;
  manning:number;calm:number;rim:number;seepGain:number;steps:number;deepest:number;fastest:number;
  driftMix:number;driftClock:number;taken:number;added:number;poured:number;drawn:number;flooded:number;
  measured:number;measuredFrame:number;ledgerLast:number[];pourRise:number[];
}
export interface GpuSnapshotMeta {schema:'r188-gpu-v1';sand:SandMeta;water:WaterMeta;detail:DetailMeta;ramp:number}
