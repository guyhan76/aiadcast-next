import type {ManualAxis,ManualPoint,ManualBox,manualPlan} from './manual-dimensions.ts';
export type DimensionLandmarks={located:boolean;clean:boolean;outline:ManualPoint[];edges:{axis:ManualAxis;start:ManualPoint;end:ManualPoint}[];protectedText:ManualBox[];inset:ManualBox|null};
export function validLandmarks(value:unknown,axes:readonly ManualAxis[]):value is DimensionLandmarks;
export function pointInOutline(p:ManualPoint,outline:ManualPoint[],tolerance?:number):boolean;
export function projectedArrow(start:ManualPoint,end:ManualPoint,offset:number,width:number,height:number):{start:ManualPoint;end:ManualPoint;a:ManualPoint;b:ManualPoint;gap:number};
export function landmarkCrop(outline:ManualPoint[]):ManualBox;
export function safeInset(landmarks:DimensionLandmarks):boolean;
export function safeLandmarkPlan(landmarks:DimensionLandmarks,plan:ReturnType<typeof manualPlan>):boolean;
