import {apiRequest,ApiRequestFailure} from './generation-client';
import {canUseFeedFallback,fallbackFeedPlan,type FeedVisualSample} from './feed-motion-fallback';
import {storageNamespace} from './beta-session';
import {videoDraft} from './VideoDurationEditor';
import {promptBrief} from './video-prompt';
import {requestAiVideo,requestVideoPrompt} from './video-ai-client';
import {loadVideoScene,type LoadedVideoScene} from './video-compose';
import {referenceJpeg} from './reference-jpeg';
import {readShortformSource} from './shortform-media';
import {renderShortform} from './shortform-render';
import {createFeedMotionOverlay} from './feed-motion-overlay';
import {createShortformDraft,shortformLimits,type ShortformDraft} from './shortform';
import {feedMotionField,feedMotionSeconds,legacyFeedMotionSeconds,feedMotionBriefLimit,parseFeedMotionPlan,validFeedMotionPlan,feedMotionRatio,feedMotionSources,type FeedMotionPlan} from './feed-motion-plan';

export type FeedDraft=ShortformDraft & {feedVersion:1;logo?:File;plan?:FeedMotionPlan;submitted?:true;motionSeconds?:typeof feedMotionSeconds;motionFile?:File;finished?:File};
export type FeedAccess={assistant?:{available:boolean;reason?:string};feedMotionVideo?:{available:boolean;credits?:number};wallet?:{unlimited?:boolean;credits?:{available:number}}};
export const freshFeed=():FeedDraft=>({...createShortformDraft('4:5'),feedVersion:1,motion:'still',cta:[]});
export function restoreFeed(raw:ShortformDraft|undefined):FeedDraft{
 if(!raw)return freshFeed();
 const next=raw as FeedDraft;
 return {...freshFeed(),title:typeof raw.title==='string'?raw.title.slice(0,80):'',highlights:typeof raw.highlights==='string'?raw.highlights.slice(0,feedMotionBriefLimit):'',sources:Array.isArray(raw.sources)?raw.sources:[],
 ...(next.feedVersion===1?{logo:next.logo instanceof File?next.logo:undefined,plan:validFeedMotionPlan(next.plan)?next.plan:undefined,submitted:next.submitted===true&&validFeedMotionPlan(next.plan)?true:undefined,motionSeconds:next.motionSeconds===feedMotionSeconds?feedMotionSeconds:undefined,motionFile:next.motionFile instanceof File?next.motionFile:undefined,finished:next.finished instanceof File?next.finished:undefined}: {})};
}
export function feedIssue(d:FeedDraft){
 if(!d.title.trim())return 'FEED_TITLE_REQUIRED';
 if(!d.sources.length)return 'FEED_MEDIA_REQUIRED';
 if(d.highlights.length>feedMotionBriefLimit)return 'FEED_BRIEF_TOO_LONG';
 if(d.sources.length>8||d.sources.some(s=>!s.file?.size||s.file.size>shortformLimits.fileBytes))return 'SHORTFORM_FILE_SIZE';
 if(d.sources.reduce((n,s)=>n+s.file.size,0)>shortformLimits.totalBytes)return 'SHORTFORM_TOO_LARGE';
 // Keep space for one generated motion clip in the final composition.
 if(d.sources.some(s=>s.kind==='image')&&d.sources.filter(s=>s.kind==='video').reduce((n,s)=>n+s.file.size,0)>20*1024*1024)return 'FEED_VIDEO_SPACE';
 return '';
}
export function feedNeedsMotion(d:FeedDraft){return d.sources.some(s=>s.kind==='image')&&!d.motionFile;}
export function feedClipSeconds(d:FeedDraft){return d.submitted?d.motionSeconds??legacyFeedMotionSeconds:feedMotionSeconds;}
export function feedQuote(d:FeedDraft,status:FeedAccess){
 if(!feedNeedsMotion(d)||d.submitted)return 0;
 if(!status.feedMotionVideo?.available)return undefined;
 if(status.wallet?.unlimited)return 0;
 const price=status.feedMotionVideo.credits;
 return price!==undefined&&Number.isSafeInteger(price)&&price>0?price:undefined;
}
export async function feedAccess(signal:AbortSignal){return apiRequest<FeedAccess>('/api/status',undefined,signal);}
function identity(owner:string,signal:AbortSignal){signal.throwIfAborted();if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');}
async function seekSample(visual:HTMLVideoElement,target:number,signal:AbortSignal){
 if(!Number.isFinite(target)||Math.abs(visual.currentTime-target)<.05)return;
 await new Promise<void>((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);visual.removeEventListener('seeked',done);visual.removeEventListener('error',fail);};
  const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error('SHORTFORM_UNREADABLE'));},abort=()=>{cleanup();reject(signal.reason);};
  const timer=setTimeout(fail,10000);
  signal.addEventListener('abort',abort,{once:true});visual.addEventListener('seeked',done,{once:true});visual.addEventListener('error',fail,{once:true});
  if(signal.aborted){abort();return;}visual.currentTime=target;
 });
}
function visualSample(scene:LoadedVideoScene):FeedVisualSample{
 const visual=scene.visual,width=visual instanceof HTMLVideoElement?visual.videoWidth:visual.naturalWidth,height=visual instanceof HTMLVideoElement?visual.videoHeight:visual.naturalHeight;
 const canvas=document.createElement('canvas');canvas.width=24;canvas.height=24;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('SHORTFORM_CANVAS');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,24,24);ctx.drawImage(visual,0,0,24,24);
 const pixels=ctx.getImageData(0,0,24,24).data;let sum=0;
 for(let i=0;i<pixels.length;i+=4)sum+=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;
 return {width,height,luminance:sum/(pixels.length/4)};
}
export async function planFeed(d:FeedDraft,language:'ko'|'en',owner:string,signal:AbortSignal,assistantAvailable=true):Promise<FeedMotionPlan>{
 const scenes:LoadedVideoScene[]=[],extras:LoadedVideoScene[]=[];
 try{
  for(const source of d.sources){identity(owner,signal);scenes.push(await loadVideoScene({kind:source.kind,name:source.name,media:source.file},signal));}
  const references=scenes.map(s=>referenceJpeg(s.visual,1024));
  const samples=scenes.map(visualSample),requestId=crypto.randomUUID();
  const local=()=>fallbackFeedPlan({title:d.title,details:d.highlights,samples,references,requestId});
  if(!assistantAvailable){identity(owner,signal);return local();}
  // Inspect a second sampled frame of uploaded clips when there is room;
  // actual original clips are used in the final MP4, not sent as full videos.
  const maxExtras=10-scenes.length-(d.logo?1:0);
  const sampleIndices:number[]=[];
  for(const [i,scene] of scenes.entries()){
   if(extras.length>=maxExtras)break;
   if(scene.visual instanceof HTMLVideoElement){
    await seekSample(scene.visual,Math.min(scene.visual.duration*.5,6),signal);
    const preview=referenceJpeg(scene.visual,512);
    extras.push(await loadVideoScene({kind:'image',name:'video-frame.jpg',media:preview},signal));sampleIndices.push(i+1);
    await seekSample(scene.visual,0,signal);
   }
  }
  if(d.logo)extras.push(await loadVideoScene({kind:'image',name:d.logo.name,media:d.logo},signal));
  identity(owner,signal);
  const draft=videoDraft([],{kind:'product',style:'product',title:d.title.trim(),description:d.highlights.trim(),emphasis:'',contact:''});
  const brief={...promptBrief({...draft,ratio:'16:9',aiMusic:false,aiVoice:false},feedMotionSeconds),field:feedMotionField,highlight:'Source reference types in order: '+d.sources.map(s=>s.kind).join(',')+'. Extra sampled frames from source indices: '+sampleIndices.join(',')+'. '+(d.logo?'Last reference is the fixed company logo.':'No company logo attached.')};
  try{
   const idea=await requestVideoPrompt(brief,[...scenes,...extras],language,signal);
   identity(owner,signal);
   return parseFeedMotionPlan(idea,d.highlights,references,requestId);
  }catch(e){
   identity(owner,signal);
   if(e instanceof ApiRequestFailure&&e.status===503&&canUseFeedFallback(e.code)||e instanceof ApiRequestFailure&&e.status===429&&canUseFeedFallback(e.code)||e instanceof Error&&['FEED_PLAN_INVALID','INVALID_VIDEO_PROMPT'].includes(e.message))return local();
   throw e;
  }
 }finally{for(const scene of [...scenes,...extras])scene.dispose();}
}
export async function generateFeedMotion(d:FeedDraft,plan:FeedMotionPlan,credits:number,owner:string,signal:AbortSignal,progress:(value:string)=>void){
 identity(owner,signal);
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');
 const ratio=feedMotionRatio(plan.layout),seconds=feedClipSeconds(d);
 const references=plan.references.map((media,i)=>({name:'reference-'+(i+1)+'.jpg',kind:'image' as const,media}));
 // Give original photos priority over extracted frames when Gemini selects its three references.
 const sources=[...references.filter((_,i)=>d.sources[i]?.kind==='image'),...references.filter((_,i)=>d.sources[i]?.kind!=='image')];
 const base={...videoDraft(sources,{kind:plan.kind,style:plan.kind==='product'?'product':'service',title:d.title.trim(),description:d.highlights.trim(),emphasis:'',contact:''}),ratio,aiMusic:false,aiVoice:false};
 const draft={...base,review:{briefKey:JSON.stringify(promptBrief(base,seconds)),sources,shots:plan.shots,captions:['','',''] as [string,string,string],showCaptions:false,music:false,voice:false,musicMood:'',narration:'',contact:''}};
 const blob=await requestAiVideo(draft,seconds,signal,progress,[],credits,undefined,plan.requestId,d.submitted===true,'feed-motion');
 identity(owner,signal);
 return new File([blob],'aiadcast-motion-'+plan.requestId.slice(0,8)+'.mp4',{type:'video/mp4'});
}
export async function checkFeedOverlay(d:FeedDraft,signal:AbortSignal){
 if(!validFeedMotionPlan(d.plan))throw Error('FEED_PLAN_INVALID');
 return createFeedMotionOverlay({layout:d.plan.layout,title:d.title.trim(),subtitle:d.plan.subtitle,logo:d.logo,signal});
}
export async function composeFeed(d:FeedDraft,owner:string,signal:AbortSignal){
 identity(owner,signal);
 if(!validFeedMotionPlan(d.plan))throw Error('FEED_PLAN_INVALID');
 const generated=d.motionFile?await readShortformSource(d.motionFile,signal):undefined;
 if(generated&&(generated.kind!=='video'||!generated.mediaDuration||Math.abs(generated.mediaDuration-feedClipSeconds(d))>.6))throw Error('FEED_MOTION_DURATION');
 if(d.sources.some(s=>s.kind==='image')&&!generated)throw Error('FEED_MOTION_REQUIRED');
 const sources=feedMotionSources(d.sources,generated);
 if(!sources.length||sources.length>8||sources.some(s=>s.duration<1)||sources.reduce((n,s)=>n+s.file.size,0)>shortformLimits.totalBytes)throw Error('SHORTFORM_TOO_LARGE');
 const overlay=await checkFeedOverlay(d,signal);
 const draft:ShortformDraft={...createShortformDraft('4:5'),title:d.title.trim(),highlights:d.plan.subtitle,layout:d.plan.layout,motion:'still',sound:true,sources,cta:[]};
 const file=await renderShortform(draft,signal,undefined,overlay);
 identity(owner,signal);return file;
}
