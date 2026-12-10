import type {ManualAxis,ManualPoint} from './manual-dimensions.ts';
export type AxisSpan={axis:ManualAxis;start:ManualPoint;end:ManualPoint};
export function preservesAxisSpan(original:AxisSpan|undefined,adjusted:AxisSpan):boolean;
export function normalizeAxisMeasurements(raw:unknown,specType:string):{axis:ManualAxis;value:string;unit:'mm'}[];
export function markedSpans(edges:AxisSpan[]):(AxisSpan&{id:'A'|'B'|'C'})[];
export function validAxisAssignments(raw:unknown,specType:string):boolean;
export function matchesIndependentAxes(edges:AxisSpan[],audit:unknown,specType:string):boolean;
