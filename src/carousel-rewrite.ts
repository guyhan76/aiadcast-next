import {apiRequest} from './generation-client';
import {carouselText} from './creative';
import {footerVisible,type Project} from './model';
import type {StoryPlan} from './story-carousel';

// The server also accepts shorten and closing; the simplified screen offers only other opening lines.
export type RewriteAction='hook';
export type HookResult={options:{caption:string;angle:string}[]};
// Free for the customer, so keep an honest ceiling per editing session.
export const rewriteLimitPerPlan=20;

function business(project:Project){
  const copy=project.copy[project.locale],field=(key:'company'|'contact'|'email'|'website')=>footerVisible(project,key)?(copy[key]??'').trim():'';
  return {company:field('company'),contact:field('contact'),email:field('email'),website:field('website')};
}

export function rewriteRequest(project:Project,plan:StoryPlan,action:RewriteAction){
  return {kind:'carousel-rewrite',requestId:crypto.randomUUID(),targetLocale:project.locale,action,
    captionLimit:(plan.version??1)>=2?60:80,
    cards:plan.cards.map(card=>({caption:card.caption,body:card.body??''})),
    brief:{product:project.productName.slice(0,120),introduction:carouselText(project,'description').slice(0,2000),emphasis:carouselText(project,'request').slice(0,600)},
    business:business(project)};
}

export async function requestRewrite<T>(project:Project,plan:StoryPlan,action:RewriteAction,signal?:AbortSignal):Promise<T>{
  const body=rewriteRequest(project,plan,action);
  const reply=await apiRequest<{requestId:string;kind:string;action:string;result:T}>('/api/assistant',body,signal??AbortSignal.timeout(50_000));
  if(reply?.requestId!==body.requestId||reply.kind!=='carousel-rewrite'||reply.action!==action||!reply.result)throw Error('REWRITE_UNAVAILABLE');
  return reply.result;
}

export function applyHook(plan:StoryPlan,caption:string):StoryPlan{
  return {...plan,cards:plan.cards.map((card,index)=>index===0?{...card,caption}:card)};
}
