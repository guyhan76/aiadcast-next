import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/noto-sans-kr';
import '../../src/style.css';
import '../../src/brand-theme.css';
import '../../src/mobile-shell.css';
import {MixedCarouselPage} from '../../src/MixedCarouselPage';
import type {MixedCarouselImageImport} from '../../src/mixed-carousel';
import {UiLanguageProvider} from '../../src/ui-language';
import {betaSession,setBetaSession} from '../../src/beta-session';

function Fixture(){
  const [images,setImages]=useState<MixedCarouselImageImport>(),[video,setVideo]=useState<{file:File;cardId?:string}>();
  const [ai,setAi]=useState<{cardId:string;kind?:string;title:string;highlights:string}>(),[missing,setMissing]=useState(false);
  return <UiLanguageProvider><main className="app-shell" style={{maxWidth:520,margin:'0 auto',padding:16,containerType:'inline-size',containerName:'app-shell'}}>
    <details style={{marginBottom:20}}><summary>로컬 검증용 · 유료 생성 없음</summary>
      <label>완성 이미지 가져오기<input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value='';if(files.length)setImages({id:crypto.randomUUID(),files,title:'검증용 완성 광고',captions:files.map((_,i)=>`합쳐진 광고 ${i+1}`)});}}/></label>
      <label><input type="checkbox" checked={missing} onChange={e=>setMissing(e.target.checked)}/>없는 카드로 반환</label>
      <label>AI 영상 돌아오기<input type="file" accept="video/mp4" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)setVideo({file,cardId:missing?'removed-card':ai?.cardId});}}/></label>
      <button type="button" onClick={()=>{const session=betaSession();if(session)setBetaSession({...session,user:{id:'mixed_other_account',label:'Other fixture account'}});}}>모의 계정 바꾸기</button>
      <output data-testid="mixed-ai-request">{ai?JSON.stringify(ai):''}</output>
    </details>
    <MixedCarouselPage importedImages={images} onImagesImported={()=>setImages(undefined)} imported={video} onImported={()=>setVideo(undefined)} onAi={(draft,cardId,kind)=>setAi({cardId,kind,title:draft.title,highlights:draft.highlights})}/>
  </main></UiLanguageProvider>;
}
createRoot(document.getElementById('fixture')!).render(<Fixture/>);
