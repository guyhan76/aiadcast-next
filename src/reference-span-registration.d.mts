import type {ManualPoint,ManualAxis} from './manual-dimensions.ts';
export type GrayRaster={w:number;h:number;p:Uint8Array|Uint8ClampedArray};
export type ReferenceMatch={outline:ManualPoint[];edges:{axis:ManualAxis;start:ManualPoint;end:ManualPoint}[];score:number};
export function approvedReference(hash:string,specType:string,values:string[],ratio:number):boolean;
export function registerApprovedReference(input:{source:GrayRaster;coarseSource:GrayRaster;target:GrayRaster;coarseTarget:GrayRaster}):ReferenceMatch|null;

export function refineRegisteredSpans(target:GrayRaster,match:ReferenceMatch):ReferenceMatch;
