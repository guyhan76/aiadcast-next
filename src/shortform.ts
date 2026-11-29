import type {FeedMotionKind,FeedMotionLogo,FeedMotionSaved} from './feed-motion-plan.ts';
import {shortformFrameCounts,shortformFps} from './shortform-timing.ts';
export const shortformLayouts = ['sequence','poster','editorial','immersive'] as const;
export type ShortformLayout = typeof shortformLayouts[number];
export const shortformFormats = ['9:16','4:5','1:1'] as const;
export type ShortformFormat = typeof shortformFormats[number];
export type ShortformMotion = 'still' | 'zoom' | 'pan';
export type ShortformSource = {
  id:string; name:string; kind:'image'|'video'; file:File;
  width:number; height:number; mediaDuration?:number; start:number; duration:number; motion?:ShortformMotion;
};
export type ShortformCta = {label:string;url:string};
export type ShortformDraft = {
  version:1;title:string;highlights:string;layout:ShortformLayout;motion:ShortformMotion;
  sound:boolean;sources:ShortformSource[];cta:ShortformCta[];
  format?:ShortformFormat;showText?:boolean;
  feedKind?:FeedMotionKind;feedRequest?:string;logo?:FeedMotionLogo;feedPlan?:FeedMotionSaved;feedSceneHighlights?:string[];
};
export const shortformLimits = {sources:8,fileBytes:20*1024*1024,totalBytes:40*1024*1024,seconds:60} as const;
export const shortformSize = {width:720,height:1280,fps:24} as const;
export function shortformOutputSize(format:ShortformFormat='9:16') {
  if(!shortformFormats.includes(format))throw Error('SHORTFORM_INVALID');
  return {width:720,height:format==='1:1'?720:format==='4:5'?900:1280,fps:24};
}
export function shortformBackground(layout:ShortformLayout,showText=true) {
  return showText&&layout==='immersive'?'#111318':'#ffffff';
}
export function createShortformDraft(format?:ShortformFormat):ShortformDraft {
  return {version:1,title:'',highlights:'',layout:'poster',motion:'zoom',sound:true,sources:[],cta:[],...(format?{format}:{})};
}
export function shortformDuration(draft:ShortformDraft) {
  if(draft.sources.some(source=>!Number.isFinite(source.duration)||source.duration<0||source.duration>30))return NaN;
  return shortformFrameCounts(draft.sources.map(source=>source.duration)).reduce((total,frames)=>total+frames,0)/shortformFps;
}
export function normalizeShortformUrl(value:string):string|undefined {
  const text=value.trim();
  if(!text||text.length>2048||/[\u0000-\u0020\u007f\\]/.test(text))return undefined;
  try {
    const url=new URL(text);
    if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password)return undefined;
    return url.href;
  } catch {return undefined;}
}
export function shortformHighlightLines(draft:ShortformDraft) {
  return draft.highlights.split('\n').map(line=>line.trim()).filter(Boolean);
}
export function shortformSceneHighlights(draft:ShortformDraft,index:number) {
  if(draft.feedSceneHighlights&&draft.feedKind)return draft.feedSceneHighlights[index]??'';
  const lines=shortformHighlightLines(draft);
  if(draft.layout!=='sequence'||lines.length>draft.sources.length)return lines.join('\n');
  return lines[Math.min(lines.length-1,Math.floor(index*lines.length/Math.max(1,draft.sources.length)))]??'';
}
export function shortformMediaRect(layout:ShortformLayout,format:ShortformFormat='9:16',showText=true) {
  if(!shortformLayouts.includes(layout))throw Error('SHORTFORM_INVALID');
  const {width,height}=shortformOutputSize(format);
  if(!showText||layout==='immersive')return {x:0,y:0,width,height};
  if(layout==='editorial')return {x:336,y:0,width:384,height};
  const ratio=height/1280;
  return layout==='poster'?{x:40,y:Math.round(236*ratio),width:640,height:Math.round(600*ratio)}:{x:0,y:Math.round(160*ratio),width:720,height:Math.round(760*ratio)};
}
export function shortformIssue(draft:ShortformDraft):string|undefined {
  if(!draft.sources.length)return '사진 또는 1분 미만 영상을 첨부해 주세요.';
  if(draft.sources.length>shortformLimits.sources)return '사진과 영상은 합쳐서 최대 8개까지 사용할 수 있어요.';
  if((draft.showText!==false&&!draft.title.trim())||draft.title.length>80)return '제목을 80자 이내로 입력해 주세요.';
  if(draft.feedKind){if((draft.feedRequest?.length??0)>300)return '추가 요청은 300자 이내로 입력해 주세요.';const points=shortformHighlightLines(draft);if(points.length>5||points.some(p=>p.length>60)||points.join('\n').length>304)return '핵심 포인트는 5개, 항목당 60자 이내로 입력해 주세요.';}
  else if(draft.highlights.length>240||shortformHighlightLines(draft).length>3)return '강조할 내용은 240자 이내, 최대 세 줄로 입력해 주세요.';
  if(!shortformLayouts.includes(draft.layout)||!['still','zoom','pan'].includes(draft.motion)||
    (draft.format!==undefined&&!shortformFormats.includes(draft.format))||(draft.showText!==undefined&&typeof draft.showText!=='boolean'))return '영상 구성과 움직임을 선택해 주세요.';
  if(draft.sources.some(s=>s.motion!==undefined&&!['still','zoom','pan'].includes(s.motion)))return '영상 구성과 움직임을 선택해 주세요.';
  if(draft.sources.some(s=>!Number.isFinite(s.duration)||s.duration<1||s.duration>30||!Number.isFinite(s.start)||s.start<0))return '장면 길이는 1~30초, 시작 시간은 0초 이상으로 입력해 주세요.';
  if(draft.sources.some(s=>s.kind==='video'&&(!Number.isFinite(s.mediaDuration)||s.mediaDuration!>=60||s.mediaDuration!<1||s.start+s.duration>s.mediaDuration!+.05)))return '1초 이상, 1분 미만 영상에서 재생할 구간을 선택해 주세요.';
  if(draft.sources.some(s=>s.kind==='image'&&s.start!==0))return '사진의 시작 시간은 0초로 설정해 주세요.';
  if(draft.sources.reduce((total,source)=>total+source.duration,0)>60+1e-8)return '완성 영상은 60초 이내로 구성해 주세요.';
  if(draft.sources.some(s=>!(s.file instanceof Blob)||s.file.size===0||s.file.size>shortformLimits.fileBytes))return '자료 한 개의 용량은 20MB 이하여야 해요.';
  if(draft.sources.reduce((total,s)=>total+s.file.size,0)>shortformLimits.totalBytes)return '첨부 자료의 전체 용량은 40MB 이하여야 해요.';
  if(!draft.feedKind&&draft.cta.length>2)return '연결 버튼은 최대 두 개까지 넣을 수 있어요.';
  if(!draft.feedKind&&draft.cta.some(c=>!c.label.trim()||c.label.length>24||!normalizeShortformUrl(c.url)))return '버튼 이름(24자 이내)과 http:// 또는 https://로 시작하는 홈페이지 주소를 입력해 주세요.';
  return undefined;
}
export function shortformPublishingText(draft:ShortformDraft) {
  if(draft.feedKind)return [draft.title.trim(),draft.highlights.trim()].filter(Boolean).join('\n\n');
  return [draft.title.trim(),draft.highlights.trim(),...draft.cta.map(c=>c.label.trim()+': '+(normalizeShortformUrl(c.url)??c.url.trim())),
    '게시 설정: 유료 광고는 광고 플랫폼에서 CTA를 설정하세요. 일반 인스타그램 게시물·릴스는 프로필 링크 또는 상품 태그, 스토리는 링크 스티커를 사용하세요. 유튜브 숏츠는 채널 프로필 링크 등을 사용하세요. MP4 안의 버튼 그림에는 클릭 기능이 없습니다.'].filter(Boolean).join('\n\n');
}
