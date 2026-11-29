import {apiRequest} from './generation-client';
import {loadVideoScene} from './video-compose';
import {feedPoints,validFeedMotionPlan,type FeedMotionPlan,type FeedMotionLogo} from './feed-motion-plan';
import type {ShortformDraft} from './shortform';

function seek(video:HTMLVideoElement,time:number,signal:AbortSignal){
  signal.throwIfAborted();
  if(Math.abs(video.currentTime-time)<.02&&video.readyState>=2)return Promise.resolve();
  return new Promise<void>((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);video.removeEventListener('seeked',ready);video.removeEventListener('error',failed);signal.removeEventListener('abort',abort);};
    const ready=()=>{cleanup();resolve();},failed=()=>{cleanup();reject(Error('SHORTFORM_UNREADABLE'));},abort=()=>{cleanup();reject(new DOMException('Cancelled','AbortError'));};
    const timer=setTimeout(failed,8000);
    video.addEventListener('seeked',ready,{once:true});video.addEventListener('error',failed,{once:true});signal.addEventListener('abort',abort,{once:true});
    try{video.currentTime=time;}catch{failed();}
  });
}
function preview(visual:HTMLImageElement|HTMLVideoElement,width:number,height:number){
  const canvas=document.createElement('canvas'),scale=Math.min(1,512/Math.max(width,height));canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(visual,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.72);
}
export async function loadFeedMotionLogo(file:File,signal:AbortSignal):Promise<FeedMotionLogo>{
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||!file.size||file.size>5*1024*1024)throw Error('INVALID_FEED_LOGO');
  const scene=await loadVideoScene({kind:'image',name:file.name,media:file},signal);
  try{
    const image=scene.visual as HTMLImageElement,w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||w*h>30000000)throw Error('INVALID_FEED_LOGO');
    const scale=Math.min(1,320/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('SHORTFORM_CANVAS');ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const dataUrl=canvas.toDataURL('image/png');if(dataUrl.length>600000)throw Error('INVALID_FEED_LOGO');
    return {id:crypto.randomUUID(),name:file.name,dataUrl};
  }finally{scene.dispose();}
}
export async function requestFeedMotionPlan(draft:ShortformDraft,language:'ko'|'en',signal:AbortSignal):Promise<FeedMotionPlan>{
  const sources=[];
  for(const source of draft.sources){
    signal.throwIfAborted();const scene=await loadVideoScene({kind:source.kind,name:source.name,media:source.file},signal);
    try{
      const previews=[preview(scene.visual,source.width,source.height)];
      if(scene.visual instanceof HTMLVideoElement){
        await seek(scene.visual,Math.min((source.mediaDuration??1)*.55,(source.mediaDuration??1)-.1),signal);
        previews.push(preview(scene.visual,source.width,source.height));
      }
      sources.push({kind:source.kind,width:source.width,height:source.height,...(source.kind==='video'?{mediaDuration:source.mediaDuration}:{}),previews});
    }finally{scene.dispose();}
  }
  const body={kind:'feed-motion-plan',targetLocale:language,feedKind:draft.feedKind??'product',title:draft.title.trim(),points:feedPoints(draft.highlights),request:draft.feedRequest?.trim()??'',hasLogo:!!draft.logo,buttonLabels:draft.cta.filter(c=>c.label.trim()).map(c=>c.label.trim()),sources};
  // Stable content-based request ID: a lost response never auto-dispatches a second paid request.
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));
  const requestId='motion-'+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
  const controller=new AbortController(),abort=()=>controller.abort(signal.reason),timer=setTimeout(()=>controller.abort(Error('SHORTFORM_TIMEOUT')),65000);
  signal.addEventListener('abort',abort,{once:true});
  try{
    signal.throwIfAborted();const result=await apiRequest<{kind:string;requestId:string;plan:unknown}>('/api/assistant',{...body,requestId},controller.signal);
    signal.throwIfAborted();if(result.kind!==body.kind||result.requestId!==requestId||!validFeedMotionPlan(result.plan,draft.sources,body.points.length))throw Error('INVALID_FEED_PLAN');
    return result.plan;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
