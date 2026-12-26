import {apiRequest,ApiRequestFailure} from './generation-client';
import {storageNamespace} from './beta-session';
import {hex,order,waitFor} from './detail-studio/client';
import {createShortformDraft,type ShortformDraft} from './shortform';
import {saveShortformDraft} from './shortform-storage';
import {readShortformSource} from './shortform-media';
import {renderShortform} from './shortform-render';
import {ctaLabel} from './feed-motion-copy';
import {requestedCallToAction} from './art-direction';
import {freshFeed,generateFeedMotion} from './feed-motion-create';
import {feedMotionSeconds,validFeedMotionPlan,type FeedMotionPlan} from './feed-motion-plan';
import {readFilmPlan,type FilmPlan,dealLine,localProposal,motionLimits,posterFilm,readProposal,priceLine,type MotionDirectionId,type MotionFacts,type MotionPoint,type MotionProposal} from './motion-directions';
import {drawPoster,logoLayer,posterRoles,splitPoster,type PosterBlock,type PosterLayer} from './motion-poster';
import {applyEdits,blockTexts,editedCopy,hasEdits,type PosterEdits} from './poster-edits';
import {encodePoster} from './motion-ad-encode';

export type MotionStep='info'|'proposal'|'still'|'done';
/** 부품·재료는 고객이 고른 것만 이미지에 나온다. */
export type MotionPartChoice={name:string;text:string;on:boolean};
/** 광고에 인쇄되는 글자 전부. */
export type MotionCopy={eyebrow:string;title:[string,string];sub:string;points:MotionPoint[];price:string;badge:string;cta:string};
/** 글자까지 디자인된 광고(poster)와 글자만 걷어 낸 같은 사진(plate). blocks 는 글자 덩어리의 자리다. */
export type MotionStill={poster:string;plate:string;width:number;height:number;blocks:PosterBlock[];/** 실제로 그려진 사진을 보고 다시 쓴 움직임. */film?:string;review:boolean};
/** 직접 찍은 영상에서 고른 8초와, 글자 디자인의 바탕이 되는 가운데 장면. */
export type OwnClip={clip:File;frame:string;from:number};
export type MotionDraft={
 /** 내 프로젝트에 남는 작업 번호. 새 결과를 주문하면 새 번호를 받아 앞의 결과를 지우지 않는다. */
 projectId?:string;/** 주문이 실패하면 돌아갈 앞 작업의 번호. */fromId?:string;
 version:1;motionVersion:2;sources:[];cta:[];step:MotionStep;photos:string[];logo?:File;facts:MotionFacts;
 proposal?:MotionProposal;parts?:MotionPartChoice[];copy?:MotionCopy;
 /** 주문 번호는 보내기 전에 저장한다. 응답이 끊겨도 같은 번호로만 다시 확인한다. */
 stillOrder?:string;stillId?:string;still?:MotionStill;/** 고치는 주문이 실패하면 되돌릴 제안. */proposalBefore?:MotionProposal;/** 고객이 직접 고친 글자·버튼. */edits?:PosterEdits;/** 이미지가 나오면 이어서 영상까지 만들기로 한 주문. */auto?:true;/** 이미지를 말로 고쳐 달라고 한 내용. 주문이 끝나면 지운다. */fix?:string;/** '어떻게 보여 줄까요?'에 적은 말. */wish?:string;/** 그중 장면에 이미 반영한 말. wish 와 다르면 아직 반영 전이다. */wished?:string;/** 만든 이미지로는 할 수 없어 이미지부터 다시 만들어야 하는 장면. */remake?:FilmPlan;/** 이미지를 주문할 때의 로고. 그 뒤에 바꾼 로고는 새 이미지에만 들어간다. */stillLogo?:File;pendingLogo?:File;
 /** 이미 만든 광고 이미지를 그대로 움직일 때의 그 이미지. 새 이미지는 주문하지 않는다. */source?:string;
 /** 입력 화면에서 붙인 직접 찍은 영상과, 지금 광고에 쓰인 영상. 고른 8초만 담는다. */attached?:OwnClip;own?:OwnClip;
 clipPlan?:FeedMotionPlan;clip?:File;/** 움직임을 바꾸는 동안 지키는 이전 영상. */lastClip?:File;video?:File;
};
export type MotionAccess={motionAd?:{available:boolean;stillCredits:number|null};feedMotionVideo?:{available:boolean;credits?:number};wallet?:{unlimited?:boolean;credits?:{available:number}}};
export const newMotionId=()=>'motion-'+hex(8);
export const motionSteps:MotionStep[]=['info','proposal','still','done'];
/** 자료가 있는 가장 뒤 단계. */
export const furthestStep=(d:MotionDraft):MotionStep=>d.video&&d.clip&&d.still?'done':d.source&&!d.still||d.still&&d.proposal&&d.copy?'still':d.proposal&&d.copy?'proposal':'info';
export const freshMotion=():MotionDraft=>({projectId:newMotionId(),version:1,motionVersion:2,sources:[],cta:[],step:'info',photos:[],facts:{name:'',points:'',offer:'',mood:''}});
export function restoreMotion(raw:unknown):MotionDraft{
 const d=raw as MotionDraft|undefined;
 if(d?.motionVersion!==2||!Array.isArray(d.photos)||!d.facts)return freshMotion();
 // 만든 것이 있으면 마지막에 보던 앞 단계가 아니라 완성된 결과를 연다. 이미 산 것을 다시 만들게 하지 않는다.
 return {...d,projectId:d.projectId??'motion-kept-'+(d.stillId??d.stillOrder??'draft'),step:furthestStep(d)};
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
/** 고객이 적은 말을 8초 장면으로 푼다. 이미지를 만든 뒤에는 그 이미지를 보고 판단한다. 문구는 바꾸지 않는다. */
export async function planWish(d:MotionDraft,onImage:boolean,language:'ko'|'en',signal:AbortSignal):Promise<FilmPlan>{
 const p=d.proposal!,sources=onImage?[d.still!.plate]:d.photos.slice(0,2),photos=await Promise.all(sources.map(s=>photoJpeg(s,768,390_000)));signal.throwIfAborted();
 const r=await apiRequest<{proposal:unknown}>('/api/motion-ads/proposals',{mode:'film-plan',requestId:'mpr'+hex(16),language,facts:{name:d.facts.name,points:d.facts.points.trim()||d.facts.name},wish:d.wish!.trim(),current:{scenes:p.scenes,film:(onImage&&d.still!.film||p.art.film).slice(0,motionLimits.art)},onImage,photos},AbortSignal.any([signal,AbortSignal.timeout(100_000)]));
 const plan=readFilmPlan(r.proposal);if(!plan)throw Error('MOTION_WISH_FAILED');
 return plan;
}
export function startCopy(p:MotionProposal,f:MotionFacts,language:'ko'|'en'):MotionCopy{
 const price=priceLine(f)||dealLine(p.direction==='offer'?f:{...f,points:''}),plain=(s:string)=>s.replace(/[^\p{L}\p{N}]/gu,'');
 // 버튼은 고객이 적어서 요청했을 때만 넣는다.
 const asked=requestedCallToAction([f.mood,f.points,f.offer].join('\n'));
 // 가격 자리에 이미 나온 할인·기간을 특징이나 스티커에서 되풀이하지 않는다.
 const words=(v:string)=>v.toLowerCase().match(/[\p{L}\p{N}.,%]+/gu)??[],told=(v:string)=>!!price&&!!v&&words(v).every(w=>plain(price).includes(plain(w)));
 const points=p.points.filter(q=>!told(q.value||[q.label,q.text].filter(Boolean).join(' ')));
 return {eyebrow:p.eyebrow,title:[...p.title],sub:p.sub,points:(points.length>=2?points:p.points).map(q=>({...q})),price,badge:told(p.badge)?'':p.badge,cta:!asked?'':asked==='requested'?ctaLabel(p.cta,false,language):asked};
}
export const startParts=(p:MotionProposal):MotionPartChoice[]|undefined=>usesParts(p.direction)?p.parts.map(q=>({name:q.name,text:q.text,on:q.given})):undefined;
export const chosenParts=(d:MotionDraft)=>(d.parts??[]).filter(p=>p.on&&p.name.trim()).slice(0,motionLimits.parts);
export async function orderMotionStill(d:MotionDraft,credits:number,signal:AbortSignal):Promise<MotionStill>{
 const p=d.proposal!,copy=d.fix&&d.still?copyForFix(d):d.copy!,photos=await Promise.all(d.photos.map(f=>photoJpeg(f,1536,d.fix?2_400_000:3_000_000)));signal.throwIfAborted();
 // 고쳐 달라는 주문은 지금 화면에 보이는 광고를 함께 보낸다. 로고는 앱이 얹으므로 빼고 보낸다.
 let revise={};
 if(d.fix&&d.still){const c=document.createElement('canvas');await drawFinishedPoster(c,{...d,stillLogo:undefined});revise={fix:d.fix,base:await photoJpeg(c.toDataURL('image/jpeg',.95),2048,3_000_000)};signal.throwIfAborted();}
 // 직접 찍은 영상은 그 장면을 그대로 두고 글자만 얹어 달라고 한다.
 else if(d.own){revise={footage:true,base:await photoJpeg(d.own.frame,2048,3_000_000)};signal.throwIfAborted();}
 const {film,...art}=p.art;
 return order<MotionStill>({mode:'motion-still',requestId:d.stillOrder!,facts:d.facts,direction:p.direction,parts:usesParts(p.direction)?chosenParts(d).map(q=>q.name.trim()):[],
  copy:{...copy,points:copy.points.filter(q=>q.label.trim())},art,film,...(!d.own&&p.camera?{camera:p.camera}:{}),...(!d.own&&p.people?{people:p.people}:{}),...(!d.own&&(d.wished||d.remake)?{wished:true}:{}),logo:!!d.logo,photos,...revise},credits,signal,8*60_000);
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
 const edited=hasEdits(d.edits)||!!d.source||!!d.own,poster=await load(edited?d.still!.plate:d.still!.poster),scene=d.own?await load(d.own.frame):poster,layers=[...await logoFor(d),...(edited?await applyEdits(splitPoster(await load(d.still!.poster),poster,d.still!.blocks),d.edits,d.still!.width,d.still!.height,printed(d)):[])];
 canvas.width=d.still!.width;canvas.height=d.still!.height;
 const c=canvas.getContext('2d');if(!c)throw Error('SHORTFORM_CANVAS');
 drawPoster(c,scene,scene.naturalWidth,scene.naturalHeight,layers,feedMotionSeconds);
}
/** 앱은 aiadcast-<16진수 8자리>-<두 자리> 이름의 파일만 사진첩에 넣는다. */
export async function posterFile(d:MotionDraft){
 const canvas=document.createElement('canvas');await drawFinishedPoster(canvas,d);
 const blob=await new Promise<Blob|null>(done=>canvas.toBlob(done,'image/png'));if(!blob)throw Error('SHORTFORM_CANVAS');
 return new File([blob],'aiadcast-'+crypto.randomUUID().slice(0,8)+'-01.png',{type:'image/png'});
}

/** 광고에 인쇄된 원래 글자. 고친 글자를 원래 모양에 맞춰 쓸 때 견준다. */
const printed=(d:MotionDraft)=>d.copy?blockTexts(d.still!.blocks,d.copy):undefined;
/** 편집 화면이 쓰는 사진과 글자 층. */
export async function posterLayers(d:MotionDraft){
 const [poster,plate]=await Promise.all([load(d.still!.poster),load(d.still!.plate)]);
 return {plate:d.own?await load(d.own.frame):plate,logo:await logoFor(d),layers:splitPoster(poster,plate,d.still!.blocks)};
}
/** 말로 고쳐 달라고 할 때 쓰는 문구. 화면에서 고친 글자를 이어받는다. */
export const copyForFix=(d:MotionDraft)=>editedCopy(d.still!.blocks,d.copy!,d.edits);

/** 영상 AI는 9:16만 만든다. 4:5 광고는 위아래를 사진을 뒤집어 이어 붙여 채우고, 완성할 때 가운데만 쓴다. */
async function tallPlate(still:MotionStill):Promise<{src:string;top:number;part:number}>{
 const full=Math.round(still.width*16/9);if(full-still.height<still.height*.02)return {src:still.plate,top:0,part:1};
 const img=await load(still.plate),c=document.createElement('canvas');c.width=still.width;c.height=full;const g=c.getContext('2d');if(!g)throw Error('SHORTFORM_CANVAS');
 const top=Math.round((full-still.height)/2);
 for(const y of [top,top+still.height*2]){g.setTransform(1,0,0,-1,0,y);g.drawImage(img,0,0,still.width,still.height);}
 g.setTransform(1,0,0,1,0,0);g.drawImage(img,0,top,still.width,still.height);
 return {src:c.toDataURL('image/jpeg',.92),top:top/full,part:still.height/full};
}
/** 영상으로 만들 수 있는 이미지 비율. */
export const movable=(format:string)=>format==='9:16'||format==='4:5';
/** 만든 광고 이미지를 모션 작업으로 옮긴다. 다음 화면에서 글자를 무료로 나누고, 고객이 확인한 뒤 영상을 주문한다. */
export async function startFromAd(image:string,facts:{name:string;points:string},photos:string[]){
 const next:MotionDraft={...freshMotion(),step:'still',source:image,photos:photos.slice(0,motionLimits.photos),facts:{name:facts.name.trim().slice(0,motionLimits.name),points:facts.points.trim().slice(0,motionLimits.points),offer:'',mood:''}};
 await saveShortformDraft(asStored(next),storageNamespace()+'::motion-ad');
}
/** 광고 이미지를 글자와 사진으로 나눈다. 크레딧은 들지 않는다. */
export async function splitAd(d:MotionDraft,language:'ko'|'en',signal:AbortSignal):Promise<Pick<MotionDraft,'still'|'proposal'|'copy'>>{
 const image=await photoJpeg(d.source!,1920,1_850_000);signal.throwIfAborted();
 const {proposal:raw}=await apiRequest<{proposal:Partial<MotionStill>&{film?:string}}>('/api/motion-ads/proposals',{mode:'text-split',kind:'ad',requestId:'mpr'+hex(16),image},AbortSignal.any([signal,AbortSignal.timeout(150_000)]));
 const blocks=(raw?.blocks??[]).filter(b=>posterRoles.includes(b.role)&&typeof b.text==='string'&&[b.x,b.y,b.w,b.h].every(n=>n>=0&&n<=1));
 if(!raw?.plate?.startsWith('data:image/jpeg;base64,')||!raw.width||!raw.height||!blocks.length)throw Error('TEXT_SPLIT_FAILED');
 const base=localProposal(d.facts,'living'),film=typeof raw.film==='string'?raw.film:'',titles=blocks.filter(b=>b.role==='headline').map(b=>b.text!);
 const proposal:MotionProposal={...base,art:{...base.art,film}};
 return {still:{poster:image,plate:raw.plate,width:raw.width,height:raw.height,blocks,review:false},proposal,copy:{...startCopy(proposal,d.facts,language),title:[titles[0]??d.facts.name,titles[1]??''],price:'',badge:'',cta:''}};
}

/** 글자를 걷어 낸 사진을 첫 장면으로 삼아 AI 영상을 주문하는 내용. */
export async function clipPlan(d:MotionDraft):Promise<FeedMotionPlan>{
 const p=d.proposal!,tall=await tallPlate(d.still!),reference=await photoJpeg(tall.src,1280,1_150_000);
 // 글자를 늘리거나 옮겼으면 실제로 보이는 자리를 비워 달라고 한다.
 const zones=hasEdits(d.edits)?await applyEdits((await posterLayers(d)).layers,d.edits,d.still!.width,d.still!.height,printed(d)):d.still!.blocks,placed=zones.map(b=>({role:b.role,x:b.x,w:b.w,y:tall.top+b.y*tall.part,h:b.h*tall.part}));
 const plan:FeedMotionPlan={version:1,requestId:crypto.randomUUID(),layout:'feed-center-light',kind:p.cta==='book'?'service':'product',shots:posterFilm(p.direction,d.still!.film||p.art.film,placed,p.camera,p.people),subtitle:'',references:[reference],planningMode:'ai'};
 if(!validFeedMotionPlan(plan))throw Error('FEED_PLAN_INVALID');
 return plan;
}
export async function makeClip(d:MotionDraft,credits:number,recover:boolean,signal:AbortSignal){
 const blob=await(await fetch((await tallPlate(d.still!)).src)).blob(),source=await readShortformSource(new File([blob],'motion-still.jpg',{type:'image/jpeg'}),signal);
 return generateFeedMotion({...freshFeed(),title:d.facts.name.slice(0,80),highlights:d.facts.points,plan:d.clipPlan,motionSeconds:feedMotionSeconds,sources:[source],...(recover?{submitted:true as const}:{})},d.clipPlan!,credits,storageNamespace(),signal,()=>{});
}
/** 완성된 AI 영상 위에 광고의 글자를 차례로 올린다. 크레딧이 들지 않고, 실패해도 받은 영상으로 다시 할 수 있다. */
export async function composePoster(d:MotionDraft,signal:AbortSignal,progress:(n:number)=>void):Promise<File>{
 const owner=storageNamespace(),still=d.still!,same=()=>{signal.throwIfAborted();if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');};
 const poster=await load(still.poster),plate=await load(still.plate),layers=[...await logoFor(d),...await applyEdits(splitPoster(poster,plate,still.blocks),d.edits,still.width,still.height,printed(d))];same();
 const file=await encodePoster(d.clip!,layers,plate,{settle:!d.own&&d.proposal!.direction!=='wipe',camera:!!d.proposal!.camera&&d.proposal!.camera!=='hold'},signal,progress);same();
 if(file.type==='video/mp4')return file;
 // MP4를 만들지 못하는 브라우저: 서버가 형식만 바꾼다.
 const tall=still.height/still.width>1.5,source=await readShortformSource(file,signal),blank=()=>{const c=document.createElement('canvas');c.width=720;c.height=tall?1280:900;return c;};
 const mp4=await renderShortform({...createShortformDraft(tall?'9:16':'4:5'),title:d.copy!.title.join(' ').slice(0,80),layout:'feed-full',motion:'still',sources:[{...source,duration:Math.min(feedMotionSeconds,source.mediaDuration??feedMotionSeconds)}]},signal,undefined,{base:blank(),full:blank(),cues:[]});
 same();return mp4;
}
