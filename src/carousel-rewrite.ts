import {apiRequest} from './generation-client';
import {carouselActionPreset,carouselActionSelection,carouselChannelMissing,type CarouselActionKind} from './carousel-action-presets';
import {carouselText} from './creative';
import {footerVisible,type Project} from './model';
import type {StoryPlan} from './story-carousel';

export type RewriteAction='shorten'|'hook'|'closing';
export type ShortenResult={cards:{caption:string;body:string;changed:boolean}[]};
export type HookResult={options:{caption:string;angle:string}[]};
export type ClosingResult={caption:string;body:string};
// Free for the customer, so keep an honest ceiling per editing session.
export const rewriteLimitPerPlan=20;

function business(project:Project){
  const copy=project.copy[project.locale],field=(key:'company'|'contact'|'email'|'website')=>footerVisible(project,key)?(copy[key]??'').trim():'';
  return {company:field('company'),contact:field('contact'),email:field('email'),website:field('website')};
}

/** The inquiry route for a closing rewrite: the one the customer chose, else one they can actually receive. */
export function closingActionText(project:Project,goal:CarouselActionKind){
  if(goal!=='inquiry')return carouselActionPreset(goal,project.locale);
  const chosen=carouselActionSelection(project.carouselAction,project.locale).channel;
  return carouselActionPreset('inquiry',project.locale,chosen??(carouselChannelMissing(project,'phone')?'dm':'phone'));
}

export function rewriteRequest(project:Project,plan:StoryPlan,action:RewriteAction,options:{locked?:number[];closingGoal?:CarouselActionKind}={}){
  return {kind:'carousel-rewrite',requestId:crypto.randomUUID(),targetLocale:project.locale,action,
    captionLimit:(plan.version??1)>=2?60:80,
    cards:plan.cards.map(card=>({caption:card.caption,body:card.body??''})),
    ...(action==='shorten'?{locked:options.locked??[]}:{}),
    ...(action==='closing'&&options.closingGoal?{closingGoal:options.closingGoal,closingAction:closingActionText(project,options.closingGoal)}:{}),
    brief:{product:project.productName.slice(0,120),introduction:carouselText(project,'description').slice(0,2000),emphasis:carouselText(project,'request').slice(0,600)},
    business:business(project)};
}

export async function requestRewrite<T>(project:Project,plan:StoryPlan,action:RewriteAction,options:{locked?:number[];closingGoal?:CarouselActionKind}={},signal?:AbortSignal):Promise<T>{
  const body=rewriteRequest(project,plan,action,options);
  const reply=await apiRequest<{requestId:string;kind:string;action:string;result:T}>('/api/assistant',body,signal??AbortSignal.timeout(50_000));
  if(reply?.requestId!==body.requestId||reply.kind!=='carousel-rewrite'||reply.action!==action||!reply.result)throw Error('REWRITE_UNAVAILABLE');
  return reply.result;
}

export function applyShorten(plan:StoryPlan,result:ShortenResult):{plan:StoryPlan;changed:number}{
  if(result.cards.length!==plan.cards.length)return {plan,changed:0};
  let changed=0;
  const cards=plan.cards.map((card,index)=>{
    const next=result.cards[index];
    if(!next.changed)return card;
    changed++;
    return {...card,caption:next.caption,...(card.body!==undefined||next.body?{body:next.body}:{})};
  });
  return {plan:changed?{...plan,cards}:plan,changed};
}

export function applyHook(plan:StoryPlan,caption:string):StoryPlan{
  return {...plan,cards:plan.cards.map((card,index)=>index===0?{...card,caption}:card)};
}

export function applyClosing(plan:StoryPlan,result:ClosingResult):StoryPlan{
  const last=plan.cards.length-1;
  return {...plan,cards:plan.cards.map((card,index)=>index===last?{...card,purpose:'cta' as const,caption:result.caption,body:result.body}:card)};
}
