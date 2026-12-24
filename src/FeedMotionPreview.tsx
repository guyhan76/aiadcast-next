import {useEffect,useRef,useState} from 'react';
import {useUiLanguage} from './ui-language';
import {loadVideoScene} from './video-compose';
import {checkFeedOverlay,draftCopy,feedFormat,type FeedDraft} from './feed-motion-create';

// 크레딧을 쓰기 전에 완성 화면의 글자 배치를 그대로 보여 준다. 저장할 때와 같은 그리기 코드를 쓴다.
export function FeedMotionPreview({draft,language,message}:{draft:FeedDraft;language:'ko'|'en';message:(cause:unknown)=>string}){
 const {t}=useUiLanguage(),canvas=useRef<HTMLCanvasElement>(null),[error,setError]=useState('');
 const source=draft.motionFile??(draft.sources.find(s=>s.kind==='image')??draft.sources[0])?.file;
 // 글자를 고칠 때마다 큰 사진·영상을 다시 읽지 않도록 배경 한 장을 보관한다.
 const background=useRef<{source:File;canvas:HTMLCanvasElement}>(undefined);
 const copy=draftCopy(draft,language),key=JSON.stringify([copy,feedFormat(draft),draft.style]);
 useEffect(()=>{
  if(!source)return;
  const c=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const overlay=await checkFeedOverlay(draft,c.signal,language);
    if(background.current?.source!==source){
     const scene=await loadVideoScene({kind:source.type.startsWith('video/')?'video':'image',name:source.name,media:source},c.signal);
     try{
      const v=scene.visual,w=v instanceof HTMLVideoElement?v.videoWidth:v.naturalWidth,h=v instanceof HTMLVideoElement?v.videoHeight:v.naturalHeight;
      const still=document.createElement('canvas'),k=Math.min(1,1280/Math.min(w,h));still.width=Math.round(w*k);still.height=Math.round(h*k);
      still.getContext('2d')!.drawImage(v,0,0,still.width,still.height);background.current={source,canvas:still};
     }finally{scene.dispose();}
    }
    const out=canvas.current,ctx=out?.getContext('2d');if(!out||!ctx||c.signal.aborted)return;
    const {width:W,height:H}=overlay.full,v=background.current!.canvas,w=v.width,h=v.height;
    out.width=W;out.height=H;
    const s=Math.max(W/w,H/h);ctx.drawImage(v,(W-w*s)/2,(H-h*s)/2,w*s,h*s);
    ctx.drawImage(overlay.full,0,0);setError('');
   }catch(e){if(!c.signal.aborted)setError(message(e));}
  },250);
  return()=>{clearTimeout(timer);c.abort();};
 },[key,source,draft.logo]);
 return <section className="fm-preview" aria-label={t('화면 미리보기','Screen preview')}>
  <h2>{t('화면 미리보기','Screen preview')}</h2>
  {!draft.motionFile&&draft.sources.some(s=>s.kind==='image')&&<p className="fm-preview-note">{t('사진에 있던 글자는 영상에서 빠져요. 상품과 분위기는 그대로 살려요.','Lettering in your photo is left out of the clip. Your product and its mood stay.')}</p>}
  <canvas ref={canvas} role="img" aria-label={[copy.hook,...copy.benefits,copy.price,copy.cta].filter(Boolean).join(', ')}/>
  {error&&<p className="fm-error" role="alert">{error}</p>}
  <p className="fm-hint">{draft.motionFile?t('글자는 영상이 시작된 뒤 차례로 나타나요.','Copy appears in sequence as the clip plays.'):t('글자 위치만 확인하는 화면이에요. 실제 영상은 8초예요.','This only shows where the copy goes. The finished clip is 8 seconds long.')}</p>
 </section>;
}
