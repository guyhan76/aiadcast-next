import sharp from 'sharp';
import {manualPlan,parseManualPlacement} from '../src/manual-dimensions.ts';
import {proposeDimensionPlacement} from '../src/coordinate-dimension-plan.ts';
import {markAxisSpans,matchesIndependentAxes} from './dimension-axis-audit.mjs';
import {validLandmarkProposal} from './dimension-landmark-assistant.mjs';
export const COORDINATE_ANALYSIS_HOLD_MICROS=180000;
async function reducedJpeg(bytes){
 const image=sharp(bytes,{limitInputPixels:30000000}).rotate().flatten({background:'#fff'}).resize({width:960,height:960,fit:'inside',withoutEnlargement:true});
 for(const quality of [86,72,55]){
  const data='data:image/jpeg;base64,'+(await image.clone().jpeg({quality}).toBuffer()).toString('base64');
  if(data.length<=350000)return data;
 }
 throw Error('DIMENSION_PREVIEW_TOO_LARGE');
}
// Caller owns the existing generation reservation and provider-cost settlement.
// This function never retries, generates pixels, changes measurements or stores raw previews.
export async function analyzeCoordinateResult({request,result,source,references=[],attemptId,assist,Failure}){
 if(!request.output.coordinateDimensionLayout)return result;
 const imageCost=result.cost?.microUsd;
 if(!Number.isSafeInteger(imageCost)||imageCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 let total=imageCost;
 const evidence={version:1,artifactHash:result.sha256};
 const delivered=(proof)=>({...result,cost:{...result.cost,microUsd:total,usd:total/1e6,dimensionAnalysisMicros:total-imageCost},dimensionLandmarks:{...evidence,...proof}});
 // The admin trial must retain an already-paid image. A pending review is NOT a
 // successful dimension result and cannot be accepted without a valid review.
 const pending=(reason,manualAllowed=false,extra={})=>delivered({status:'review-required',reason,manualAllowed,...extra});
 const knownFailure=(error,reason,manualAllowed=false)=>{
  console.info(JSON.stringify({event:'dimension_analysis_failure',phase:reason,providerStatus:Number.isInteger(error?.providerStatus)?error.providerStatus:null,code:error instanceof Failure&&/^[A-Z_]{1,70}$/.test(error.code??'')?error.code:'UNCLASSIFIED'}));
  if(error instanceof Failure&&!error.uncertain&&Number.isSafeInteger(error.knownCostMicros??0)&&(error.knownCostMicros??0)>=0){
   total+=error.knownCostMicros??0;return pending(reason,manualAllowed);
  }
  throw error; // Unknown supplier usage must retain existing reconciliation.
 };
 let body;
 try{
  const descriptors=[request.source,...(request.references??[])],refs=[source,...references].filter(a=>a&&descriptors.some(d=>d?.sha256===a.sha256&&(d.purpose??'subject')==='subject')).slice(0,3);
  body={kind:'dimension-landmarks',requestId:attemptId+'-dimensions',targetLocale:request.output.locale,sourceHash:result.sha256,specType:request.productProfile.specType,layout:request.output.coordinateDimensionLayout,productName:request.productName.slice(0,120),measurements:request.specifications,image:await reducedJpeg(result.bytes),references:[]};
  for(const ref of refs)body.references.push(await reducedJpeg(ref.bytes));
 }catch{return pending('DIMENSION_ANALYSIS_INPUT',true);}
 let analysis;
 try{analysis=await assist(body);}catch(error){return knownFailure(error,'DIMENSION_ANALYSIS_FAILED',true);}
 const analysisCost=analysis?.cost?.microUsd;
 if(!Number.isSafeInteger(analysisCost)||analysisCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 total+=analysisCost;
 if(analysis.kind!==body.kind||analysis.requestId!==body.requestId||analysis.sourceHash!==result.sha256||!validLandmarkProposal(analysis.landmarks,body))return pending('DIMENSION_EVIDENCE_INVALID');
 const landmarks=analysis.landmarks;
 if(!landmarks.clean)return pending('DIMENSION_EXISTING_MARKS');
 if(!landmarks.located)return pending('DIMENSION_LANDMARKS_UNCERTAIN',true);
 if(analysisCost>=COORDINATE_ANALYSIS_HOLD_MICROS)return pending('DIMENSION_AXIS_AUDIT_BUDGET',true);
 // Audit even when the first placement is crowded: verified physical spans
 // can be reused for local adjustment without another image generation.
 let auditBody;
 try{auditBody={kind:'dimension-axis-audit',requestId:attemptId+'-axis-audit',targetLocale:body.targetLocale,sourceHash:body.sourceHash,specType:body.specType,productName:body.productName,measurements:body.measurements,image:await markAxisSpans(body.image,landmarks.edges),references:body.references};}
 catch{return pending('DIMENSION_AXIS_AUDIT_INPUT',true);}
 let verified;
 try{verified=await assist(auditBody);}catch(error){return knownFailure(error,'DIMENSION_AXIS_AUDIT_FAILED',true);}
 const auditCost=verified?.cost?.microUsd;
 if(!Number.isSafeInteger(auditCost)||auditCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 total+=auditCost;
 if(verified.kind!==auditBody.kind||verified.requestId!==auditBody.requestId||verified.sourceHash!==result.sha256||!matchesIndependentAxes(landmarks.edges,verified.audit,body.specType)||analysisCost+auditCost>COORDINATE_ANALYSIS_HOLD_MICROS)return pending('DIMENSION_AXIS_AUDIT_FAILED',true);
 const audited={landmarks,axisAudit:verified.audit};
 try{proposeDimensionPlacement(coordinateProject(request,result),landmarks);}
 catch{return pending('DIMENSION_NO_SAFE_SPACE',false,audited);}
 return delivered(audited);
}

function coordinateProject(request,asset){
 const dimensions={displayUnit:request.output.displayUnit,width:'',depth:'',height:''};
 for(const s of request.specifications)dimensions[s.axis==='diameter'?'width':s.axis]=s.value;
 return {format:request.output.format,locale:request.output.locale,generation:{mode:'creative',dimensionBasis:request.dimensionPlan?.basis??'outer-body'},productProfile:request.productProfile,dimensions,dimensionAnnotation:{method:'manual',mode:request.output.coordinateDimensionLayout,coordinate:true,snapshot:''},generated:{composition:'complete-ad',compositionKey:request.output.compositionKey,asset:{sha256:asset.sha256,width:asset.width,height:asset.height}}};
}
export function validateCoordinateReview(request,job,raw){
 try{
  const evidence=job.dimensionLandmarks;
  if(!request.output.coordinateDimensionLayout||!job.artifact||evidence?.version!==1||evidence.artifactHash!==job.artifactId||raw?.kind!=='coordinate'||raw.artifactHash!==job.artifactId)throw Error();
  const audited=!!evidence.landmarks&&matchesIndependentAxes(evidence.landmarks.edges,evidence.axisAudit,request.productProfile.specType);
  const operator=evidence.status==='review-required'&&evidence.manualAllowed===true&&!audited;
  if(!audited&&!operator)throw Error();
  const placement=parseManualPlacement({...raw.placement,landmarks:audited?evidence.landmarks:undefined,operatorReview:operator?true:undefined});
  if(!placement?.confirmed||!placement.clearBase||operator&&raw.placement?.operatorReview!==true)throw Error();
  manualPlan(coordinateProject(request,job.artifact),placement);
  return {kind:'coordinate',artifactHash:job.artifactId,placement};
 }catch{return null;}
}
