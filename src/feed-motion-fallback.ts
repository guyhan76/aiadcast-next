import {feedMotionSubtitle,validFeedMotionPlan,type FeedMotionPlan} from './feed-motion-plan.ts';
import {matchMotionRecipe,motionRecipe,recipeShots,type MotionRecipe} from './motion-recipes.ts';

const waterRecipes=new Set(['beauty-droplet','ice-splash','fruit-dew','clean-bubble']);
const noWater=/물(?:방울|보라)?\s*(?:없이|금지|제외|넣지)|(?:no|without)\s+(?:water|droplets|splashes)/i;
export const defaultRecipe=motionRecipe('hero-light')!;

/** 고객이 고른 움직임이 먼저, 없으면 제목과 내용에서 업종·소재를 찾는다. 못 찾으면 undefined. */
export function feedRecipe(input:{title:string;details:string;style?:string}):MotionRecipe|undefined{
 const chosen=motionRecipe(input.style);
 if(chosen)return chosen;
 const found=matchMotionRecipe(input.title,input.details);
 return found&&waterRecipes.has(found.id)&&noWater.test(input.title+'\n'+input.details)?defaultRecipe:found;
}
// Only explicit pre-admission denials or known invalid completed plans may
// trigger local composition. Never silently retry a paid AI analysis, bypass
// authentication, or turn a network/unknown-result error into a paid request.
export function canUseFeedFallback(code:unknown){
 return typeof code==='string'&&['ASSISTANT_DISABLED','BUDGET_NOT_AVAILABLE','PROVIDER_NOT_CONFIGURED','PROVIDER_RATE_LIMITED','FEED_PLAN_INVALID','INVALID_VIDEO_PROMPT'].includes(code);
}
export function recipeFeedPlan(input:{recipe:MotionRecipe;details:string;references:string[];requestId:string}):FeedMotionPlan{
 const {recipe,details,references,requestId}=input;
 const plan:FeedMotionPlan={version:1,requestId,layout:'feed-side-dark',kind:recipe.kind??'product',
  shots:recipeShots(recipe),subtitle:feedMotionSubtitle(details),references,planningMode:'local',recipe:recipe.id};
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');
 return plan;
}
