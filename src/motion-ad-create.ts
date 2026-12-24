import {apiRequest,ApiRequestFailure} from './generation-client';
import {storageNamespace} from './beta-session';
import {hex,order,waitFor} from './detail-studio/client';
import {createShortformDraft,type ShortformDraft} from './shortform';
import {readShortformSource} from './shortform-media';
import {renderShortform} from './shortform-render';
import {ctaLabel} from './feed-motion-copy';
import {freshFeed,generateFeedMotion} from './feed-motion-create';
import {feedMotionSeconds,validFeedMotionPlan,type FeedMotionPlan} from './feed-motion-plan';
import {localProposal,motionLimits,posterFilm,readProposal,type MotionDirectionId,type MotionFacts,type MotionPoint,type MotionProposal} from './motion-directions';
import {drawPoster,logoLayer,splitPoster,type PosterBlock,type PosterLayer} from './motion-poster';
import {applyEdits,editedCopy,hasEdits,type PosterEdits} from './poster-edits';
import {encodePoster} from './motion-ad-encode';

export type MotionStep='info'|'proposal'|'still'|'done';
/** 부품·재료는 고객이 고른 것만 이미지에 나온다. */
export type MotionPartChoice={name:string;text:string;on:boolean};
/** 광고에 인쇄되는 글자 전부. */
export type MotionCopy={eyebrow:string;title:[string,string];sub:string;points:MotionPoint[];price:string;badge:string;cta:string};
/** 글자까지 디자인된 광고(poster)와 글자만 걷어 낸 같은 사진(plate). blocks 는 글자 덩어리의 자리다. */
export type MotionStill={poster:string;plate:string;width:number;height:number;blocks:PosterBlock[];review:boolean};
export type MotionDraft={
 version:1;motionVersion:2;sources:[];cta:[];step:MotionStep;photos:string[];logo?:File;facts:MotionFacts;
 proposal?:MotionProposal;parts?:MotionPartChoice[];copy?:MotionCopy;
 /** 주문 번호는 보내기 전에 저장한다. 응답이 끊겨도 같은 번호로만 다시 확인한다. */
 stillOrder?:string;stillId?:string;still?:MotionStill;/** 고객이 직접 고친 글자·버튼. */edits?:PosterEdits;/** 이미지를 말로 고쳐 달라고 한 내용. 주문이 끝나면 지운다. */fix?:string;/** 움직임에 대한 바람. */wish?:string;/** 이미지를 주문할 때의 로고. 그 뒤에 바꾼 로고는 새 이미지에만 들어간다. */stillLogo?:File;pendingLogo?:File;
 clipPlan?:FeedMotionPlan;clip?:File;/** 움직임을 바꾸는 동안 지키는 이전 영상. */lastClip?:File;video?:File;
};
export type MotionAccess={motionAd?:{available:boolean;stillCredits:number|null};feedMotionVideo?:{available:boolean;credits?:number};wallet?:{unlimited?:boolean;credits?:{available:number}}};
export const freshMotion=():MotionDraft=>({version:1,motionVersion:2,sources:[],cta:[],step:'info',photos:[],facts:{name:'',points:'',offer:'',mood:''}});
export function restoreMotion(raw:unknown):MotionDraft{
 const d=raw as MotionDraft|undefined;
 if(d?.motionVersion!==2||!Array.isArray(d.photos)||!d.facts)return freshMotion();
 // 필요한 자료가 빠진 단계로는 돌아가지 않는다.
 const step:MotionStep=d.step==='done'&&d.video&&d.clip&&d.still?'done':['still','done'].includes(d.step)&&d.still&&d.proposal&&d.copy?'still':d.proposal&&d.copy?'proposal':'info';
 return {...d,step};
}
export const asStored=(d:MotionDraft)=>d as unknown as ShortformDraft;
export const motionAccess=(signal:AbortSignal)=>apiRequest<MotionAccess>('/api/status',undefined,signal);
/** 부품이나 재료를 골라야 하는 연출. */
export const usesParts=(id:MotionDirectionId)=>id==='explode'||id==='gather';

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
  const r=await apiRequest<{proposal:unknown}>('/api/motion-ads/proposals',{requestId:'mpr'+hex(16),language,facts:d.facts,photos,...(direction?{direction}:{})},AbortSignal.any([signal,AbortSignal.timeout(150_000)]));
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
 return {eyebrow:p.eyebrow,title:[...p.title],sub:p.sub,points:p.points.map(q=>({...q})),price:(money.exec(f.offer)??money.exec(f.points))?.[0]??'',badge:p.badge,cta:ctaLabel(p.cta,false,language)};
}
export const startParts=(p:MotionProposal):MotionPartChoice[]|undefined=>usesParts(p.direction)?p.parts.map(q=>({name:q.name,text:q.text,on:q.given})):undefined;
export const chosenParts=(d:MotionDraft)=>(d.parts??[]).filter(p=>p.on&&p.name.trim()).slice(0,motionLimits.parts);
export async function orderMotionStill(d:MotionDraft,credits:number,signal:AbortSignal):Promise<MotionStill>{
 const p=d.proposal!,copy=d.fix&&d.still?copyForFix(d):d.copy!,photos=await Promise.all(d.photos.map(f=>photoJpeg(f,1536,d.fix?2_400_000:3_000_000)));signal.throwIfAborted();
 // 고쳐 달라는 주문은 지금 화면에 보이는 광고를 함께 보낸다. 로고는 앱이 얹으므로 빼고 보낸다.
 let revise={};
 if(d.fix&&d.still){const c=document.createElement('canvas');await drawFinishedPoster(c,{...d,stillLogo:undefined});revise={fix:d.fix,base:await photoJpeg(c.toDataURL('image/jpeg',.95),2048,3_000_000)};signal.throwIfAborted();}
 const {film:_,...art}=p.art;
 return order<MotionStill>({mode:'motion-still',requestId:d.stillOrder!,facts:d.facts,direction:p.direction,parts:usesParts(p.direction)?chosenParts(d).map(q=>q.name.trim()):[],
  copy:{...copy,points:copy.points.filter(q=>q.label.trim())},art,logo:!!d.logo,photos,...revise},credits,signal,8*60_000);
}
export const recoverMotionStill=(id:string,signal:AbortSignal)=>waitFor<MotionStill>(id,signal,8*60_000);
export const newStillOrder=()=>'mst'+hex(16);

