import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/style.css';
import '../../src/ad-batch.css';
import {CarouselEditor} from '../../src/CarouselEditor';
import {UiLanguageProvider} from '../../src/ui-language';
import {imageFile,importProject,newProject,referenceAssets,type Asset} from '../../src/model';
import {carouselRecipeIds,validStoryPlan,validStoryReferences,type StoryPlan} from '../../src/story-carousel';

// Local-only synthetic source documents. This fixture never calls generation APIs.
async function photo(name:string,width:number,height:number,color:string):Promise<Asset>{
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#fff';ctx.fillRect(width*.1,height*.55,width*.8,height*.35);
  ctx.fillStyle='#171717';ctx.font='28px sans-serif';ctx.fillText(name,30,70);
  ctx.font='20px sans-serif';ctx.fillText('SOURCE A',width*.15,height*.75);ctx.fillText('SOURCE B',width*.58,height*.75);
  const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),'image/png'));
  return imageFile(new File([blob],name+'.png',{type:'image/png'}));
}

async function mount(){
  const photos=await Promise.all([photo('MODEL',640,800,'#edd7e9'),photo('STAFF',400,600,'#d9e3ed'),photo('COMPARISON',800,600,'#dce9df')]);
  const base={...newProject(),product:photos[0],references:photos.slice(1),storyCarousel:true,carouselStyle:'service' as const,requestedImageCount:4,format:'4:5' as const,
    productName:'원본 확인 병원',productProfile:{category:'hospital' as const,specType:'none' as const,material:'제공된 원본 자료로 병원을 소개합니다.'}};
  function sample(mode:string):StoryPlan{
    const legacy={version:2 as const,style:'service' as const,continuity:'첨부한 자료를 각각의 역할에 맞게 사용합니다.',cards:Array.from({length:4},(_,i)=>({scene:`카드 ${i+1}의 독립적인 광고 장면`,caption:`안내 문구 ${i+1}`,body:`확인할 내용 ${i+1}`,purpose:i===0?'hook' as const:i===3?'closing' as const:'explain' as const,layout:'immersive' as const,motion:''}))};
    if(mode==='v1')return {continuity:legacy.continuity,cards:legacy.cards.map(({scene,caption})=>({scene,caption}))};
    if(mode==='v2')return legacy;
    const plan:StoryPlan={...legacy,version:3,compositionPolicy:'varied',referenceRoles:[
      {referenceId:photos[0].sha256,role:'model',summary:'광고 모델 참고 사진'},
      {referenceId:photos[1].sha256,role:'identity',summary:'실제 의료진 원본 사진'},
      {referenceId:photos[2].sha256,role:'before-after',summary:'전후 사진과 시점 표시가 함께 있는 원본'}
    ],cards:legacy.cards.map((card,i)=>({...card,primarySkill:carouselRecipeIds[i],accentSkills:[],composition:i===0?'hero':i===1?'comparison':i===2?'editorial':'closing',modelPolicy:i===0?'new':i===2?'preserve':'none',referenceIds:i===0?[photos[0].sha256]:i===1?[photos[2].sha256]:i===2?[photos[1].sha256]:[],protectedRegions:i===1?[{referenceId:photos[2].sha256,kind:'before-after',crop:{x:100,y:550,width:800,height:350}}]:i===2?[{referenceId:photos[1].sha256,kind:'identity',crop:{x:0,y:0,width:1000,height:1000}}]:[]}))};
    if(mode==='repeated')plan.cards=plan.cards.map(card=>({...card,composition:'hero',primarySkill:carouselRecipeIds[0]}));
    return plan;
  }
  function Fixture(){
    const [mode,setMode]=useState('v3'),[plan,setPlan]=useState(()=>sample('v3')),[project,setProject]=useState(base),[busy,setBusy]=useState(false),[restored,setRestored]=useState(false);
    const sources=referenceAssets(project).map(asset=>({id:asset.sha256,purpose:'subject' as const}));
    function choose(value:string){setMode(value);setPlan(sample(value));setProject(value==='missing'?{...base,references:[photos[1]]}:base);setRestored(false);}
    async function roundtrip(){const next=await importProject(JSON.parse(JSON.stringify({...project,storyPlan:plan})));setProject({...base,...next});setPlan(next.storyPlan!);setRestored(true);}
    return <UiLanguageProvider>
      <style>{`body{margin:0;background:#fff}.fixture-shell{width:100%;max-width:520px;box-sizing:border-box;padding:20px 16px;margin:auto;container-type:inline-size;container-name:app-shell}.fixture-controls{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.fixture-controls button,.fixture-controls select{min-height:44px;border:1px solid #bbb;background:white;border-radius:8px;padding:8px}.fixture-controls label{display:flex;align-items:center;gap:6px}.fixture-shell pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}`}</style>
      <main className="fixture-shell">
        <h1>원본 사진 구성 검증</h1>
        <div className="fixture-controls">
          <label>구성 버전<select value={mode} onChange={e=>choose(e.target.value)}><option value="v3">새 구성</option><option value="v2">이전 구성</option><option value="v1">최초 구성</option><option value="repeated">반복 구성</option><option value="missing">원본 누락</option></select></label>
          <label><input type="checkbox" checked={busy} onChange={e=>setBusy(e.target.checked)}/>작업 중</label>
          <button type="button" onClick={()=>void roundtrip()}>프로젝트 저장·다시 열기</button>
        </div>
        <p data-testid="validation">{validStoryPlan(plan)?'valid':'invalid'} · {validStoryReferences(plan,sources)?'bound':'missing'} · {restored?'restored':'editing'}</p>
        <CarouselEditor plan={plan} project={project} onChange={setPlan} busy={busy}/>
        <details><summary>검증용 데이터</summary><pre data-testid="plan-state">{JSON.stringify(plan)}</pre><pre data-testid="photo-state">{JSON.stringify(photos.map(({data,sha256})=>({data,sha256})))}</pre></details>
      </main>
    </UiLanguageProvider>;
  }
  createRoot(document.getElementById('fixture')!).render(<Fixture/>);
}
void mount();
