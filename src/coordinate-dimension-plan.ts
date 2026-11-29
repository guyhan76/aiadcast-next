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
 for(const compactHeightLabel of [false,true])for(const fontScale of [.024,.020,.016])for(const distance of [.025,.035,.045,.055,.07,.085,.015,.02,.095,.11]){
  for(let mask=0;mask<2**axes.length;mask++){
   const candidate:ManualDimensionPlacement={...base,...(compactHeightLabel?{compactHeightLabel:true as const}:{}),...(fontScale!==.024?{fontScale}:{}),axes:Object.fromEntries(axes.map((axis,i)=>{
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
 if(!project.dimensionAnnotation?.coordinate||!m||m.confirmed||!m.landmarks)return project;
 try{manualPlan(project,m);}catch{return project;}
 return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:{...m,confirmed:true}}};
}
export type CoordinateDimensionEvidence={version:1;artifactHash:string;landmarks?:unknown;axisAudit?:unknown;status?:'review-required';reason?:string;manualAllowed?:boolean};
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
 const audited=validLandmarks(result.landmarks,dimensionAxes(project.productProfile))&&result.landmarks.located&&result.landmarks.clean&&matchesIndependentAxes(result.landmarks.edges,result.axisAudit,project.productProfile.specType);
 if(!audited&&result.status!=='review-required')throw Error('DIMENSION_AXIS_AUDIT_FAILED');
 const prior=project.dimensionAnnotation.manual;
 if(!audited){
  const allowed=result.manualAllowed===true;
  const saved=review as ReturnType<typeof coordinateReview>|undefined;
  const candidate=prior?.snapshot===freshManualPlacement(project).snapshot?prior:saved&&saved.artifactHash===result.artifactHash?saved.placement:undefined;
  if(allowed&&candidate?.operatorReview===true)return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:candidate}};
  return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:{...freshManualPlacement(project),...(allowed?{operatorReview:true as const}:{})}}};
 }
 if(prior?.snapshot===freshManualPlacement(project).snapshot&&prior.landmarks&&JSON.stringify(prior.landmarks)===JSON.stringify(result.landmarks))return project;
 const saved=review as ReturnType<typeof coordinateReview>|undefined;
 if(saved?.kind==='coordinate'&&saved.artifactHash===result.artifactHash&&saved.placement?.confirmed&&saved.placement.clearBase&&JSON.stringify(saved.placement.landmarks)===JSON.stringify(result.landmarks)){
  manualPlan(project,saved.placement);return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:saved.placement}};
 }
 try{return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual:proposeDimensionPlacement(project,result.landmarks)}};}catch(error){
  if(result.status!=='review-required')throw error;
  if(!validLandmarks(result.landmarks,dimensionAxes(project.productProfile)))throw error;
  const landmarks=result.landmarks;
  const manual:ManualDimensionPlacement={...freshManualPlacement(project),landmarks,clearBase:true,fontScale:.016,axes:Object.fromEntries(landmarks.edges.map(e=>[e.axis,{start:e.start,end:e.end,offset:.025}]))};
  if(project.dimensionAnnotation.mode==='inset'&&safeInset(landmarks)){manual.crop=landmarkCrop(landmarks.outline);manual.inset=landmarks.inset!;}
  return {...project,dimensionAnnotation:{...project.dimensionAnnotation,manual}};
 }
}
