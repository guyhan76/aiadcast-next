import {apiRequest,ApiRequestFailure} from './generation-client';
import {storageNamespace} from './beta-session';
import {hex,order,waitFor} from './detail-studio/client';
import {createShortformDraft,type ShortformDraft} from './shortform';
import {readShortformSource} from './shortform-media';
import {renderShortform} from './shortform-render';
import {ctaLabel} from './feed-motion-copy';
import {defaultRecipe,feedRecipe,recipeFeedPlan} from './feed-motion-fallback';
import {composeFeed,freshFeed,generateFeedMotion,type FeedDraft} from './feed-motion-create';
import {feedMotionSeconds} from './video-duration';
import {localProposal,motionDirection,motionLimits,readProposal,type MotionDirectionId,type MotionFacts,type MotionProposal} from './motion-directions';
import {cutLayers} from './motion-layers';
import {drawMotionAd,motionFonts,type MotionAd,type MotionAssets,type MotionCopy,type MotionStill} from './motion-ad-scene';
import {encodeMotionAd} from './motion-ad-encode';

export type MotionStep='info'|'proposal'|'still'|'done';
/** 부품·재료는 고객이 고른 것만 이미지와 화면에 나온다. */
export type MotionPartChoice={name:string;text:string;on:boolean};
export type MotionDraft={
 version:1;motionVersion:1;sources:[];cta:[];step:MotionStep;photos:string[];logo?:File;facts:MotionFacts;
 proposal?:MotionProposal;parts?:MotionPartChoice[];copy?:MotionCopy;
 /** 주문 번호는 보내기 전에 저장한다. 응답이 끊겨도 같은 번호로만 다시 확인한다. */
 stillOrder?:string;stillId?:string;still?:MotionStill;
 videoOrder?:string;clip?:File;clipPlan?:FeedDraft['plan'];video?:File;videoPaid?:true;
};
export type MotionAccess={motionAd?:{available:boolean;stillCredits:number|null;videoCredits:number};feedMotionVideo?:{available:boolean;credits?:number};wallet?:{unlimited?:boolean;credits?:{available:number}}};
export const freshMotion=():MotionDraft=>({version:1,motionVersion:1,sources:[],cta:[],step:'info',photos:[],facts:{name:'',points:'',offer:'',mood:''}});
export function restoreMotion(raw:unknown):MotionDraft{
 const d=raw as MotionDraft|undefined;
 if(d?.motionVersion!==1||!Array.isArray(d.photos)||!d.facts)return freshMotion();
 // 필요한 자료가 빠진 단계로는 돌아가지 않는다.
 const step:MotionStep=d.step==='done'&&d.video&&d.still?'done':['still','done'].includes(d.step)&&d.still&&d.proposal&&d.copy?'still':d.proposal&&d.copy?'proposal':'info';
 return {...d,step};
}
export const asStored=(d:MotionDraft)=>d as unknown as ShortformDraft;
export const motionAccess=(signal:AbortSignal)=>apiRequest<MotionAccess>('/api/status',undefined,signal);
export const isVideoDirection=(id:MotionDirectionId)=>motionDirection(id)?.scene==='video';
export const isLayers=(id:MotionDirectionId)=>motionDirection(id)?.scene==='layers';

