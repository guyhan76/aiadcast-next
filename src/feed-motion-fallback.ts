import {imageRecipes} from './image-skills.ts';
import {feedMotionSubtitle,validFeedMotionPlan,type FeedMotionPlan,type FeedMotionLayout} from './feed-motion-plan.ts';
import type {VideoShots} from './video-prompt.ts';

export type FeedVisualSample={width:number;height:number;luminance:number};
const recipes=new Map(imageRecipes.map(r=>[r.id,r]));
const skill=(ids:string[])=>ids.map(id=>recipes.get(id)?.instruction).filter(Boolean).join(' ');

// Only explicit pre-admission denials or known invalid completed plans may
// trigger local composition. Never silently retry a paid AI analysis, bypass
// authentication, or turn a network/unknown-result error into a paid request.
export function canUseFeedFallback(code:unknown){
 return typeof code==='string'&&['ASSISTANT_DISABLED','BUDGET_NOT_AVAILABLE','PROVIDER_NOT_CONFIGURED','PROVIDER_RATE_LIMITED','FEED_PLAN_INVALID','INVALID_VIDEO_PROMPT'].includes(code);
}
export function fallbackFeedPlan(input:{title:string;details:string;samples:FeedVisualSample[];references:string[];requestId:string}):FeedMotionPlan{
 const {title,details,samples,references,requestId}=input;
 const valid=samples.filter(s=>Number.isFinite(s.width)&&Number.isFinite(s.height)&&s.width>0&&s.height>0&&Number.isFinite(s.luminance)&&s.luminance>=0&&s.luminance<=1);
 const combined=title+'\n'+details;
 const productWater=/수분|보습|촉촉|세럼|히알루론|화장품|스킨케어|hydration|moistur|serum|cosmetic|skincare/i.test(combined);
 const noWater=/물(?:방울|보라)?\s*(?:없이|금지|제외|넣지)|(?:no|without)\s+(?:water|droplets|splashes)/i.test(combined);
 const service=!productWater&&/서비스|상담|시술|진료|교육|학원|컨설팅|예약|service|consult|clinic|course/i.test(combined);
 const food=!productWater&&!service&&/음식|피자|커피|라떼|음료|요리|레스토랑|food|pizza|coffee|latte|beverage/i.test(combined);
 const tech=!productWater&&!service&&!food&&/컴퓨터|미니\s*pc|노트북|전자|기기|computer|laptop|device/i.test(combined);
 const wardrobe=!productWater&&!service&&!food&&!tech&&/의류|패딩|자켓|옷|셔츠|apparel|clothing|jacket/i.test(combined);
 const avg=valid.length?valid.reduce((n,s)=>n+s.luminance,0)/valid.length:.65;
 const portrait=valid.length>0&&valid.filter(s=>s.width/s.height<.85).length>valid.length/2;
 // The title and secondary text must fit the fixed aperture.
 const subtitle=feedMotionSubtitle(details);
 const side=portrait&&title.length<=36&&subtitle.length<=72;
 const layout=(side?'feed-side-':'feed-center-')+(avg<.34?'dark':'light') as FeedMotionLayout;
 const ids=productWater?[['studio-product','natural-window-light',...(noWater?[]:['water-droplets'])],['macro',...(noWater?['natural-window-light']:['flowing-liquid','wet-glossy'])],['showcase','slow-motion']]:
  service?[['contextual-use','natural-window-light'],['closeup','studio-key-fill'],['depth-layers','natural-window-light']]:
  food?[['studio-product','natural-window-light'],['macro','closeup'],['showcase','slow-motion']]:
  tech?[['premium-product','studio-key-fill'],['macro','closeup'],['showcase','depth-layers']]:
  wardrobe?[['lifestyle-product','natural-window-light'],['fabric-texture','closeup'],['showcase','slow-motion']]:
  [['studio-product','natural-window-light'],['macro','closeup'],['showcase','slow-motion']];
 const guard='Only use facts and reference appearance supplied by the owner. Preserve the product shape, exact label and identity. No invented claims, lettering, price cards, people or medical before/after. All advertising copy and logo are fixed by the app.';
 const action=productWater&&!noWater?[
  'Start on the referenced cosmetic product with a subtle moving reflection and realistic water droplets in its surroundings; the subject stays identifiable.',
  'Show a graceful movement of actual cosmetic texture or moisture in close-up, if compatible with the supplied material. Express freshness visually; do not invent ingredients, absorption or clinical effects.',
  'Return to a clean product hero view, with natural liquid highlights settling. Keep the exact bottle and printed label readable.'
 ]:service?[
  'Open with the supplied service setting and a visible authentic activity or environmental change.',
  'Show a supported detail of the service process, without inventing customers, outcomes or credentials.',
  'Resolve the same setting with a recognizable visual cue and a steady final frame.'
 ]:[
  'Open on the recognizable reference subject already in motion through believable light, material or action, not a zoom on a poster.',
  'Reveal a supplied detail through a real physical change, a moving reflection or an appropriate camera action. Do not introduce unverified parts or results.',
  'Return to the intact reference subject in a coherent final view, with motion resolving naturally.'
 ];
 const shots=action.map((a,i)=>[a,skill(ids[i]),guard].filter(Boolean).join(' ')) as VideoShots;
 const plan:FeedMotionPlan={version:1,requestId,layout,kind:service?'service':'product',shots,subtitle,references,planningMode:'local'};
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');return plan;
}
