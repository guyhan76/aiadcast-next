import {useRef,useState} from 'react';
import {useUiLanguage} from './ui-language';
import {applyHook,requestRewrite,rewriteLimitPerPlan,type HookResult} from './carousel-rewrite';
import {referenceAssets,type Asset,type Project} from './model';
import {isServiceCategory} from './product';
import {carouselPixelRect} from './carousel-evidence-layout';
import {carouselPlanWarnings,validStoryCrop,type StoryPlan,type StoryCard,type StoryCrop,type StoryProtectedRegion} from './story-carousel';
import './carousel-editor.css';

function sourceRect(asset:Asset,crop:StoryCrop){
  const {left:x,top:y,width,height}=carouselPixelRect(crop,asset.width,asset.height);
  return {x,y,width,height};
}

function OriginalPhoto({asset,region,cardNumber,photoNumber,onChange}:{asset:Asset;region:StoryProtectedRegion|{kind:'logo';crop:StoryCrop};cardNumber:number;photoNumber:number;onChange:(crop:StoryCrop)=>void}){
  const {t}=useUiLanguage(),crop=region.crop,rect=sourceRect(asset,crop);
  const kind=region.kind==='logo'?t('모든 카드에 표시할 로고','Logo on every card'):region.kind==='before-after'?t('비포·애프터','Before and after'):region.kind==='identity'?t('인물 사진','Portrait'):region.kind==='product'?t('제품 원본','Original product'):region.kind==='accessory'?t('구성품 원본','Original accessory'):region.kind==='package'?t('제품 포장','Product packaging'):t('안내 자료','Document');
  function adjust(field:keyof StoryCrop,value:number){
    const max=field==='x'?1000-crop.width:field==='y'?1000-crop.height:field==='width'?1000-crop.x:1000-crop.y;
    const next={...crop,[field]:Math.min(max,Math.max(field==='width'||field==='height'?20:0,Math.round(value)))};
    if(validStoryCrop(next))onChange(next);
  }
  return <figure className="carousel-original">
    <figcaption><strong>{t('원본 사진 사용','Original photo used')}</strong><span>{kind}</span></figcaption>
    <svg className="carousel-original-preview" viewBox={`${rect.x} ${rect.y} ${rect.width} ${rect.height}`} role="img" aria-label={region.kind==='logo'?kind:t(`${cardNumber}번 카드 원본 사진 ${photoNumber}`,`Card ${cardNumber} original photo ${photoNumber}`)}>
      <image href={asset.data} width={asset.width} height={asset.height}/>
    </svg>
    {region.kind==='before-after'&&<p className="carousel-photo-help">{t('전후 사진은 이 범위를 그대로 넣습니다.','This part of the before-and-after photo is placed unchanged.')}</p>}
    <details className="carousel-crop-adjust">
      <summary>{t('사진 범위 조정','Adjust photo area')}</summary>
      {region.kind==='before-after'&&<p className="carousel-photo-help">{t('전·후 사진과 촬영 시점 표시가 함께 들어오게 조정해 주세요.','Include both photos and their timing labels in the selected area.')}</p>}
      <svg className="carousel-crop-source" viewBox={`0 0 ${asset.width} ${asset.height}`} role="img" aria-label={t('전체 원본과 선택 범위','Full original and selected area')}>
        <image href={asset.data} width={asset.width} height={asset.height}/>
        <rect {...rect} fill="none" stroke="#ed782c" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div className="carousel-crop-controls">
        <label>{t('왼쪽 위치','Left position')}<input type="range" min={0} max={1000-crop.width} step={1} value={crop.x} aria-valuetext={`${crop.x/10}%`} onChange={e=>adjust('x',Number(e.target.value))}/></label>
        <label>{t('위쪽 위치','Top position')}<input type="range" min={0} max={1000-crop.height} step={1} value={crop.y} aria-valuetext={`${crop.y/10}%`} onChange={e=>adjust('y',Number(e.target.value))}/></label>
        <label>{t('가로 범위','Width')}<input type="range" min={20} max={1000-crop.x} step={1} value={crop.width} aria-valuetext={`${crop.width/10}%`} onChange={e=>adjust('width',Number(e.target.value))}/></label>
        <label>{t('세로 범위','Height')}<input type="range" min={20} max={1000-crop.y} step={1} value={crop.height} aria-valuetext={`${crop.height/10}%`} onChange={e=>adjust('height',Number(e.target.value))}/></label>
      </div>
      <button type="button" className="carousel-crop-reset" onClick={()=>onChange({x:0,y:0,width:1000,height:1000})}>{t('사진 전체 사용','Use full photo')}</button>
    </details>
  </figure>;
}

