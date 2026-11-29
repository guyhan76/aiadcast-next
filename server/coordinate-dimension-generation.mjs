import sharp from 'sharp';
import {manualPlan,parseManualPlacement} from '../src/manual-dimensions.ts';
import {proposeDimensionPlacement} from '../src/coordinate-dimension-plan.ts';
import {markAxisSpans,matchesIndependentAxes} from './dimension-axis-audit.mjs';
import {validLandmarkProposal} from './dimension-landmark-assistant.mjs';
export const COORDINATE_ANALYSIS_HOLD_MICROS=70000;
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
 let body;
 try{
  const descriptors=[request.source,...request.references??[]],refs=[source,...references].filter(a=>a&&descriptors.some(d=>d?.sha256===a.sha256&&(d.purpose??'subject')==='subject')).slice(0,3);
  body={kind:'dimension-landmarks',requestId:attemptId+'-dimensions',targetLocale:request.output.locale,sourceHash:result.sha256,specType:request.productProfile.specType,layout:request.output.coordinateDimensionLayout,productName:request.productName.slice(0,120),measurements:request.specifications,image:await reducedJpeg(result.bytes),references:[]};
  for(const ref of refs)body.references.push(await reducedJpeg(ref.bytes));
 }catch{throw new Failure('DIMENSION_ANALYSIS_INPUT',{uncertain:false,knownCostMicros:imageCost});}
 let analysis;
 try{analysis=await assist(body);}catch(error){
  if(error instanceof Failure&&!error.uncertain)throw new Failure('DIMENSION_ANALYSIS_FAILED',{uncertain:false,knownCostMicros:imageCost+(error.knownCostMicros??0)});
  throw error;
 }
 const analysisCost=analysis?.cost?.microUsd;
 if(!Number.isSafeInteger(analysisCost)||analysisCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 let total=imageCost+analysisCost;
 if(analysisCost>=COORDINATE_ANALYSIS_HOLD_MICROS)throw new Failure('DIMENSION_AXIS_AUDIT_BUDGET',{uncertain:false,knownCostMicros:total});
 const project=coordinateProject(request,result);
 try{
  if(analysis.kind!==body.kind||analysis.requestId!==body.requestId||analysis.sourceHash!==result.sha256||!validLandmarkProposal(analysis.landmarks,body))throw Error('INVALID_DIMENSION_EVIDENCE');
  proposeDimensionPlacement(project,analysis.landmarks);
 }catch{throw new Failure('DIMENSION_PLACEMENT_FAILED',{uncertain:false,knownCostMicros:total});}
 // Independent semantic check: A/B/C markers disclose geometry, not the first model's axis mapping.
 let auditBody;
 try{auditBody={kind:'dimension-axis-audit',requestId:attemptId+'-axis-audit',targetLocale:body.targetLocale,sourceHash:body.sourceHash,specType:body.specType,productName:body.productName,measurements:body.measurements,image:await markAxisSpans(body.image,analysis.landmarks.edges),references:body.references};}
 catch{throw new Failure('DIMENSION_AXIS_AUDIT_INPUT',{uncertain:false,knownCostMicros:total});}
 let verified;
 try{verified=await assist(auditBody);}catch(error){
  if(error instanceof Failure&&!error.uncertain)throw new Failure('DIMENSION_AXIS_AUDIT_FAILED',{uncertain:false,knownCostMicros:total+(error.knownCostMicros??0)});
  throw error;
 }
 const auditCost=verified?.cost?.microUsd;
 if(!Number.isSafeInteger(auditCost)||auditCost<0)throw new Failure('PROVIDER_USAGE_UNCERTAIN');
 total+=auditCost;
 if(verified.kind!==auditBody.kind||verified.requestId!==auditBody.requestId||verified.sourceHash!==result.sha256||!matchesIndependentAxes(analysis.landmarks.edges,verified.audit,body.specType)||analysisCost+auditCost>COORDINATE_ANALYSIS_HOLD_MICROS)throw new Failure('DIMENSION_AXIS_AUDIT_FAILED',{uncertain:false,knownCostMicros:total});
 return {...result,cost:{...result.cost,microUsd:total,usd:total/1e6,dimensionAnalysisMicros:analysisCost+auditCost},dimensionLandmarks:{version:1,artifactHash:result.sha256,landmarks:analysis.landmarks,axisAudit:verified.audit}};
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
  if(!matchesIndependentAxes(evidence.landmarks.edges,evidence.axisAudit,request.productProfile.specType))throw Error();
  const placement=parseManualPlacement({...raw.placement,landmarks:evidence.landmarks});
  if(!placement?.confirmed||!placement.clearBase)throw Error();
  manualPlan(coordinateProject(request,job.artifact),placement);
  return {kind:'coordinate',artifactHash:job.artifactId,placement};
 }catch{return null;}
}