export async function photoJpeg(src:string,edge:number,maxLength:number):Promise<string>{
 try{
  const img=new Image();img.src=src;await img.decode();
  for(let size=edge,quality=.86;;size=Math.round(size*.8),quality=Math.max(.6,quality-.06)){
   const k=Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
   const g=c.getContext('2d');if(!g)throw Error('SHORTFORM_CANVAS');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
   const data=c.toDataURL('image/jpeg',quality);if(data.length<=maxLength)return data;
   if(size<200)throw Error('SHORTFORM_FILE_SIZE');
  }
 }catch(e){throw e instanceof Error&&/^SHORTFORM/.test(e.message)?e:Error('SHORTFORM_UNREADABLE');}
}
export function motionIssue(d:MotionDraft){
 return !d.photos.length?'MOTION_PHOTO':!d.facts.name.trim()?'MOTION_NAME':!d.facts.points.trim()?'MOTION_POINTS':'';
}
/** 제안은 무료다. AI를 쓸 수 없으면 고객이 적은 내용만으로 기본 제안을 만든다. */
export async function proposeMotionAd(d:MotionDraft,language:'ko'|'en',signal:AbortSignal,direction?:MotionDirectionId):Promise<{proposal:MotionProposal;limited:boolean}>{
 const photos=await Promise.all(d.photos.map(p=>photoJpeg(p,768,390_000)));signal.throwIfAborted();
 try{
  const r=await apiRequest<{proposal:unknown}>('/api/motion-ads/proposals',{requestId:'mpr'+hex(16),language,facts:d.facts,photos,...(direction?{direction}:{})},AbortSignal.any([signal,AbortSignal.timeout(95_000)]));
  const proposal=readProposal(r.proposal,d.facts);
  if(proposal)return {proposal,limited:false};
 }catch(e){
  if(signal.aborted||e instanceof Error&&e.message==='SESSION_CHANGED'||e instanceof ApiRequestFailure&&e.status===401)throw e;
  if(e instanceof ApiRequestFailure&&e.code==='MOTION_PROPOSAL_LIMIT')return {proposal:localProposal(d.facts,direction),limited:true};
 }
 return {proposal:localProposal(d.facts,direction),limited:false};
}
const money=/\d[\d,.]*\s*(?:만\s*)?원|[₩$€]\s*\d[\d,.]*/;
export function startCopy(p:MotionProposal,f:MotionFacts,language:'ko'|'en'):MotionCopy{
 return {title:[...p.title],points:p.points.map(q=>({...q})),price:(money.exec(f.offer)??money.exec(f.points))?.[0]??'',cta:ctaLabel(p.cta,false,language)};
}
export const startParts=(p:MotionProposal):MotionPartChoice[]|undefined=>isLayers(p.direction)?p.parts.map(q=>({name:q.name,text:q.text,on:q.given})):undefined;
export const chosenParts=(d:MotionDraft)=>(d.parts??[]).filter(p=>p.on&&p.name.trim()).slice(0,motionLimits.parts);
/** 화면에 나올 문구. 층 연출은 고른 부품 이름이 곧 문구다. */
export function finalCopy(d:MotionDraft):MotionCopy{
 const copy=d.copy!;
 return isLayers(d.proposal!.direction)?{...copy,points:chosenParts(d).map(p=>({label:p.name.trim(),value:'',text:p.text}))}:{...copy,points:copy.points.filter(p=>p.label.trim())};
}
export async function orderMotionStill(d:MotionDraft,credits:number,signal:AbortSignal):Promise<MotionStill>{
 const p=d.proposal!,photos=await Promise.all(d.photos.map(f=>photoJpeg(f,1536,3_000_000)));signal.throwIfAborted();
 return order<MotionStill>({mode:'motion-still',requestId:d.stillOrder!,facts:d.facts,direction:p.direction,parts:isLayers(p.direction)?chosenParts(d).map(q=>q.name.trim()):[],
  points:finalCopy(d).points.map(q=>q.label).slice(0,motionLimits.pointCount),dark:p.theme.dark,brief:p.still,photos},credits,signal,8*60_000);
}
export const recoverMotionStill=(id:string,signal:AbortSignal)=>waitFor<MotionStill>(id,signal,8*60_000);
export const newStillOrder=()=>'mst'+hex(16);
export const newVideoOrder=()=>'mvd'+hex(16);

export async function motionAssets(d:MotionDraft):Promise<MotionAssets>{
 const load=async(src:string)=>{const i=new Image();i.src=src;await i.decode();return i;};
 const photos=await Promise.all(d.still!.images.map(load));
 let logo:HTMLImageElement|undefined;
 if(d.logo){const url=URL.createObjectURL(d.logo);try{logo=await load(url);}finally{URL.revokeObjectURL(url);}}
 let layers:MotionAssets['layers'];
 if(isLayers(d.proposal!.direction)){layers=cutLayers(photos[0],chosenParts(d).length);if(!layers)throw Error('MOTION_LAYERS');}
 return {photos,layers,logo};
}
export function motionAd(d:MotionDraft,t:(ko:string,en:string)=>string):MotionAd{
 return {proposal:d.proposal!,copy:finalCopy(d),still:d.still!,wet:/세차|청소|세탁|세척|wash|clean/i.test(d.facts.name+d.facts.points),
  labels:{before:t('작업 전','Before'),after:t('작업 후','After'),staged:t('연출 이미지','Staged image'),review:t('실제 고객 후기','Real customer review')}};
}
const allText=(ad:MotionAd)=>[...ad.copy.title,...ad.copy.points.flatMap(p=>[p.label,p.value,p.text]),ad.copy.price,ad.copy.cta].join('');
export async function drawMotionStill(canvas:HTMLCanvasElement,ad:MotionAd,assets:MotionAssets,at:number){
 await motionFonts(allText(ad));
 const full=document.createElement('canvas');full.width=1080;full.height=1920;const ctx=full.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
 drawMotionAd(ctx,ad,assets,at);
 const out=canvas.getContext('2d')!;out.imageSmoothingQuality='high';out.drawImage(full,0,0,canvas.width,canvas.height);
}