export function CarouselEditor({plan,project,onChange,busy}:{plan:StoryPlan;project?:Project;onChange:(plan:StoryPlan)=>void;busy:boolean}){
  const {t}=useUiLanguage();
  const count=plan.cards.length,richer=(plan.version??1)>=2;
  const assets=project?referenceAssets(project):[],photos=new Map(assets.map((asset,index)=>[asset.sha256,{asset,number:index+1}]));
  const referenceRoles=new Map(plan.referenceRoles?.map(ref=>[ref.referenceId,ref.role])??[]);
  const logo=plan.campaignLogo,logoPhoto=logo&&photos.get(logo.referenceId);
  const warnings=carouselPlanWarnings(plan);
  // One optional shortcut: other opening lines. Free for the customer; prices and contacts are guarded on the server.
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState<{text:string;undo?:StoryPlan}|null>(null);
  const [hookOptions,setHookOptions]=useState<{original:string;options:HookResult['options']}|null>(null);
  const used=useRef(0);
  const alternatives=richer&&!!project&&count>=2;
  async function showAlternatives(){
    if(!project||pending)return;
    if(hookOptions){setHookOptions(null);return;}
    if(used.current>=rewriteLimitPerPlan){setNotice({text:t('문구를 직접 고쳐 주세요.','Edit the line directly.')});return;}
    used.current++;setPending(true);setNotice(null);
    try{const result=await requestRewrite<HookResult>(project,plan,'hook');setHookOptions({original:plan.cards[0].caption,options:result.options});}
    catch{setNotice({text:t('지금은 다른 문구를 못 만들었어요. 잠시 후 다시 눌러 주세요.','Could not suggest other lines right now. Try again shortly.')});}
    finally{setPending(false);}
  }
  function chooseHook(caption:string){
    if(caption===plan.cards[0].caption)return;
    onChange(applyHook(plan,caption));
    setNotice({undo:plan,text:t('첫 문구를 바꿨어요.','Changed the opening line.')});
  }
  function undo(){if(notice?.undo){onChange(notice.undo);setNotice(null);}}
  function edit<K extends keyof StoryCard>(index:number,field:K,value:StoryCard[K]){
    // An undo snapshot would discard this newer edit, so it expires here.
    if(notice?.undo)setNotice(null);
    onChange({...plan,cards:plan.cards.map((card,i)=>{
      if(i!==index)return card;
      const updated={...card,[field]:value};
      if(field==='scene')delete updated.actionType;
      return updated;
    })});
  }
  function crop(index:number,regionIndex:number,value:StoryCrop){
    edit(index,'protectedRegions',plan.cards[index].protectedRegions?.map((region,i)=>i===regionIndex?{...region,crop:value}:region));
  }
  const shared=<label>{t('공통 연출','Shared visual direction')}<textarea value={plan.continuity} maxLength={320} onChange={e=>onChange({...plan,continuity:e.target.value})}/></label>;
  return <fieldset disabled={busy||pending} className="carousel-editor">
    {logo&&logoPhoto&&<details className="carousel-direction"><summary>{t('모든 카드에 표시할 로고','Logo on every card')}</summary>
      <OriginalPhoto asset={logoPhoto.asset} region={{kind:'logo',crop:logo.crop}} cardNumber={1} photoNumber={logoPhoto.number} onChange={crop=>onChange({...plan,campaignLogo:{...logo,crop}})}/>
      <button type="button" onClick={()=>onChange({...plan,campaignLogo:null})}>{t('로고 제외','Omit logo')}</button>
    </details>}
    {richer?<details className="carousel-direction"><summary>{t('전체 연출 조정','Adjust shared direction')}</summary>{shared}</details>:shared}
    {warnings.includes('repeated-composition')&&<p className="carousel-plan-hint" role="status">{t('비슷한 구성이 반복됩니다. 장면을 조정할 수 있어요.','Some compositions repeat. You can adjust the scenes.')}</p>}
    {warnings.includes('repeated-copy')&&<p className="carousel-plan-hint" role="status">{t('같은 본문이나 구매 조건이 여러 장에 들어갔습니다. 생성 전에 각 장의 문구를 확인해 주세요.','Some cards repeat body copy or purchase terms. Review their wording before generating.')}</p>}
    {warnings.includes('unused-before-after')&&<p className="carousel-plan-hint" role="status">{t('첨부한 전후 사진이 구성에 포함되지 않았습니다.','The attached before-and-after photo is not included in this plan.')}</p>}
    {plan.cards.map((card,i)=>{
      const protectedIds=new Set(card.protectedRegions?.map(region=>region.referenceId)??[]);
      const referenced=(card.referenceIds??[]).filter(id=>!protectedIds.has(id));
      const missing=(card.referenceIds??[]).some(id=>!photos.has(id));
      const identity=card.protectedRegions?.some(region=>region.kind==='identity')||card.referenceIds?.some(id=>referenceRoles.get(id)==='identity');
      const modelChoice=plan.version===3&&project&&isServiceCategory(project.productProfile.category)&&!identity;
      const photoDetails=plan.version===3&&<>
        {referenced.some(id=>photos.has(id))&&<div className="carousel-reference-strip" aria-label={t('사용할 참조 사진','Reference photos for this card')}>
          {referenced.map(id=>{const photo=photos.get(id);return photo?<figure key={id}><img src={photo.asset.data} alt={t(`참조 사진 ${photo.number}`,`Reference photo ${photo.number}`)}/><figcaption>{t(`사진 ${photo.number}`,`Photo ${photo.number}`)}</figcaption></figure>:null;})}
        </div>}
        {card.protectedRegions?.map((region,index)=>{const photo=photos.get(region.referenceId);return photo&&validStoryCrop(region.crop)?<OriginalPhoto key={`${region.referenceId}-${index}`} asset={photo.asset} region={region} cardNumber={i+1} photoNumber={photo.number} onChange={value=>crop(i,index,value)}/>:null;})}
      </>;
      const scene=<label>{t('장면','Scene')}<textarea rows={3} maxLength={360} value={card.scene} onChange={e=>edit(i,'scene',e.target.value)}/></label>;
      return <section key={i} className="carousel-card-copy" aria-label={t(`${i+1}번 카드 구성`,`Card ${i+1} plan`)}>
        <h3><span>{t(`${i+1}장`,`Card ${i+1}`)}</span><svg aria-hidden="true" className="carousel-pencil" viewBox="0 0 24 24" width="16" height="16"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/></svg></h3>
        {i===0&&hookOptions?<div className="carousel-hook-options" role="radiogroup" aria-label={t('첫 문구 고르기','Choose the opening line')}>
          <p>{t('마음에 드는 문구를 누르세요','Tap the line you like')}</p>
          {[hookOptions.original,...hookOptions.options.map(option=>option.caption)].map(caption=><button type="button" role="radio" key={caption} aria-checked={card.caption===caption} onClick={()=>chooseHook(caption)}>{caption}</button>)}
        </div>:null}
        <label className="carousel-copy-title"><span className="sr-only">{t('이미지에 넣을 문구','On-image caption')}</span><input aria-label={t('이미지에 넣을 문구','On-image caption')} maxLength={richer?60:80} value={card.caption} onChange={e=>edit(i,'caption',e.target.value)}/></label>
        {richer&&<label className="carousel-copy-body"><span className="sr-only">{t('짧은 설명','Supporting copy')}</span><textarea aria-label={t('짧은 설명','Supporting copy')} rows={2} maxLength={140} value={card.body??''} onChange={e=>edit(i,'body',e.target.value)}/></label>}
        {i===0&&alternatives&&<button type="button" className="carousel-alt-link" aria-expanded={!!hookOptions} onClick={()=>void showAlternatives()}>{pending?t('문구 쓰는 중…','Writing…'):hookOptions?t('다른 문구 닫기','Close other lines'):t('↻ 다른 문구 보기','↻ See other lines')}</button>}
        {missing&&<p className="carousel-plan-hint" role="status">{t('이 구성에 연결된 원본 사진을 찾을 수 없어요. 사진을 다시 첨부해 주세요.','An original photo for this plan is missing. Add the photo again.')}</p>}
        {richer?<details className="carousel-direction carousel-card-details"><summary>{t('장면·사진 자세히','Scene and photo details')}</summary>
          {scene}
          {photoDetails}
          <label>{t('화면 배치','Layout')}<select value={card.layout} onChange={e=>edit(i,'layout',e.target.value as StoryCard['layout'])}><option value="immersive">{t('이미지를 크게','Large visual')}</option><option value="editorial">{t('설명과 이미지 나란히','Text beside the visual')}</option></select></label>
          {modelChoice&&<label>{t('광고 속 인물','Person in the ad')}<select value={card.modelPolicy} onChange={e=>edit(i,'modelPolicy',e.target.value as StoryCard['modelPolicy'])}><option value="preserve">{t('원본 인물 유지','Keep the original person')}</option><option value="new">{t('새 광고 모델','New advertising model')}</option><option value="none">{t('인물 없이','Without a person')}</option></select></label>}
          <label>{t('영상으로 만들 때의 움직임','Motion when used in a video')}<input maxLength={120} value={card.motion??''} onChange={e=>edit(i,'motion',e.target.value)}/></label>
        </details>:scene}
      </section>;
    })}
    {notice&&<p className="carousel-quick-notice" role="status">{notice.text}{notice.undo&&<button type="button" onClick={undo}>{t('되돌리기','Undo')}</button>}</p>}
  </fieldset>;
}
