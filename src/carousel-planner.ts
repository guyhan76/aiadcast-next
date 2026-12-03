import {apiRequest,ApiRequestFailure} from './generation-client';
import {dimensionInputHash} from './ai-dimension-display';
import {betaSession} from './beta-session';
import {photoRole} from './photo-roles';
import {loadImage,referenceAssets,type Project} from './model';
import {referenceJpeg} from './reference-jpeg';
import {creativeSettings} from './creative';
import {carouselPlanningBrief,carouselBriefLimit,carouselActionLimit} from './carousel-brief';
import {validStoryPlan,validStoryReferences,isCarouselPlanCount,isCarouselStyle,carouselCount} from './story-carousel';

export async function planCarousel(project:Project,signal?:AbortSignal,requestedCount?:number|'auto',outputFormat?:Project['format']){
  signal?.throwIfAborted();
  const count=requestedCount??project.requestedImageCount??carouselCount,style=project.carouselStyle??'auto';
  if(count!=='auto'&&!isCarouselPlanCount(count))throw Error('INVALID_IMAGE_COUNT');
  if(!isCarouselStyle(style))throw Error('INVALID_CAROUSEL_STYLE');
  const settings=creativeSettings(project),copy=project.copy[project.locale];
  if(project.carouselAction!==undefined&&(typeof project.carouselAction!=='string'||project.carouselAction.length>carouselActionLimit))throw Error('INVALID_ASSISTANT_REQUEST');
  if(![project.productName,project.productProfile.industryDetail,project.productProfile.material,settings.note,project.carouselAction,
    ...(settings.copyMode==='manual'?[copy.title,copy.description]:[])].some(value=>value?.trim()))throw Error('INVALID_ASSISTANT_REQUEST');
  const brief=JSON.stringify(carouselPlanningBrief(project));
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
  const input={kind:'carousel-plan',planVersion:3,targetLocale:project.locale,count,style,brief,references,...(outputFormat?{format:outputFormat}:{})};
  const key='aiadcast.carousel.'+await dimensionInputHash(JSON.stringify([betaSession()?.user.id,project.id,input]));
  signal?.throwIfAborted();
  const requestId=sessionStorage.getItem(key)??crypto.randomUUID();
  sessionStorage.setItem(key,requestId);
  const timeout=AbortSignal.timeout(input.planVersion===3?110_000:65_000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const result=await apiRequest<{requestId:string;plan:unknown}>('/api/assistant',{...input,requestId},requestSignal).catch(error=>{
    // These failures are recorded as definitive refusals by the supplier. A new
    // click after recovery needs a new ID; uncertain submissions keep theirs.
    const refused=['PROVIDER_RATE_LIMITED','PROVIDER_TEMPORARY_RATE_LIMIT','PROVIDER_QUOTA_EXHAUSTED','PROVIDER_429_UNCLASSIFIED'];
    if(error instanceof ApiRequestFailure && refused.includes(error.code) && sessionStorage.getItem(key)===requestId)sessionStorage.removeItem(key);
    throw error;
  });
  requestSignal.throwIfAborted();
  if(result.requestId!==requestId||!validStoryPlan(result.plan,count,style)||result.plan.version!==3||
    !validStoryReferences(result.plan,references))throw Error('INVALID_STORY_PLAN');
  return result.plan;
}
