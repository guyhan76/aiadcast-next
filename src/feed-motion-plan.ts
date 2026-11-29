import type {ShortformDraft,ShortformMotion} from './shortform.ts';

export type FeedMotionKind='product'|'service';
export type FeedMotionLogo={id:string;name:string;dataUrl:string};
export type FeedMotionScene={sourceIndex:number;motion:ShortformMotion;seconds:number;points:number[]};
export type FeedMotionPlan={layout:'poster'|'editorial';scenes:FeedMotionScene[]};
export type FeedMotionSourceInfo={kind:'image'|'video';width:number;height:number;mediaDuration?:number};
export type FeedMotionSaved={key:string;plan:FeedMotionPlan;origin:'ai'|'local'};
export const feedPoints=(text:string)=>text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const keys=(value:Record<string,unknown>,names:string[])=>Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
export function validFeedMotionPlan(value:unknown,sources:readonly FeedMotionSourceInfo[],pointCount:number):value is FeedMotionPlan{
  if(!object(value)||!keys(value,['layout','scenes'])||typeof value.layout!=='string'||!['poster','editorial'].includes(value.layout)||!Array.isArray(value.scenes)||value.scenes.length!==sources.length||sources.length<1||sources.length>8||!Number.isInteger(pointCount)||pointCount<0||pointCount>5)return false;
  const seenSources=new Set<number>(),seenPoints=new Set<number>();let seconds=0;
  for(const scene of value.scenes){
    if(!object(scene)||!keys(scene,['sourceIndex','motion','seconds','points'])||typeof scene.sourceIndex!=='number'||!Number.isInteger(scene.sourceIndex)||scene.sourceIndex<0||scene.sourceIndex>=sources.length||seenSources.has(scene.sourceIndex)||typeof scene.motion!=='string'||!['still','zoom','pan'].includes(scene.motion)||typeof scene.seconds!=='number'||!Number.isFinite(scene.seconds)||scene.seconds<1||scene.seconds>30||Math.abs(scene.seconds*10-Math.round(scene.seconds*10))>1e-6||!Array.isArray(scene.points)||scene.points.length>5)return false;
    const source=sources[scene.sourceIndex];
    if(source.kind==='video'&&(scene.motion!=='still'||!Number.isFinite(source.mediaDuration)||scene.seconds>source.mediaDuration!))return false;
    for(const point of scene.points){
      if(typeof point!=='number'||!Number.isInteger(point)||point<0||point>=pointCount||seenPoints.has(point))return false;
      seenPoints.add(point);
    }
    seenSources.add(scene.sourceIndex);seconds+=scene.seconds;
  }
  return seconds<=60+1e-8&&seenPoints.size===pointCount;
}
export function feedMotionKey(draft:ShortformDraft){
  return JSON.stringify([draft.feedKind,draft.title,draft.highlights,draft.feedRequest,draft.logo?.id,draft.cta.map(c=>c.label),draft.feedCtaStyle,draft.sources.map(s=>[s.id,s.kind,s.width,s.height,s.mediaDuration])]);
}
export function currentFeedMotionPlan(draft:ShortformDraft){
  const saved=draft.feedPlan;
  return saved&&saved.key===feedMotionKey(draft)&&['ai','local'].includes(saved.origin)&&validFeedMotionPlan(saved.plan,draft.sources,feedPoints(draft.highlights).length)?saved:undefined;
}
// Clearly labelled local fallback; it is not a model result.
export function localFeedMotionPlan(draft:ShortformDraft):FeedMotionPlan{
  const points=feedPoints(draft.highlights),n=draft.sources.length;
  return {layout:'poster',scenes:draft.sources.map((s,i)=>({sourceIndex:i,motion:s.kind==='video'?'still':s.width>s.height*1.5?'pan':'zoom',seconds:s.kind==='video'?Math.min(6,Math.floor((s.mediaDuration??1)*10)/10):Math.min(8,Math.max(4,points.length*1.2/n)),points:points.map((_,p)=>p).filter(p=>Math.min(n-1,Math.floor(p*n/Math.max(1,points.length)))===i)}))};
}
export function feedRenderDraft(draft:ShortformDraft):ShortformDraft{
  if(!draft.feedKind)return draft;
  const saved=currentFeedMotionPlan(draft),plan=saved?.plan??localFeedMotionPlan(draft),points=feedPoints(draft.highlights);
  if(!validFeedMotionPlan(plan,draft.sources,points.length))return {...draft,cta:draft.feedCtaStyle==='graphic'?draft.cta:[]};
  return {...draft,layout:plan.layout,motion:'still',cta:draft.feedCtaStyle==='graphic'?draft.cta:[],sources:plan.scenes.map(scene=>({...draft.sources[scene.sourceIndex],start:0,duration:scene.seconds,motion:scene.motion})),feedSceneHighlights:plan.scenes.map(scene=>scene.points.map(index=>points[index]).join('\n'))};
}