const load=async(src:string)=>{const i=new Image();i.src=src;await i.decode();return i;};
async function logoFor(d:MotionDraft):Promise<PosterLayer[]>{
 if(!d.stillLogo)return [];
 const url=URL.createObjectURL(d.stillLogo);
 try{return [logoLayer(await load(url),d.still!.width,d.still!.height)];}finally{URL.revokeObjectURL(url);}
}
/** 확인 화면과 이미지 저장에 쓰는 완성 광고. 로고는 앱이 원본 그대로 얹는다. */
export async function drawFinishedPoster(canvas:HTMLCanvasElement,d:MotionDraft){
 const edited=hasEdits(d.edits),poster=await load(edited?d.still!.plate:d.still!.poster),layers=[...await logoFor(d),...(edited?await applyEdits(splitPoster(await load(d.still!.poster),poster,d.still!.blocks),d.edits,d.still!.width,d.still!.height):[])];
 canvas.width=d.still!.width;canvas.height=d.still!.height;
 const c=canvas.getContext('2d');if(!c)throw Error('SHORTFORM_CANVAS');
 drawPoster(c,poster,poster.naturalWidth,poster.naturalHeight,layers,feedMotionSeconds);
}
export async function posterFile(d:MotionDraft){
 const canvas=document.createElement('canvas');await drawFinishedPoster(canvas,d);
 const blob=await new Promise<Blob|null>(done=>canvas.toBlob(done,'image/png'));if(!blob)throw Error('SHORTFORM_CANVAS');
 return new File([blob],'aiadcast-'+(d.stillId??'poster').slice(-8)+'.png',{type:'image/png'});
}

/** 편집 화면이 쓰는 사진과 글자 층. */
export async function posterLayers(d:MotionDraft){
 const [poster,plate]=await Promise.all([load(d.still!.poster),load(d.still!.plate)]);
 return {plate,logo:await logoFor(d),layers:splitPoster(poster,plate,d.still!.blocks)};
}
/** 말로 고쳐 달라고 할 때 쓰는 문구. 화면에서 고친 글자를 이어받는다. */
export const copyForFix=(d:MotionDraft)=>editedCopy(d.still!.blocks,d.copy!,d.edits);

/** 글자를 걷어 낸 사진을 첫 장면으로 삼아 AI 영상을 주문하는 내용. */
export async function clipPlan(d:MotionDraft):Promise<FeedMotionPlan>{
 const p=d.proposal!,reference=await photoJpeg(d.still!.plate,1280,1_150_000);
 // 글자를 늘리거나 옮겼으면 실제로 보이는 자리를 비워 달라고 한다.
 const zones=hasEdits(d.edits)?await applyEdits((await posterLayers(d)).layers,d.edits,d.still!.width,d.still!.height):d.still!.blocks;
 const plan:FeedMotionPlan={version:1,requestId:crypto.randomUUID(),layout:'feed-center-light',kind:p.cta==='book'?'service':'product',shots:posterFilm(p.direction,p.art.film,zones,d.wish),subtitle:'',references:[reference],planningMode:'ai'};
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');
 return plan;
}
export async function makeClip(d:MotionDraft,credits:number,recover:boolean,signal:AbortSignal){
 const blob=await(await fetch(d.still!.plate)).blob(),source=await readShortformSource(new File([blob],'motion-still.jpg',{type:'image/jpeg'}),signal);
 return generateFeedMotion({...freshFeed(),title:d.facts.name.slice(0,80),highlights:d.facts.points,plan:d.clipPlan,motionSeconds:feedMotionSeconds,sources:[source],...(recover?{submitted:true as const}:{})},d.clipPlan!,credits,storageNamespace(),signal,()=>{});
}
/** 완성된 AI 영상 위에 광고의 글자를 차례로 올린다. 크레딧이 들지 않고, 실패해도 받은 영상으로 다시 할 수 있다. */
export async function composePoster(d:MotionDraft,signal:AbortSignal,progress:(n:number)=>void):Promise<File>{
 const owner=storageNamespace(),still=d.still!,same=()=>{signal.throwIfAborted();if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');};
 const poster=await load(still.poster),plate=await load(still.plate),layers=[...await logoFor(d),...await applyEdits(splitPoster(poster,plate,still.blocks),d.edits,still.width,still.height)];same();
 const file=await encodePoster(d.clip!,layers,plate,{settle:d.proposal!.direction!=='wipe'},signal,progress);same();
 if(file.type==='video/mp4')return file;
 // MP4를 만들지 못하는 브라우저: 서버가 형식만 바꾼다.
 const source=await readShortformSource(file,signal),blank=()=>{const c=document.createElement('canvas');c.width=720;c.height=1280;return c;};
 const mp4=await renderShortform({...createShortformDraft('9:16'),title:d.copy!.title.join(' ').slice(0,80),layout:'feed-full',motion:'still',sources:[{...source,duration:Math.min(feedMotionSeconds,source.mediaDuration??feedMotionSeconds)}]},signal,undefined,{base:blank(),full:blank(),cues:[]});
 same();return mp4;
}
