import {isCarouselStyle,validStoryPlan,type CarouselStyle,type StoryPlan} from './story-carousel.ts';
import {normalizeShortformUrl,shortformIssue,type ShortformDraft,type ShortformSource,type ShortformFormat} from './shortform.ts';

export type MixedCarouselCard = {
  id:string;title:string;body:string;layout:'editorial'|'immersive';showText:boolean;sound:boolean;
  source?:ShortformSource;purpose?:string;sceneNote?:string;motionNote?:string;
};
export type MixedCarouselPostingMode='post'|'ads';
export type MixedCarouselDraft = {
  version:1;id:string;locale:'ko'|'en';brief:string;finalCta:string;ctaUrl:string;
  style:CarouselStyle;resolvedStyle?:CarouselStyle;continuity:string;cards:MixedCarouselCard[];
  postingMode?:MixedCarouselPostingMode;
};
export type MixedCarouselImageImport = {id:string;files:File[];title?:string;brief?:string;captions?:string[]};
export const mixedCarouselLimits={minCards:2,maxCards:10,fileBytes:20*1024*1024,totalBytes:40*1024*1024} as const;

export function createMixedCard(source?:ShortformSource):MixedCarouselCard {
  return {id:crypto.randomUUID(),title:'',body:'',layout:'editorial',showText:true,sound:true,...(source?{source}: {})};
}
export function createMixedCarouselDraft(locale:'ko'|'en'='ko'):MixedCarouselDraft {
  return {version:1,id:crypto.randomUUID(),locale,brief:'',finalCta:'',ctaUrl:'',style:'auto',continuity:'',postingMode:'post',cards:[createMixedCard(),createMixedCard()]};
}
export function mixedCarouselBytes(draft:MixedCarouselDraft) {
  return draft.cards.reduce((bytes,card)=>bytes+(card.source?.file.size??0),0);
}
// Meta's Instagram Feed carousel specs: still-only 4:5; with video in Ads Manager 1:1;
// 4:5 remains supported for a video carousel when boosting a post.
// An older saved draft without postingMode behaves like a regular post.
export function mixedCarouselOutputFormat(draft:Pick<MixedCarouselDraft,'cards'|'postingMode'>):ShortformFormat {
  return draft.postingMode==='ads'&&draft.cards.some(card=>card.source?.kind==='video')?'1:1':'4:5';
}
export function mixedCardDraft(draft:MixedCarouselDraft,index:number):ShortformDraft {
  const card=draft.cards[index],last=index===draft.cards.length-1;
  const url=normalizeShortformUrl(draft.ctaUrl),label=draft.finalCta.trim();
  const append=last&&label&&!url&&!card.title.includes(label)&&!card.body.includes(label);
  return {version:1,format:mixedCarouselOutputFormat(draft),title:card.title,highlights:append?[card.body.trim(),label].filter(Boolean).join(' · '):card.body,
    layout:card.layout,showText:card.showText,motion:'still',sound:card.sound,sources:card.source?[card.source]:[],
    cta:last&&label&&url?[{label,url}]:[]};
}
export function mixedCardIssue(draft:MixedCarouselDraft,index:number):string|undefined {
  if(!draft.cards[index]?.source)return '이 카드에 사진이나 영상을 첨부해 주세요.';
  return shortformIssue(mixedCardDraft(draft,index));
}
export function mixedCarouselIssue(draft:MixedCarouselDraft):string|undefined {
  if(draft.cards.length<2||draft.cards.length>10)return '캐러셀은 2~10장으로 구성해 주세요.';
  if(draft.postingMode!==undefined&&!['post','ads'].includes(draft.postingMode))return '게시 목적을 다시 선택해 주세요.';
  if(mixedCarouselBytes(draft)>mixedCarouselLimits.totalBytes)return '첨부 자료의 전체 용량은 40MB 이하여야 해요.';
  if(draft.finalCta.length>24)return '마지막 행동 안내는 24자 이내로 입력해 주세요.';
  if(draft.ctaUrl.trim()&&(!draft.finalCta.trim()||!normalizeShortformUrl(draft.ctaUrl)))return '마지막 행동 안내와 http:// 또는 https://로 시작하는 연결 주소를 확인해 주세요.';
  return undefined;
}
export function addMixedSources(draft:MixedCarouselDraft,sources:ShortformSource[]):MixedCarouselDraft {
  const missing=draft.cards.filter(card=>!card.source).length;
  if(draft.cards.length+Math.max(0,sources.length-missing)>10)throw Error('MIXED_TOO_MANY_CARDS');
  if(sources.some(source=>source.file.size>mixedCarouselLimits.fileBytes)||mixedCarouselBytes(draft)+sources.reduce((sum,source)=>sum+source.file.size,0)>mixedCarouselLimits.totalBytes)throw Error('MIXED_TOTAL_BYTES');
  let index=0;
  const cards=draft.cards.map(card=>!card.source&&index<sources.length?{...card,source:sources[index++]}:card);
  for(;index<sources.length;index++)cards.push(createMixedCard(sources[index]));
  return {...draft,cards};
}
export function replaceMixedSource(draft:MixedCarouselDraft,cardId:string,source:ShortformSource):MixedCarouselDraft {
  const old=draft.cards.find(card=>card.id===cardId);
  if(!old)throw Error('MIXED_CARD_MISSING');
  if(mixedCarouselBytes(draft)-(old.source?.file.size??0)+source.file.size>mixedCarouselLimits.totalBytes)throw Error('MIXED_TOTAL_BYTES');
  return {...draft,cards:draft.cards.map(card=>card.id===cardId?{...card,source}:card)};
}
export function mixedCarouselFromImages(input:MixedCarouselImageImport,sources:ShortformSource[],locale:'ko'|'en'):MixedCarouselDraft {
  if(!sources.length||sources.length>10||sources.some(source=>source.kind!=='image'))throw Error('MIXED_IMAGE_IMPORT');
  const base=createMixedCarouselDraft(locale);
  const cards=sources.map((source,index)=>({...createMixedCard(source),showText:false,layout:'immersive' as const,title:(input.captions?.[index]??'').slice(0,80)}));
  if(cards.length===1)cards.push({...createMixedCard(),showText:false,layout:'immersive'});
  const next={...base,brief:(input.brief??input.title??'').slice(0,1800),cards};
  if(mixedCarouselBytes(next)>mixedCarouselLimits.totalBytes)throw Error('MIXED_TOTAL_BYTES');
  return next;
}
export function applyMixedCarouselPlan(draft:MixedCarouselDraft,plan:StoryPlan):MixedCarouselDraft {
  if(!validStoryPlan(plan,draft.cards.length,draft.style))throw Error('INVALID_STORY_PLAN');
  return {...draft,continuity:plan.continuity,resolvedStyle:(plan.version??1)>=2?plan.style:undefined,
    cards:draft.cards.map((card,index)=>({...card,title:plan.cards[index].caption,body:plan.cards[index].body??'',
      layout:plan.cards[index].layout??card.layout,purpose:plan.cards[index].purpose,sceneNote:plan.cards[index].scene,motionNote:plan.cards[index].motion}))};
}
export function validMixedCarouselDraft(value:unknown):value is MixedCarouselDraft {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const d=value as MixedCarouselDraft;
  const text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max;
  if(d.version!==1||(d.postingMode!==undefined&&!['post','ads'].includes(d.postingMode))||!text(d.id,100)||!d.id||!['ko','en'].includes(d.locale)||!text(d.brief,1800)||!text(d.finalCta,24)||!text(d.ctaUrl,2048)||!text(d.continuity,320)||!isCarouselStyle(d.style)||(d.resolvedStyle!==undefined&&!isCarouselStyle(d.resolvedStyle))||!Array.isArray(d.cards)||d.cards.length<2||d.cards.length>10)return false;
  if(new Set(d.cards.map(card=>card?.id)).size!==d.cards.length)return false;
  return d.cards.every(card=>{
    if(!card||!text(card.id,100)||!card.id||!text(card.title,80)||!text(card.body,240)||!['editorial','immersive'].includes(card.layout)||typeof card.showText!=='boolean'||typeof card.sound!=='boolean'||(card.purpose!==undefined&&!text(card.purpose,40))||(card.sceneNote!==undefined&&!text(card.sceneNote,360))||(card.motionNote!==undefined&&!text(card.motionNote,120)))return false;
    const s=card.source;
    return s===undefined||!!s&&text(s.id,100)&&text(s.name,500)&&['image','video'].includes(s.kind)&&s.file instanceof Blob&&s.file.size>0&&s.file.size<=mixedCarouselLimits.fileBytes&&Number.isFinite(s.width)&&s.width>0&&Number.isFinite(s.height)&&s.height>0&&Number.isFinite(s.start)&&Number.isFinite(s.duration)&&(s.mediaDuration===undefined||Number.isFinite(s.mediaDuration));
  })&&mixedCarouselBytes(d)<=mixedCarouselLimits.totalBytes;
}
