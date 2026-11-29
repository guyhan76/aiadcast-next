import type {Project} from './model.ts';
import {dimensionAxes} from './product.ts';
import {freshManualPlacement,manualPlan,type ManualDimensionPlacement} from './manual-dimensions.ts';
import {matchesIndependentAxes} from './dimension-axis-binding.mjs';
import {validLandmarks,landmarkCrop,safeInset} from './dimension-landmarks.mjs';
export function proposeDimensionPlacement(project:Project,landmarks:unknown):ManualDimensionPlacement{
 const axes=dimensionAxes(project.productProfile);
 if(!validLandmarks(landmarks,axes)||!landmarks.located||!landmarks.clean)throw Error('DIMENSION_LANDMARKS_UNCERTAIN');
 if(project.dimensionAnnotation?.mode==='inset'&&!safeInset(landmarks))throw Error('DIMENSION_NO_SAFE_SPACE');
 const base:ManualDimensionPlacement={...freshManualPlacement(project),clearBase:true,confirmed:false,landmarks,
 ...(project.dimensionAnnotation?.mode==='inset'?{crop:landmarkCrop(landmarks.outline),inset:landmarks.inset!}:{})};
 for(const distance of [.025,.035,.045,.055,.07,.085]){
  for(let mask=0;mask<2**axes.length;mask++){
   const candidate:ManualDimensionPlacement={...base,axes:Object.fromEntries(axes.map((axis,i)=>{
    const edge=landmarks.edges.find(e=>e.axis===axis)!;
    return [axis,{start:edge.start,end:edge.end,offset:distance*((mask>>i)&1?-1:1)}];
   }))};
   try{manualPlan(project,candidate);return candidate;}catch{/* No approximate fallback. */}
  }
 }
 throw Error('DIMENSION_NO_SAFE_SPACE');
}
export function coordinatePreview(project:Project):Project {
 const m=project.dimensionAnnotation?.manual;
 if(!project.dimensionAnnotation?.coordinate||!m||m.confirmed)return project;
 return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:{...m,confirmed:true}}};
}
export type CoordinateDimensionEvidence={version:1;artifactHash:string;landmarks:unknown;axisAudit:unknown};
export function coordinateReview(project:Project){
 if(!project.dimensionAnnotation?.coordinate)return undefined;
 const m=project.dimensionAnnotation.manual;if(!m?.confirmed||!m.clearBase||!project.generated?.asset)throw Error('DIMENSION_PLACEMENT_REVIEW_REQUIRED');
 manualPlan(project,m);
 return {kind:'coordinate' as const,artifactHash:project.generated.asset.sha256,placement:m};
}
export function withCoordinatePlacement(project:Project,evidence:unknown,review?:unknown):Project{
 if(!project.dimensionAnnotation?.coordinate||project.dimensionAnnotation.mode==='none')return project;
 const result=evidence as CoordinateDimensionEvidence|undefined;
 if(result?.version!==1||result.artifactHash!==project.generated?.asset.sha256)throw Error('INVALID_DIMENSION_EVIDENCE');
 if(!validLandmarks(result.landmarks,dimensionAxes(project.productProfile))||!matchesIndependentAxes(result.landmarks.edges,result.axisAudit,project.productProfile.specType))throw Error('DIMENSION_AXIS_AUDIT_FAILED');
 const prior=project.dimensionAnnotation.manual;
 if(prior?.snapshot===freshManualPlacement(project).snapshot&&prior.landmarks&&JSON.stringify(prior.landmarks)===JSON.stringify(result.landmarks)){try{manualPlan(project,prior);return project;}catch{/* stale placement */}}
 const saved=review as ReturnType<typeof coordinateReview>|undefined;
 if(saved?.kind==='coordinate'&&saved.artifactHash===result.artifactHash&&saved.placement?.confirmed&&saved.placement.clearBase&&JSON.stringify(saved.placement.landmarks)===JSON.stringify(result.landmarks)){
  manualPlan(project,saved.placement);return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:saved.placement}};
 }
 return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:proposeDimensionPlacement(project,result.landmarks)}};
}
