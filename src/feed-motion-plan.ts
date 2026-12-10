import type {VideoPlanIdea,VideoShots} from './video-prompt';
import type {ShortformSource} from './shortform';
import {legacyFeedMotionSeconds} from './video-duration.ts';
export {feedMotionSeconds,legacyFeedMotionSeconds} from './video-duration.ts';

export const feedMotionField='AIADCAST_ONE_PAGE_MOTION_V1';
export const feedMotionLayouts=['feed-center-light','feed-center-dark','feed-side-light','feed-side-dark'] as const;
export type FeedMotionLayout=typeof feedMotionLayouts[number];
export const feedMotionBriefLimit=2000;
export type FeedMotionPlan={version:1;requestId:string;layout:FeedMotionLayout;kind:'product'|'service';shots:VideoShots;subtitle:string;references:string[];planningMode?:'ai'|'local'};
const layoutMap={CL:'feed-center-light',CD:'feed-center-dark',SL:'feed-side-light',SD:'feed-side-dark'} as const;
const marker=/\[PAGE:(CL|CD|SL|SD):(P|S)\]/g;
const normalize=(s:string)=>s.replace(/\s+/g,' ').trim();
export function feedMotionSubtitle(details:string,proposed?:string){
 const parts=details.split(/\n+|(?<=[.!?。])\s+/u).map(s=>s.trim()).filter(Boolean);
 // Use only complete supplied phrases. Never invent, trim a price condition,
 // or imply that all the brief will be printed in the fixed copy area.
 const exact=parts.find(s=>s.length<=100&&normalize(s)===normalize(proposed??''));
 return exact??parts.find(s=>s.length<=100&&!/(?:보여\s*줘|강조해|연출해|표현해|만들어\s*줘|show |animate |highlight )/i.test(s))??'';
}
export function parseFeedMotionPlan(idea:VideoPlanIdea,details:string,references:string[],requestId:string):FeedMotionPlan{
 const found=[...idea.shots[0].matchAll(marker)];
 if(found.length!==1)throw Error('FEED_PLAN_INVALID');
 const [,layout,kind]=found[0];
 const shots=idea.shots.map(s=>s.replace(marker,'').trim()) as VideoShots;
 if(shots.some(s=>!s||s.length>900))throw Error('FEED_PLAN_INVALID');
 const plan={version:1 as const,requestId,layout:layoutMap[layout as keyof typeof layoutMap],kind:kind==='S'?'service' as const:'product' as const,shots,subtitle:feedMotionSubtitle(details,idea.audio?.narration),references,planningMode:'ai' as const};
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');return plan;
}
export function validFeedMotionPlan(plan:unknown):plan is FeedMotionPlan{
 const p=plan as FeedMotionPlan|undefined;
 return !!p&&p.version===1&&(p.planningMode===undefined||p.planningMode==='ai'||p.planningMode==='local')&&typeof p.requestId==='string'&&/^[a-f0-9-]{36}$/.test(p.requestId)&&feedMotionLayouts.includes(p.layout)&&['product','service'].includes(p.kind)&&Array.isArray(p.shots)&&p.shots.length===3&&p.shots.every(s=>typeof s==='string'&&s.trim()&&s.length<=900)&&typeof p.subtitle==='string'&&p.subtitle.length<=100&&Array.isArray(p.references)&&p.references.length>=1&&p.references.length<=8&&p.references.every(s=>typeof s==='string'&&s.length<=1_200_000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(s));
}
export function feedMotionRatio(layout:FeedMotionLayout){return layout.startsWith('feed-side-')?'9:16' as const:'16:9' as const;}
export function feedMotionSources(original:ShortformSource[],generated?:ShortformSource){
 const generatedFrames=generated?Math.min(legacyFeedMotionSeconds*24,Math.floor((generated.mediaDuration??generated.duration)*24)):0;
 const originals=original.filter(s=>s.kind==='video'),caps=originals.map(s=>Math.min(720,Math.floor((s.mediaDuration??s.duration)*24)));
 // Preserve a single uploaded 30-second reference. Share the remaining 60s
 // output budget evenly across multiple sources without truncating facts or
 // inserting an artificial still-frame movement.
 let remaining=1440-generatedFrames;
 const assigned=caps.map(()=>0);
 while(remaining>0){
  const open=caps.map((cap,i)=>cap>assigned[i]?i:-1).filter(i=>i>=0);if(!open.length)break;
  const share=Math.max(1,Math.floor(remaining/open.length));
  for(const i of open){const add=Math.min(remaining,share,caps[i]-assigned[i]);assigned[i]+=add;remaining-=add;}
 }
 const clips=originals.map((s,i)=>({...s,start:0,duration:assigned[i]/24}));
 if(generated)clips.unshift({...generated,start:0,duration:generatedFrames/24});
 return clips;
}
