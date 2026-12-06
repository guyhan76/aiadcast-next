import {keepAuthoredLines,reviewOpeningCopy} from './carousel-authoring';
import {apiRequest,ApiRequestFailure} from './generation-client';
import type {ApiStatus} from './generation-client';
import {dimensionInputHash} from './ai-dimension-display';
import {betaSession} from './beta-session';
import {photoRole} from './photo-roles';
import {loadImage,referenceAssets,type Project} from './model';
import {referenceJpeg} from './reference-jpeg';
import {balanceRunningShots,separateStrideFromDetail} from './carousel-wearable-shots';
import {creativeSettings} from './creative';
import {carouselPlanningBrief,carouselBriefLimit,carouselActionLimit,preserveCarouselOffers,reviewVenueAddress,reviewIndustryClosing,resolveCarouselCopy,matchRoomPhotos} from './carousel-brief';
import {protectProductDraft,validStoryPlan,validStoryReferences,isCarouselPlanCount,isCarouselStyle,carouselCount} from './story-carousel';

import {retailPageFromImage,protectRetailPagePlan} from './retail-reference-page';
import {bindRetailPhotoCards} from './retail-photo-cards';
import type {StoryCrop} from './story-carousel';

export class UnconfirmedCarouselPlan extends Error {
  constructor(readonly requestId:string,readonly mayRestart=true){
    super(mayRestart?'CAROUSEL_PLAN_UNCONFIRMED':'CAROUSEL_PLAN_RECEIPT_PENDING');
  }
}

function connectionInterrupted(error:unknown){
  if(error instanceof ApiRequestFailure){
    return ['API_UNAVAILABLE','INTERNAL_ERROR','SERVICE_UNAVAILABLE'].includes(error.code)&&[408,500,502,503,504].includes(error.status);
  }
  return error instanceof TypeError||error instanceof Error&&(error.name==='TimeoutError'||error.message==='API_UNAVAILABLE');
}

// A cold server may still be initializing the account when the first GET expires.
// Retry only this read. Starting a plan or creating images has a separate boundary.
export async function carouselReadiness(signal:AbortSignal):Promise<ApiStatus>{
  for(const timeoutMs of [45_000,45_000]){
    signal.throwIfAborted();
    try{
      return await apiRequest<ApiStatus>('/api/status',undefined,AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]));
    }catch(error){
      signal.throwIfAborted();
      if(!connectionInterrupted(error))throw error;
    }
  }
  throw Error('CAROUSEL_READINESS_UNAVAILABLE');
}

