import {apiRequest,ApiRequestFailure} from './generation-client';
import {dimensionInputHash} from './ai-dimension-display';
import {betaSession} from './beta-session';
import {photoRole} from './photo-roles';
import {loadImage,referenceAssets,type Project} from './model';
import {referenceJpeg} from './reference-jpeg';
import {creativeSettings} from './creative';
import {validStoryPlan,isCarouselPlanCount,isCarouselStyle,carouselCount} from './story-carousel';

export async function planCarousel(project:Project,signal?:AbortSignal,requestedCount?:number){
  signal?.throwIfAborted();
  const count=requestedCount??project.requestedImageCount??carouselCount,style=project.carouselStyle??'auto';
  if(!isCarouselPlanCount(count))throw Error('INVALID_IMAGE_COUNT');
  if(!isCarouselStyle(style))throw Error('INVALID_CAROUSEL_STYLE');
  const settings=creativeSettings(project),copy=project.copy[project.locale];
  if(![project.productName,project.productProfile.industryDetail,project.productProfile.material,settings.note,
    ...(settings.copyMode==='manual'?[copy.title,copy.description]:[])].some(value=>value?.trim()))throw Error('INVALID_ASSISTANT_REQUEST');
  const brief=JSON.stringify({product:project.productName,industry:project.productProfile.industryDetail??'',
    description:project.productProfile.material,requests:settings.note,
    ...(settings.copyMode==='manual'&&(copy.title.trim()||copy.description.trim())?{approvedCopy:{title:copy.title,description:copy.description}}:{})});
  if(brief.length>3200)throw Error('INVALID_ASSISTANT_REQUEST');
  const subject=referenceAssets(project).find(asset=>photoRole(project,asset.sha256)!=='style');
  const photo=subject?referenceJpeg(await loadImage(subject.data),448):undefined;
  signal?.throwIfAborted();
  const input={kind:'carousel-plan',targetLocale:project.locale,count,style,brief,photo};
  const key='aiadcast.carousel.'+await dimensionInputHash(JSON.stringify([betaSession()?.user.id,project.id,input]));
  signal?.throwIfAborted();
  const requestId=sessionStorage.getItem(key)??crypto.randomUUID();
  sessionStorage.setItem(key,requestId);
  const timeout=AbortSignal.timeout(65_000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const result=await apiRequest<{requestId:string;plan:unknown}>('/api/assistant',{...input,requestId},requestSignal).catch(error=>{
    if(error instanceof ApiRequestFailure && error.code==='PROVIDER_RATE_LIMITED' && sessionStorage.getItem(key)===requestId)sessionStorage.removeItem(key);
    throw error;
  });
  requestSignal.throwIfAborted();
  if(result.requestId!==requestId||!validStoryPlan(result.plan,count,style))throw Error('INVALID_STORY_PLAN');
  return result.plan;
}
