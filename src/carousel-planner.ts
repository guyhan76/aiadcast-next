import {keepAuthoredLines,reviewOpeningCopy} from './carousel-authoring';
import {apiRequest,ApiRequestFailure} from './generation-client';
import {dimensionInputHash} from './ai-dimension-display';
import {betaSession} from './beta-session';
import {photoRole} from './photo-roles';
import {loadImage,referenceAssets,type Project} from './model';
import {referenceJpeg} from './reference-jpeg';
import {balanceRunningShots,separateStrideFromDetail} from './carousel-wearable-shots';
import {creativeSettings} from './creative';
import {carouselPlanningBrief,carouselBriefLimit,carouselActionLimit,preserveCarouselOffers,reviewVenueAddress,reviewIndustryClosing,matchRoomPhotos} from './carousel-brief';
import {validStoryPlan,validStoryReferences,isCarouselPlanCount,isCarouselStyle,carouselCount} from './story-carousel';

export class UnconfirmedCarouselPlan extends Error {
  constructor(readonly requestId:string){super('CAROUSEL_PLAN_UNCONFIRMED');}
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
  const key=legacy?legacyKey:legacyKey+'.motion';
  signal?.throwIfAborted();
  const previous=sessionStorage.getItem(key);
  if(retryOf!==undefined && previous!==retryOf)throw Error('CAROUSEL_PLAN_CHANGED');
  const requestId=previous && retryOf===undefined?previous:crypto.randomUUID();
  sessionStorage.setItem(key,requestId);
  const timeout=AbortSignal.timeout(input.planVersion===3?110_000:65_000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const result=await apiRequest<{requestId:string;plan:unknown}>('/api/assistant',{...input,...(legacy?{}:{classifyMotion:true}),requestId},requestSignal).catch(error=>{
    if(error instanceof ApiRequestFailure && error.code==='PROVIDER_UNCERTAIN')throw new UnconfirmedCarouselPlan(requestId);
    if(error instanceof ApiRequestFailure && error.code==='PROVIDER_RATE_LIMITED' && sessionStorage.getItem(key)===requestId)sessionStorage.removeItem(key);
    throw error;
  });
  requestSignal.throwIfAborted();
  if(result.requestId!==requestId||!validStoryPlan(result.plan,count,style)||result.plan.version!==3||
    !validStoryReferences(result.plan,references))throw Error('INVALID_STORY_PLAN');
  if(planningBrief.authorPrompt!==undefined)return keepAuthoredLines(result.plan,planningBrief.authorPrompt);
  const balanced=balanceRunningShots(result.plan,planningBrief,project.locale);
  const board=separateStrideFromDetail(balanced,planningBrief,project.locale);
  const offered=preserveCarouselOffers(board,planningBrief,project.locale,!copy.contact?.trim(),
    planningBrief.advertiser.kind==='service'?project.productProfile.industryDetail:undefined);
  const matched=matchRoomPhotos(offered,planningBrief,project.locale);
  const located=reviewVenueAddress(matched,references,planningBrief);
  const reviewed=reviewIndustryClosing(located,planningBrief,project.locale);
  if(planningBrief.approvedCopy)return reviewed;
  return reviewOpeningCopy(reviewed,[planningBrief.questions.introduction,planningBrief.questions.emphasis].join('\n'));
}