type VideoOrder={state:'reserved'|'completed'|'released';credits:number};
const videoPath=(id:string,action='')=>'/api/motion-ads/videos/'+id+(action&&'/'+action);
/** 기기에서 영상을 그린다. 서버에 먼저 크레딧을 맡기고, 완성된 뒤에만 차감한다. 이미 결제한 영상의 글자 수정은 무료다. */
export async function makeCanvasVideo(d:MotionDraft,ad:MotionAd,credits:number,signal:AbortSignal,hooks:{progress:(n:number)=>void;drawn:(file:File)=>Promise<void>;released:()=>void}):Promise<File>{
 const owner=storageNamespace(),id=d.videoOrder!;
 const same=()=>{signal.throwIfAborted();if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');};
 let state:VideoOrder['state']='completed';
 if(!d.videoPaid){
  try{state=(await apiRequest<VideoOrder>('/api/motion-ads/videos',{requestId:id,stillId:d.stillId,expectedCredits:credits},signal)).state;}
  catch(e){
   // 거절된 주문이 확실하면 그대로 알리고, 응답만 끊겼으면 같은 번호로 접수됐는지 확인한다.
   if(signal.aborted)throw e;
   if(e instanceof ApiRequestFailure&&e.status<500){if(e.status!==401)hooks.released();throw e;}
   state=(await apiRequest<VideoOrder>(videoPath(id),undefined,signal)).state;}
  if(state==='released'){hooks.released();throw Error('MOTION_ORDER_RELEASED');}
 }
 let file:File;
 try{
  same();const assets=await motionAssets(d);await motionFonts(allText(ad));
  file=await encodeMotionAd((ctx,t)=>drawMotionAd(ctx,ad,assets,t),signal,hooks.progress);
  if(file.type!=='video/mp4'){
   // MP4를 만들지 못하는 브라우저: 서버가 형식만 바꾼다.
   const source=await readShortformSource(file,signal),blank=()=>{const c=document.createElement('canvas');c.width=720;c.height=1280;return c;};
   file=await renderShortform({...createShortformDraft('9:16'),title:ad.copy.title.join(' ').slice(0,80),layout:'feed-full',motion:'still',sources:[{...source,duration:Math.min(8,source.mediaDuration??8)}]},signal,undefined,{base:blank(),full:blank(),cues:[]});
  }
  same();
 }catch(e){
  if(state==='reserved')await apiRequest(videoPath(id,'cancel'),{}).then(()=>hooks.released()).catch(()=>{});// 응답이 없으면 하루 뒤 자동으로 돌아온다.
  throw e;
 }
 await hooks.drawn(file);
 if(state==='reserved')await confirmVideo(id,signal);
 return file;
}
export async function confirmVideo(id:string,signal:AbortSignal){
 const r=await apiRequest<VideoOrder>(videoPath(id,'complete'),{},signal);
 if(r.state!=='completed')throw Error('MOTION_ORDER_RELEASED');
}

/** 살아있는 장면형은 확인한 이미지를 첫 장면으로 삼아 AI 영상을 주문한다. 글자는 앱이 얹는다. */
export function livingDraft(d:MotionDraft,language:'ko'|'en'):FeedDraft{
 const copy=finalCopy(d),service=d.proposal!.cta==='book';
 return {...freshFeed(),title:copy.title.filter(Boolean).join('\n'),highlights:copy.points.map(p=>[p.label,p.value].filter(Boolean).join(' ')).join('\n'),price:copy.price.slice(0,40),
  ctaChoice:!copy.cta?'none':(['buy','book','more'] as const).find(c=>ctaLabel(c,service,language)===copy.cta)??'more',logo:d.logo,plan:d.clipPlan,motionSeconds:feedMotionSeconds};
}
export async function stillFile(d:MotionDraft){
 const blob=await(await fetch(d.still!.images[0])).blob();
 return new File([blob],'motion-still.jpg',{type:'image/jpeg'});
}
export async function livingPlan(d:MotionDraft):Promise<NonNullable<FeedDraft['plan']>>{
 const reference=await photoJpeg(d.still!.images[0],1600,1_150_000);
 return recipeFeedPlan({recipe:feedRecipe({title:d.facts.name,details:d.facts.points})??defaultRecipe,details:d.facts.points,references:[reference],requestId:crypto.randomUUID()});
}
export async function makeLivingClip(d:MotionDraft,credits:number,recover:boolean,language:'ko'|'en',signal:AbortSignal){
 const source=await readShortformSource(await stillFile(d),signal);
 return generateFeedMotion({...livingDraft(d,language),sources:[source],...(recover?{submitted:true as const}:{})},d.clipPlan!,credits,storageNamespace(),signal,()=>{});
}
export async function composeLiving(d:MotionDraft,language:'ko'|'en',signal:AbortSignal){
 const source=await readShortformSource(await stillFile(d),signal);
 return composeFeed({...livingDraft(d,language),sources:[source],submitted:true,motionFile:d.clip},storageNamespace(),signal,language);
}