export async function planCarousel(project:Project,signal?:AbortSignal,requestedCount?:number|'auto',outputFormat?:Project['format'],retryOf?:string){
  signal?.throwIfAborted();
  const count=requestedCount??project.requestedImageCount??carouselCount,style=project.carouselStyle??'auto';
  if(count!=='auto'&&!isCarouselPlanCount(count))throw Error('INVALID_IMAGE_COUNT');
  if(!isCarouselStyle(style))throw Error('INVALID_CAROUSEL_STYLE');
  const settings=creativeSettings(project),copy=project.copy[project.locale];
  if(project.carouselAction!==undefined&&(typeof project.carouselAction!=='string'||project.carouselAction.length>carouselActionLimit))throw Error('INVALID_ASSISTANT_REQUEST');
  if(![project.productName,project.productProfile.industryDetail,project.productProfile.material,settings.note,project.carouselAction,
    ...(settings.copyMode==='manual'?[copy.title,copy.description]:[])].some(value=>value?.trim()))throw Error('INVALID_ASSISTANT_REQUEST');
  const planningBrief=carouselPlanningBrief(project);
  const brief=JSON.stringify(planningBrief);
  if(brief.length>carouselBriefLimit)throw Error('INVALID_ASSISTANT_REQUEST');
  const assets=referenceAssets(project);
  if(assets.length>10||new Set(assets.map(asset=>asset.sha256)).size!==assets.length)throw Error('INVALID_ASSISTANT_REQUEST');
  const references:{id:string;purpose:'subject'|'style';image:string}[]=[];
  for(const asset of assets){
    signal?.throwIfAborted();
    const visual=await loadImage(asset.data);
    let image=referenceJpeg(visual,768);
    for(const edge of [640,512,448]){if(image.length<=240000)break;image=referenceJpeg(visual,edge);}
    if(image.length>240000)throw Error('INVALID_ASSISTANT_REQUEST');
    references.push({id:asset.sha256,purpose:photoRole(project,asset.sha256),image});
  }
  signal?.throwIfAborted();
  const groupProductViews=planningBrief.advertiser.kind==='product'&&references.filter(ref=>ref.purpose==='subject').length>1;
  const input={...(groupProductViews?{groupProductViews:true}:{}),kind:'carousel-plan',planVersion:3,campaignArtwork:true,targetLocale:project.locale,count,style,brief,references,...(outputFormat?{format:outputFormat}:{})};
  const legacyKey='aiadcast.carousel.'+await dimensionInputHash(JSON.stringify([betaSession()?.user.id,project.id,input]));
  // Reopen a plan submitted before action labels existed with its original payload and request ID.
  const legacy=sessionStorage.getItem(legacyKey)!==null;
  const motionKey=legacyKey+'.motion';
  // A receipt must be replayed with the flags used for the original request.
  // Fresh automatic product campaigns can select and preserve original photographs.
  const product=planningBrief.advertiser.kind==='product';
  const packagingKey=motionKey+'.package';
  const hasReceipt=(key:string)=>sessionStorage.getItem(key)!==null;
  const canUsePhotos=product&&!project.exactTextVersion&&(!project.dimensionAnnotation||project.dimensionAnnotation.mode==='none')&&references.some(ref=>ref.purpose==='subject');
  const previousPackage=hasReceipt(packagingKey)||hasReceipt(packagingKey+'.direction2');
  const automatic=!planningBrief.approvedCopy&&planningBrief.authorPrompt===undefined;
  const photoKey=motionKey+'.source-photos-v1';
  const sourcePhotos=canUsePhotos&&automatic&&!legacy&&!hasReceipt(motionKey)&&!hasReceipt(motionKey+'.direction2')&&!previousPackage;
  const protectPackaging=canUsePhotos&&!legacy&&!hasReceipt(motionKey)&&(sourcePhotos||previousPackage);
  const priorKey=legacy?legacyKey:protectPackaging?packagingKey:motionKey;
  const copyDirection=sourcePhotos||((!product||hasReceipt(priorKey+'.direction2'))&&automatic&&!legacy&&!hasReceipt(priorKey));
  const originalProducts=copyDirection&&protectPackaging;
  const key=sourcePhotos?photoKey:copyDirection?priorKey+'.direction2':priorKey;
  signal?.throwIfAborted();
  const previous=sessionStorage.getItem(key);
  if(retryOf!==undefined && previous!==retryOf)throw Error('CAROUSEL_PLAN_CHANGED');
  const requestId=previous && retryOf===undefined?previous:crypto.randomUUID();
  sessionStorage.setItem(key,requestId);
  const timeout=AbortSignal.timeout(input.planVersion===3?110_000:65_000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const result=await apiRequest<{requestId:string;plan:unknown}>('/api/assistant',{...input,...(sourcePhotos?{sourcePhotos:true}:{}),...(legacy?{}:{classifyMotion:true}),...(protectPackaging?{protectPackaging:true}:{}),...(copyDirection?{copyDirection:true}:{}),...(originalProducts?{originalProducts:true}:{}),requestId},requestSignal).catch(error=>{
    signal?.throwIfAborted();
    if(connectionInterrupted(error)||error instanceof ApiRequestFailure&&error.code==='ASSISTANT_ALREADY_RUNNING')throw new UnconfirmedCarouselPlan(requestId,false);
    if(error instanceof ApiRequestFailure && error.code==='PROVIDER_UNCERTAIN')throw new UnconfirmedCarouselPlan(requestId);
    if(error instanceof ApiRequestFailure && error.code==='PROVIDER_RATE_LIMITED' && sessionStorage.getItem(key)===requestId)sessionStorage.removeItem(key);
    throw error;
  });
  requestSignal.throwIfAborted();
  if(result.requestId!==requestId||!validStoryPlan(result.plan,count,style)||result.plan.version!==3||
    !validStoryReferences(result.plan,references))throw Error('INVALID_STORY_PLAN');
  if(planningBrief.authorPrompt!==undefined)return keepAuthoredLines(result.plan,planningBrief.authorPrompt);
  let draft=result.plan;
  if(originalProducts){
    const retailPages=new Map<string,StoryCrop[]>();
    for(const asset of assets){
      if(photoRole(project,asset.sha256)!=='subject')continue;
      requestSignal.throwIfAborted();
      const panels=retailPageFromImage(await loadImage(asset.data));
      if(panels)retailPages.set(asset.sha256,panels);
    }
    draft=sourcePhotos ? bindRetailPhotoCards(draft,references,retailPages) : protectRetailPagePlan(protectProductDraft(draft),retailPages);
  }
  if(!validStoryPlan(draft,count,style)||!validStoryReferences(draft,references))throw Error('INVALID_STORY_PLAN');
  const balanced=balanceRunningShots(resolveCarouselCopy(draft,planningBrief,project.locale),planningBrief,project.locale);
  const board=separateStrideFromDetail(balanced,planningBrief,project.locale);
  const offered=preserveCarouselOffers(board,planningBrief,project.locale,!copy.contact?.trim(),
    planningBrief.advertiser.kind==='service'?project.productProfile.industryDetail:undefined);
  const matched=matchRoomPhotos(offered,planningBrief,project.locale);
  const located=reviewVenueAddress(matched,references,planningBrief);
  const reviewed=reviewIndustryClosing(located,planningBrief,project.locale);
  if(planningBrief.approvedCopy)return reviewed;
  return reviewOpeningCopy(reviewed,[planningBrief.questions.introduction,planningBrief.questions.emphasis].join('\n'));
}
