import type {AdBatch,BatchPrice} from './batch-price';
import {buildNewGenerationRequest} from './generation';
import {generationInputs} from './generation-input';
import {generationMatchKey} from './generation-match';
import {dimensionInputHash} from './ai-dimension-display';
import {preflightProportions} from './proportion-browser';
import {apiRequest,ApiRequestFailure,type ApiStatus} from './generation-client';
import {recoverAdBatchReceipt} from './ad-batch-receipt';
import {betaSession} from './beta-session';
import {storageNamespace} from './beta-session';
import {saveProject} from './storage';
import {referenceAssets,type Project} from './model';
import {photoRole} from './photo-roles';
import {isCarouselFormat,validStoryPlan,validStoryReferences} from './story-carousel';

export async function submitCarouselBatch(project:Project,price:BatchPrice,owner:string){
 const startToken=betaSession()?.token;
 const check=()=>{if(owner!==storageNamespace()||startToken!==betaSession()?.token)throw Error('SESSION_CHANGED');};
 check();
 // Check the approved plan against the quoted batch before saving or submitting.
 // An individually saved card may retain its full storyboard; it must be planned
 // again before being used to request a new carousel.
 if(!project.storyCarousel||!isCarouselFormat(project.format)||project.requestedImageCount!==price.count||
   !validStoryPlan(project.storyPlan,price.count)||project.storyPlan.version!==3||
   !validStoryReferences(project.storyPlan,referenceAssets(project).map(asset=>({id:asset.sha256,purpose:photoRole(project,asset.sha256)}))))throw Error('INVALID_STORY_PLAN');
 const request=buildNewGenerationRequest(project);
 if(request.output.manualDimensionBase){const status=await apiRequest<ApiStatus>('/api/status');check();if(status.generation.manualDimensionOverlay!==true||request.output.coordinateDimensionLayout&&status.generation.coordinateDimensionOverlay!==true)throw Error('INVALID_MANUAL_DIMENSIONS');}
 if((await preflightProportions(project))?.status==='mismatch')throw Error('PROPORTION_MISMATCH');
 const id='ads-'+await dimensionInputHash(JSON.stringify([owner,project.id,price.count,generationMatchKey(request),...(project.storyCarousel?[project.storyPlan]:[])]));
 const batch:AdBatch={id,count:price.count};
 const entry={...project,id,generated:undefined,resultSet:undefined,adBatch:batch};
 check();await saveProject(entry,owner);check();
 try {
  const result=await apiRequest<{id:string}>('/api/generations',{batch:{...batch,quote:price,...(project.storyCarousel?{storyPlan:project.storyPlan}:{})},projectId:id,requestId:id,request,...generationInputs(project)});
  if(result.id!==id)throw Error('INVALID_RESPONSE');
 }catch(error){
  check();
  // Server admission may finish after the browser's transport has disconnected.
  // Only read this exact previously submitted batch ID; never repeat the POST.
  const uncertain=!(error instanceof ApiRequestFailure)||[408,429,500,502,503,504].includes(error.status);
  const retryable=(cause:unknown)=>{
   if(cause instanceof ApiRequestFailure)return (cause.status===404&&cause.code==='BATCH_NOT_FOUND')||
     cause.status===408||cause.status===429||cause.status>=500;
   return cause instanceof Error&&(['AbortError','TimeoutError','TypeError'].includes(cause.name)||cause.message==='API_UNAVAILABLE');
  };
  try{
   const confirmed=await recoverAdBatchReceipt(id,price.count,
     ()=>apiRequest('/api/ad-batches/'+id),retryable,
     {assertCurrent:check,...(!uncertain?{delays:[0]}:{})});
   if(!confirmed)throw uncertain?Error('SUBMISSION_STATUS_UNCERTAIN'):error;
  }catch(recoveryError){
   check();
   if(recoveryError instanceof ApiRequestFailure&&[401,403].includes(recoveryError.status))throw recoveryError;
   if(recoveryError instanceof Error&&recoveryError.message==='SESSION_CHANGED')throw recoveryError;
   if(!uncertain)throw error;
   throw Error('SUBMISSION_STATUS_UNCERTAIN');
  }
 }
 check();return entry;
}
