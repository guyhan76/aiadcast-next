import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Download,ImagePlus,Plus,Share2,Sparkles,Trash2} from 'lucide-react';
import {useUiLanguage} from './ui-language';
import {storageNamespace} from './beta-session';
import {apiRequest} from './generation-client';
import {offlineDemo} from './demo-mode';
import {exportBatch} from './batch-export';
import {newProject,type Asset} from './model';
import {withCreative} from './creative';
import {planCarousel} from './carousel-planner';
import {carouselStyles,type CarouselStyle,type StoryPlan} from './story-carousel';
import {normalizeShortformUrl,type ShortformDraft,type ShortformSource} from './shortform';
import {readShortformSource} from './shortform-media';
import {renderCarouselImage,renderShortform,shortformCapability,shortformError} from './shortform-render';
import {ShortformPreview} from './ShortformPreview';
import {addMixedSources,applyMixedCarouselPlan,createMixedCard,mixedCardDraft,mixedCardIssue,mixedCarouselBytes,mixedCarouselIssue,mixedCarouselLimits,mixedCarouselOutputFormat,replaceMixedSource,type MixedCarouselCard,type MixedCarouselDraft,type MixedCarouselPostingMode} from './mixed-carousel';
import './mixed-carousel.css';

type Props={draft:MixedCarouselDraft;owner?:string;change:(draft:MixedCarouselDraft)=>void;onNew:()=>void;onAi?:(draft:ShortformDraft,cardId:string,kind?:'product'|'service')=>void};
type Output={file:File;url:string;snapshot:MixedCarouselDraft};
const styleLabels:Record<CarouselStyle,[string,string]>={auto:['자동 추천','Recommended automatically'],story:['질문과 이야기','Questions and stories'],service:['상품·서비스 소개','Introduce a product or service'],expert:['전문성·신뢰 강조','Expertise and trust'],editorial:['설명과 이미지','Copy and images'],seasonal:['시즌·선물 연출','Seasonal and gift ideas']};
const accept='image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm';

function SourceThumbnail({source}:{source?:ShortformSource}){
  const [url,setUrl]=useState('');
  useEffect(()=>{if(!source){setUrl('');return;}const value=URL.createObjectURL(source.file);setUrl(value);return()=>URL.revokeObjectURL(value);},[source?.file]);
  if(!source||!url)return <span className="mc-thumb-empty"><ImagePlus size={25} aria-hidden="true"/></span>;
  return source.kind==='image'?<img src={url} alt=""/>:<video src={url} muted playsInline preload="metadata" aria-hidden="true"/>;
}
async function plannerPhoto(source:ShortformSource,signal:AbortSignal):Promise<Asset>{
  signal.throwIfAborted();
  const data=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader(),clean=()=>signal.removeEventListener('abort',abort);
    const abort=()=>{reader.abort();clean();reject(new DOMException('Cancelled','AbortError'));};
    reader.onload=()=>{clean();resolve(String(reader.result));};reader.onerror=()=>{clean();reject(Error('SHORTFORM_UNREADABLE'));};
    signal.addEventListener('abort',abort,{once:true});reader.readAsDataURL(source.file);
  });
  signal.throwIfAborted();
  const hash=await crypto.subtle.digest('SHA-256',await source.file.arrayBuffer());signal.throwIfAborted();
  return {data,name:source.name,width:source.width,height:source.height,sha256:Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')};
}

export function MixedCarouselStudio({draft,owner:providedOwner,change,onNew,onAi}:Props){
  const {t}=useUiLanguage(),id=useId();
  const [owner]=useState(()=>providedOwner??storageNamespace());
  const latest=useRef(draft);latest.current=draft;
  const previous=useRef(draft),alive=useRef(true),task=useRef<AbortController|null>(null);
  const [selected,setSelected]=useState(draft.cards[0].id),[busy,setBusy]=useState(false),[cancelling,setCancelling]=useState(false),[progress,setProgress]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[outputs,setOutputs]=useState<Record<string,Output>>({});
  const outputRef=useRef<Record<string,Output>>({}),urls=useRef(new Set<string>());
  const [suggestion,setSuggestion]=useState<{snapshot:MixedCarouselDraft;plan:StoryPlan}>();
  const [capability,setCapability]=useState<{available:boolean;reason?:string}>(),[capabilityAttempt,setCapabilityAttempt]=useState(0);
  const addInput=useRef<HTMLInputElement>(null),replaceInput=useRef<HTMLInputElement>(null),replacement=useRef<string|undefined>(undefined);
  const selectedIndex=Math.max(0,draft.cards.findIndex(card=>card.id===selected)),card=draft.cards[selectedIndex];
  const preview=useMemo(()=>mixedCardDraft(draft,selectedIndex),[draft,selectedIndex]);
  const output=outputs[card.id]?.snapshot===draft?outputs[card.id]:undefined;
  const commonIssue=mixedCarouselIssue(draft),cardIssue=mixedCardIssue(draft,selectedIndex);
  const readyCount=draft.cards.filter((_,index)=>!mixedCardIssue(draft,index)).length;
  const hasVideo=draft.cards.some(card=>card.source?.kind==='video');
  const outputFormat=mixedCarouselOutputFormat(draft);
  const readyFiles=draft.cards.filter(card=>outputs[card.id]?.snapshot===draft).length;
  function clearOutputs(){urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();outputRef.current={};setOutputs({});}
  function current(snapshot:MixedCarouselDraft,signal?:AbortSignal){signal?.throwIfAborted();if(storageNamespace()!==owner||latest.current!==snapshot)throw Error('SESSION_CHANGED');}
  function describe(error:unknown){
    const code=error instanceof Error?error.message:'';
    const known:Record<string,[string,string]>={
      MIXED_TOO_MANY_CARDS:['카드는 최대 10장까지 추가할 수 있어요.','Add up to 10 cards.'],
      MIXED_TOTAL_BYTES:['자료 한 개는 20MB, 전체 자료는 40MB 이하로 첨부해 주세요.','Use files up to 20MB each and 40MB in total.'],
      MIXED_CARD_MISSING:['이 카드를 찾을 수 없어요. 다른 카드를 선택해 주세요.','This card is no longer available. Select another card.'],
      ASSISTANT_DISABLED:['현재 계정에서는 AI 구성을 사용할 수 없어요. 직접 문구를 입력할 수 있습니다.','AI planning is unavailable for this account. You can enter the copy yourself.'],
      PROVIDER_NOT_CONFIGURED:['AI 구성 연결을 준비 중이에요. 잠시 후 다시 시도해 주세요.','AI planning is not connected yet. Please try again later.'],
      ASSISTANT_ALREADY_RUNNING:['다른 구성안을 작성 중이에요. 잠시 후 다시 시도해 주세요.','Another plan is being prepared. Please try again shortly.'],
      PROVIDER_RATE_LIMITED:['AI 구성이 잠시 혼잡해요. 조금 후 다시 시도해 주세요.','AI planning is busy. Please try again shortly.'],
      PROVIDER_INVALID_RESPONSE:['구성안을 완성하지 못했어요. 입력 내용을 확인하고 다시 시도해 주세요.','The plan was not completed. Check the brief and retry.'],
      PROVIDER_INCOMPLETE_RESPONSE:['구성안이 끝까지 도착하지 않았어요. 다시 시도해 주세요.','The plan was incomplete. Please retry.'],
      INVALID_STORY_PLAN:['현재 카드 수에 맞는 구성안을 받지 못했어요. 다시 시도해 주세요.','The plan did not match the current cards. Please retry.'],
      INVALID_ASSISTANT_REQUEST:['소개할 내용과 원하는 마지막 안내를 확인한 뒤 다시 시도해 주세요.','Check the advertising brief and closing action, then retry.'],
      API_UNAVAILABLE:['서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요. 입력한 구성은 유지됩니다.','Could not connect to the server. Please retry shortly. Your composition is still here.'],
      SESSION_CHANGED:['계정 또는 구성이 바뀌었어요. 현재 구성에서 다시 시도해 주세요.','The account or composition changed. Retry from the current composition.'],
      SHORTFORM_UNAVAILABLE:['현재 서버에서 MP4 제작을 사용할 수 없어요. 사진 카드는 PNG로 만들 수 있습니다.','MP4 creation is unavailable on this server. Photo cards can still be prepared as PNG files.'],
      SHORTFORM_DEMO:['둘러보기에서는 원본을 편집할 수 있어요. AI 구성과 MP4 제작은 로그인 후 사용할 수 있습니다.','You can edit originals in the demo. Sign in for AI planning and MP4 creation.'],
      AUTH_REQUIRED:['로그인 상태를 확인한 뒤 다시 시도해 주세요.','Check your sign-in and retry.'],
      SHARE_UNAVAILABLE:['이 환경에서는 파일 공유를 사용할 수 없어요. 저장 버튼을 눌러 주세요.','File sharing is unavailable here. Use Save instead.'],
    };
    return known[code]?t(...known[code]):t(shortformError(error),'Could not prepare this card. Check the file, copy and timing, then retry.');
  }
  function issueText(value:string){
    const english:Record<string,string>={
      '이 카드에 사진이나 영상을 첨부해 주세요.':'Add a photo or video to this card.',
      '제목을 80자 이내로 입력해 주세요.':'Enter a headline of up to 80 characters.',
      '강조할 내용은 240자 이내, 최대 세 줄로 입력해 주세요.':'Keep the body and closing message within 240 characters and three lines.',
      '장면 길이는 1~30초, 시작 시간은 0초 이상으로 입력해 주세요.':'Use a duration of 1–30 seconds and a start time of zero or later.',
      '1초 이상, 1분 미만 영상에서 재생할 구간을 선택해 주세요.':'Choose a valid segment within a video lasting at least one second and less than one minute.',
      '첨부 자료의 전체 용량은 40MB 이하여야 해요.':'The assets must total 40MB or less.',
      '마지막 행동 안내와 http:// 또는 https://로 시작하는 연결 주소를 확인해 주세요.':'Check the closing action and its http:// or https:// destination.',
    };
    return t(value,english[value]??'Check this card’s file, copy and timing.');
  }
  useEffect(()=>{
    alive.current=true;
    const session=()=>{task.current?.abort();clearOutputs();setSuggestion(undefined);setNotice('');};
    window.addEventListener('aiadcast-session-change',session);
    return()=>{alive.current=false;task.current?.abort();urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();window.removeEventListener('aiadcast-session-change',session);};
  },[]);
  useEffect(()=>{
    if(previous.current===draft)return;previous.current=draft;task.current?.abort();clearOutputs();setSuggestion(undefined);setError('');setNotice('');
    if(!draft.cards.some(item=>item.id===selected))setSelected(draft.cards[0].id);
  },[draft]);
  useEffect(()=>{
    if(!hasVideo){setCapability(undefined);return;}
    const controller=new AbortController();setCapability(undefined);
    void shortformCapability(controller.signal).then(value=>{if(alive.current&&!controller.signal.aborted&&storageNamespace()===owner)setCapability(value);}).catch(cause=>{if(alive.current&&!controller.signal.aborted)setCapability({available:false,reason:cause instanceof Error?cause.message:'SHORTFORM_UNAVAILABLE'});});
    return()=>controller.abort();
  },[hasVideo,capabilityAttempt,owner]);
  function edit(patch:Partial<MixedCarouselDraft>){
    if(task.current||storageNamespace()!==owner)return;clearOutputs();setSuggestion(undefined);setError('');setNotice('');
    const changedBrief=('brief' in patch&&patch.brief!==latest.current.brief)||('style' in patch&&patch.style!==latest.current.style);
    change({...latest.current,...patch,...(changedBrief?{resolvedStyle:undefined,continuity:''}:{})});
  }
  function editCard(cardId:string,patch:Partial<MixedCarouselCard>){edit({cards:latest.current.cards.map(card=>card.id===cardId?{...card,...patch}:card)});}
  function editSource(patch:Partial<ShortformSource>){if(card.source)editCard(card.id,{source:{...card.source,...patch}});}
  function move(offset:number){const cards=[...latest.current.cards],target=selectedIndex+offset;if(target<0||target>=cards.length)return;[cards[selectedIndex],cards[target]]=[cards[target],cards[selectedIndex]];edit({cards});}
  function start(message:string){
    if(task.current||!alive.current||storageNamespace()!==owner)return;
    const controller=new AbortController();task.current=controller;setBusy(true);setCancelling(false);setProgress(message);setError('');setNotice('');return controller;
  }
  function finish(controller:AbortController){if(task.current===controller){task.current=null;if(alive.current){setBusy(false);setCancelling(false);setProgress('');}}}
  function cancel(){if(task.current){setCancelling(true);task.current.abort();}}
  async function upload(files:File[],target?:string){
    if(task.current||!files.length)return;const snapshot=latest.current;
    const count=target?snapshot.cards.length:snapshot.cards.length+Math.max(0,files.length-snapshot.cards.filter(card=>!card.source).length);
    if(count>10){setError(describe(Error('MIXED_TOO_MANY_CARDS')));return;}
    const before=mixedCarouselBytes(snapshot)-(target?snapshot.cards.find(card=>card.id===target)?.source?.file.size??0:0);
    if(files.some(file=>!file.size||file.size>mixedCarouselLimits.fileBytes)||before+files.reduce((n,file)=>n+file.size,0)>mixedCarouselLimits.totalBytes){setError(describe(Error('MIXED_TOTAL_BYTES')));return;}
    const controller=start(t('사진·영상을 확인하고 있습니다…','Checking photos and videos…'));if(!controller)return;
    try{
      const sources=[];for(const file of files){current(snapshot,controller.signal);sources.push(await readShortformSource(file,controller.signal));}
      current(snapshot,controller.signal);
      const next=target?replaceMixedSource(snapshot,target,sources[0]):addMixedSources(snapshot,sources);
      clearOutputs();change(next);if(target)setSelected(target);
    }catch(cause){if(alive.current&&!controller.signal.aborted&&storageNamespace()===owner)setError(describe(cause));}
    finally{finish(controller);}
  }
  async function plan(){
    const snapshot=latest.current;if(task.current||!snapshot.brief.trim())return;
    const controller=start(t('AI가 카드 구성을 만들고 있습니다…','AI is preparing the card plan…'));if(!controller)return;
    try{
      if(offlineDemo())throw Error('SHORTFORM_DEMO');
      const status=await apiRequest<{assistant?:{available:boolean;reason?:string}}>('/api/status',undefined,controller.signal);
      if(status.assistant?.available===false)throw Error(status.assistant.reason??'ASSISTANT_DISABLED');
      current(snapshot,controller.signal);
      let project=newProject();project={...project,id:snapshot.id,locale:snapshot.locale,storyCarousel:true,carouselStyle:snapshot.style,requestedImageCount:snapshot.cards.length,format:'4:5',
        productName:snapshot.brief.split('\n')[0].slice(0,100),productProfile:{...project.productProfile,material:snapshot.brief}};
      project=withCreative(project,{note:snapshot.finalCta.trim()?`사용자가 요청한 마지막 행동 안내: ${snapshot.finalCta.trim()}`:'CTA를 넣지 마세요. 제공 정보만으로 마지막 장을 마무리하세요.'});
      const photos:Asset[]=[],hashes=new Set<string>();
      for(const card of snapshot.cards){
        if(card.source?.kind!=='image')continue;
        const photo=await plannerPhoto(card.source,controller.signal);current(snapshot,controller.signal);
        if(!hashes.has(photo.sha256)){hashes.add(photo.sha256);photos.push(photo);}
      }
      project={...project,product:photos[0]??null,references:photos.slice(1)};
      const result=await planCarousel(project,controller.signal,snapshot.cards.length);current(snapshot,controller.signal);
      setSuggestion({snapshot,plan:result});setNotice(t('문구와 구성을 확인한 뒤 적용해 주세요.','Review the copy and composition before applying the plan.'));
    }catch(cause){if(alive.current&&!controller.signal.aborted&&storageNamespace()===owner)setError(describe(cause));}
    finally{finish(controller);}
  }
  async function prepare(cardIds:string[]){
    if(task.current)return;const snapshot=latest.current,issue=mixedCarouselIssue(snapshot);
    if(issue){setError(issueText(issue));return;}
    for(const id of cardIds){const index=snapshot.cards.findIndex(card=>card.id===id),issue=mixedCardIssue(snapshot,index);if(issue){setSelected(id);setError(issueText(issue));return;}}
    if(cardIds.some(id=>snapshot.cards.find(card=>card.id===id)?.source?.kind==='video')&&!capability?.available){setError(describe(Error(capability?.reason??'SHORTFORM_UNAVAILABLE')));return;}
    const controller=start(t('카드 파일을 준비하고 있습니다…','Preparing card files…'));if(!controller)return;
    let activeIndex=0;
    try{
      for(const [position,id] of cardIds.entries()){
        current(snapshot,controller.signal);activeIndex=snapshot.cards.findIndex(card=>card.id===id);
        if(outputRef.current[id]?.snapshot===snapshot)continue;
        const item=snapshot.cards[activeIndex],input=mixedCardDraft(snapshot,activeIndex);
        setProgress(t(`${position+1}/${cardIds.length} · ${activeIndex+1}번 카드 파일을 만들고 있습니다…`,`${position+1}/${cardIds.length} · Preparing card ${activeIndex+1}…`));
        const file=item.source?.kind==='video'?await renderShortform(input,controller.signal):await renderCarouselImage(input,controller.signal);
        current(snapshot,controller.signal);
        const extension=item.source?.kind==='video'?'mp4':'png';
        const named=new File([file],`aiadcast-${snapshot.id.slice(0,8)}-${String(activeIndex+1).padStart(2,'0')}.${extension}`,{type:file.type});
        const url=URL.createObjectURL(named);urls.current.add(url);
        const result={file:named,url,snapshot};outputRef.current={...outputRef.current,[id]:result};setOutputs(outputRef.current);
      }
      setNotice(t('파일이 준비됐습니다. 카드별로 저장하거나 공유해 주세요.','Your files are ready. Save or share each card.'));
    }catch(cause){if(alive.current&&!controller.signal.aborted&&storageNamespace()===owner)setError(t(`${activeIndex+1}번 카드: `,`Card ${activeIndex+1}: `)+describe(cause));}
    finally{finish(controller);}
  }
  async function save(cardId:string,mode:'save'|'share'){
    const snapshot=latest.current,result=outputRef.current[cardId];if(task.current||result?.snapshot!==snapshot)return;
    const controller=start(mode==='share'?t('공유를 준비하고 있습니다…','Preparing to share…'):t('저장을 준비하고 있습니다…','Preparing to save…'));if(!controller)return;
    try{current(snapshot,controller.signal);await exportBatch([result.file],mode,controller.signal);current(snapshot,controller.signal);setNotice(mode==='share'?t('공유 창을 확인해 주세요.','Check the share dialog.'):t('다운로드 또는 저장 창을 확인해 주세요.','Check the download or save dialog.'));}
    catch(cause){if(alive.current&&!controller.signal.aborted&&storageNamespace()===owner)setError(mode==='share'?describe(cause):t('파일을 저장하지 못했어요. 다시 시도해 주세요.','Could not save the file. Please retry.'));}
    finally{finish(controller);}
  }
  function aiMotion(){
    if(!onAi||task.current||!card.source||storageNamespace()!==owner)return;
    const input=mixedCardDraft(draft,selectedIndex),style=draft.style==='auto'?draft.resolvedStyle:draft.style;
    onAi({...input,title:card.title||draft.brief.split('\n')[0].slice(0,80),highlights:[card.body,card.sceneNote&&`장면 연출: ${card.sceneNote}`,card.motionNote&&`움직임 요청: ${card.motionNote}`].filter(Boolean).join('\n')},card.id,style==='service'||style==='expert'?'service':'product');
  }
  return <div className="mc-studio" data-format={outputFormat}>
    <header className="mc-heading"><div><h1>{t('사진·영상 캐러셀 만들기','Create a mixed-media carousel')}</h1><p>{t('원본 사진과 짧은 영상을 한 게시물 순서로 구성하세요.','Arrange original photos and short videos into one ordered post.')}</p></div><button type="button" disabled={busy} onClick={()=>{if(!task.current)onNew();}}>{t('새 구성','Start new')}</button></header>
    {busy&&<div className="mc-progress" role="status"><p>{cancelling?t('취소 중…','Cancelling…'):progress}</p><button type="button" disabled={cancelling} onClick={cancel}>{t('취소','Cancel')}</button></div>}
    <fieldset className="mc-fields" disabled={busy}>
      <section className="mc-section" aria-labelledby={id+'-brief'}><h2 id={id+'-brief'}>{t('광고할 내용','Your advertising brief')}</h2>
        <label className="mc-field"><span>{t('상품·서비스와 전달할 내용','Product, service and key facts')}</span><textarea maxLength={1800} rows={4} value={draft.brief} placeholder={t('무엇을 소개하나요? 실제 특징, 가격, 행사 정보를 적어 주세요.','What are you advertising? Add actual features, prices or offer details.')} onChange={e=>edit({brief:e.target.value})}/></label>
        <label className="mc-field"><span>{t('게시 목적','Publishing purpose')}</span><select aria-label={t('게시 목적','Publishing purpose')} value={draft.postingMode??'post'} onChange={e=>edit({postingMode:e.target.value as MixedCarouselPostingMode})}><option value="post">{t('인스타 게시물·홍보','Instagram post / Boost')}</option><option value="ads">{t('Meta 광고 관리자','Meta Ads Manager')}</option></select></label>
        <p className="mc-ratio-summary" role="status">{t(`추천 출력 비율 ${outputFormat}`,`Recommended output ${outputFormat}`)}{draft.postingMode==='ads'&&!hasVideo?t(' · 영상 추가 시 1:1',' · 1:1 when video is added'):''}</p>
        <details className="mc-options"><summary>{t('마지막 안내·스타일 (선택)','Closing action and style (optional)')}</summary>
          <label className="mc-field"><span>{t('마지막 행동 안내','Closing action')}</span><input maxLength={24} value={draft.finalCta} placeholder={t('예: 자세히 보기','For example: Learn more')} onChange={e=>edit({finalCta:e.target.value})}/></label>
          <label className="mc-field"><span>{t('연결 주소 (선택)','Destination URL (optional)')}</span><input type="url" inputMode="url" maxLength={2048} value={draft.ctaUrl} placeholder="https://example.com" autoCapitalize="none" spellCheck={false} aria-invalid={!!draft.ctaUrl&&!normalizeShortformUrl(draft.ctaUrl)} onChange={e=>edit({ctaUrl:e.target.value})}/></label>
          <label className="mc-field"><span>{t('구성 스타일','Composition style')}</span><select value={draft.style} onChange={e=>edit({style:e.target.value as CarouselStyle})}>{carouselStyles.map(style=><option key={style} value={style}>{t(...styleLabels[style])}</option>)}</select></label>
          <label className="mc-field"><span>{t('광고 문구 언어','Advertising copy language')}</span><select value={draft.locale} onChange={e=>edit({locale:e.target.value as 'ko'|'en'})}><option value="ko">한국어</option><option value="en">English</option></select></label>
        </details>
        <button type="button" className="mc-wide" disabled={!draft.brief.trim()} onClick={()=>void plan()}><Sparkles size={19} aria-hidden="true"/>{t('AI 구성 만들기','Create an AI plan')}</button><p className="mc-help">{t('현재 카드 수에 맞춰 제목과 본문을 제안합니다. 적용 전에 확인할 수 있어요.','Get headline and body suggestions for the current card count. Review before applying.')}</p>
      </section>
      {suggestion?.snapshot===draft&&<section className="mc-section mc-plan" aria-label={t('AI 구성안','AI plan')}><h2>{t('AI 구성안','AI plan')}</h2><p>{suggestion.plan.continuity}</p><ol>{suggestion.plan.cards.map((item,index)=><li key={index}><strong>{index+1}. {item.caption}</strong>{item.body&&<p>{item.body}</p>}<small>{item.layout==='immersive'?t('전체 화면','Full image'):t('글과 사진 나누기','Split copy and image')}</small></li>)}</ol><p className="mc-help">{t('원본 자료와 순서는 유지합니다. 이미 문구가 있는 이미지는 문구 표시를 직접 켤 때까지 원본으로 표시합니다.','Original assets and order are kept. Images with existing copy keep their original view until you turn on text.')}</p><div className="mc-inline-actions"><button type="button" className="primary-action" onClick={()=>{if(suggestion.snapshot===latest.current)edit(applyMixedCarouselPlan(latest.current,suggestion.plan));}}>{t('구성 적용','Apply plan')}</button><button type="button" onClick={()=>setSuggestion(undefined)}>{t('닫기','Close')}</button></div></section>}
      <section className="mc-section" aria-labelledby={id+'-cards'}><div className="mc-section-title"><h2 id={id+'-cards'}>{t('카드 구성','Your cards')}</h2><strong>{draft.cards.length}{t('장',' cards')} · {outputFormat}</strong></div>
        <input ref={addInput} className="mc-file-input" type="file" accept={accept} multiple aria-label={t('캐러셀 사진·영상 첨부','Add carousel photos and videos')} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void upload(files);}}/>
        <input ref={replaceInput} className="mc-file-input" type="file" accept={accept} aria-label={t('선택 카드 자료 바꾸기','Replace selected card asset')} onChange={e=>{const files=Array.from(e.target.files??[]),target=replacement.current;e.target.value='';if(target)void upload(files,target);}}/>
        <button type="button" className="mc-upload" onClick={()=>addInput.current?.click()}><ImagePlus size={26} aria-hidden="true"/><strong>{t('사진·영상 첨부','Add photos and videos')}</strong><span>{t('여러 개를 한 번에 선택할 수 있어요.','Select several files at once.')}</span></button>
        <p className="mc-help">{t('2~10장 · 파일당 20MB · 전체 40MB · 영상 원본은 60초 미만','2–10 cards · 20MB per file · 40MB total · original videos under 60 seconds')}<br/>{t(`현재 ${(mixedCarouselBytes(draft)/1024/1024).toFixed(1)}MB`,`Currently ${(mixedCarouselBytes(draft)/1024/1024).toFixed(1)}MB`)}</p>
        <ol className="mc-card-strip">{draft.cards.map((item,index)=><li key={item.id}><button type="button" className="mc-card-choice" aria-pressed={item.id===card.id} aria-label={t(`${index+1}번 카드 선택`,`Select card ${index+1}`)} onClick={()=>setSelected(item.id)}><div className="mc-card-thumb"><SourceThumbnail source={item.source}/></div><strong>{index+1}{t('번 카드',' · Card')}</strong><span>{item.source?.kind==='video'?'MP4':item.source?'PNG':t('자료 없음','Empty')}</span></button></li>)}</ol>
        {draft.cards.length<10&&<button type="button" className="mc-wide" onClick={()=>{const added=createMixedCard();edit({cards:[...draft.cards,added]});setSelected(added.id);}}><Plus size={19} aria-hidden="true"/>{t('빈 카드 추가','Add an empty card')}</button>}
      </section>
      <section className="mc-section" aria-labelledby={id+'-edit'}><h2 id={id+'-edit'}>{t(`${selectedIndex+1}번 카드 편집`,`Edit card ${selectedIndex+1}`)}</h2>
        <div className="mc-inline-actions"><button type="button" disabled={selectedIndex===0} aria-label={t('선택 카드 앞으로','Move selected card earlier')} onClick={()=>move(-1)}><ArrowUp size={17} aria-hidden="true"/>{t('앞으로','Earlier')}</button><button type="button" disabled={selectedIndex===draft.cards.length-1} aria-label={t('선택 카드 뒤로','Move selected card later')} onClick={()=>move(1)}><ArrowDown size={17} aria-hidden="true"/>{t('뒤로','Later')}</button><button type="button" disabled={draft.cards.length<=2} onClick={()=>edit({cards:draft.cards.filter(item=>item.id!==card.id)})}><Trash2 size={17} aria-hidden="true"/>{t('카드 삭제','Remove card')}</button></div>
        <button type="button" className="mc-wide" onClick={()=>{replacement.current=card.id;replaceInput.current?.click();}}>{card.source?t('이 카드 자료 바꾸기','Replace this card’s asset'):t('이 카드에 자료 선택','Choose an asset for this card')}</button>
        {card.source&&<p className="mc-source-name">{card.source.name} · {card.source.kind==='video'?'MP4': 'PNG'}</p>}
        <label className="mc-toggle"><input type="checkbox" checked={card.showText} onChange={e=>editCard(card.id,{showText:e.target.checked})}/><span>{t('문구 표시','Show text')}</span></label>
        {!card.showText&&<p className="mc-help">{t('사진·영상 원본을 그대로 표시합니다. 이미 합쳐진 글자는 이곳에서 수정되지 않습니다.','Show the original photo or video. Existing baked-in text cannot be edited here.')}</p>}
        {card.showText&&<><label className="mc-field"><span>{t('카드 제목','Card headline')}</span><input maxLength={80} value={card.title} onChange={e=>editCard(card.id,{title:e.target.value})}/></label><label className="mc-field"><span>{t('카드 본문','Card body')}</span><textarea maxLength={240} rows={3} value={card.body} onChange={e=>{if(e.target.value.split('\n').filter(line=>line.trim()).length>3){setError(t('카드 본문은 최대 3줄로 입력해 주세요.','Use up to three non-empty lines for the card body.'));return;}editCard(card.id,{body:e.target.value});}}/></label><div className="mc-layouts" role="group" aria-label={t('카드 배치','Card layout')}><button type="button" aria-pressed={card.layout==='editorial'} onClick={()=>editCard(card.id,{layout:'editorial'})}>{t('글과 사진 나누기','Split copy and image')}</button><button type="button" aria-pressed={card.layout==='immersive'} onClick={()=>editCard(card.id,{layout:'immersive'})}>{t('전체 화면','Full image')}</button></div></>}
        {card.source?.kind==='video'&&<><div className="mc-timing"><label className="mc-field"><span>{t('시작(초)','Start (seconds)')}</span><input type="number" min={0} step={.1} max={card.source.mediaDuration??59.9} value={card.source.start} onChange={e=>editSource({start:e.target.value===''?0:Number(e.target.value)})}/></label><label className="mc-field"><span>{t('길이(초)','Duration (seconds)')}</span><input type="number" min={1} max={30} step={.1} value={card.source.duration||''} onChange={e=>editSource({duration:e.target.value===''?0:Number(e.target.value)})}/></label></div><p className="mc-help">{t('카드 한 장은 1~30초입니다. 원본 영상의 움직임을 유지합니다.','Each video card lasts 1–30 seconds and keeps the original movement.')}</p><label className="mc-toggle"><input type="checkbox" checked={card.sound} onChange={e=>editCard(card.id,{sound:e.target.checked})}/><span>{t('원본 영상 소리 사용','Use original video sound')}</span></label></>}
        {(card.sceneNote||card.motionNote)&&<details className="mc-options"><summary>{t('AI 연출 제안','AI direction notes')}</summary>{card.sceneNote&&<p>{card.sceneNote}</p>}{card.motionNote&&<p>{card.motionNote}</p>}</details>}
        {onAi&&<><button type="button" className="mc-wide" disabled={!card.source} onClick={aiMotion}><Sparkles size={18} aria-hidden="true"/>{t('이 카드에 AI 움직임 만들기','Create AI motion for this card')}</button><p className="mc-help">{t('AI 영상 화면에서 요청과 비용을 확인한 뒤 생성합니다.','Review the request and cost in AI video creation before generating.')}</p></>}
      </section>
    </fieldset>
    <section className="mc-section mc-preview" aria-labelledby={id+'-preview'}><h2 id={id+'-preview'}>{output?t('저장할 파일 미리보기','Prepared file preview'):t('카드 미리보기','Card preview')}</h2>
      {output?(output.file.type.startsWith('video/')?<video className="mc-rendered" src={output.url} controls playsInline preload="metadata" aria-label={t('완성한 영상 카드','Prepared video card')}/>:<img className="mc-rendered" src={output.url} alt={t('완성한 이미지 카드','Prepared image card')}/>):card.source?<ShortformPreview draft={preview}/>:<div className="mc-preview-empty"><ImagePlus size={36} aria-hidden="true"/><p>{t('자료를 선택하면 여기서 확인할 수 있어요.','Choose an asset to preview it here.')}</p></div>}
      {!output&&card.source&&cardIssue&&<p className="mc-help" role="status">{issueText(cardIssue)}</p>}
      {selectedIndex===draft.cards.length-1&&normalizeShortformUrl(draft.ctaUrl)&&<p className="mc-help"><a href={normalizeShortformUrl(draft.ctaUrl)} target="_blank" rel="noopener noreferrer">{t('연결 주소 확인','Check destination')}</a> · {t('게시할 때 연결 주소를 따로 설정하세요. 파일 속 버튼은 클릭되지 않습니다.','Set the destination separately when posting. Buttons inside the file are not clickable.')}</p>}
      <button type="button" className="mc-wide" disabled={busy||!!commonIssue||!!cardIssue||(card.source?.kind==='video'&&!capability?.available)} onClick={()=>void prepare([card.id])}>{card.source?.kind==='video'?t('이 카드 MP4 만들기','Prepare this card as MP4'):t('이 카드 PNG 만들기','Prepare this card as PNG')}</button>
    </section>
    {error&&<p className="mc-error" role="alert">{error}</p>}
    {!error&&commonIssue&&<p className="mc-error" role="status">{issueText(commonIssue)}</p>}
    {notice&&<p className="mc-notice" role="status">{notice}</p>}
    {hasVideo&&capability?.available===false&&<p className="mc-help" role="status">{describe(Error(capability.reason??'SHORTFORM_UNAVAILABLE'))}<button type="button" disabled={busy} onClick={()=>setCapabilityAttempt(n=>n+1)}>{t('다시 확인','Check again')}</button></p>}
    {!busy&&<button type="button" className="mc-wide primary-action" disabled={!!commonIssue||readyCount!==draft.cards.length||(hasVideo&&!capability?.available)} onClick={()=>void prepare(draft.cards.map(card=>card.id))}>{t(`전체 ${draft.cards.length}장 파일 만들기`,`Prepare all ${draft.cards.length} card files`)}</button>}
    <p className="mc-help">{t('사진 카드는 PNG, 영상 카드는 MP4로 각각 저장합니다. 순서대로 게시물에 첨부하세요.','Photo cards are saved as PNG and video cards as MP4. Attach them to your post in order.')}</p>
    {readyFiles>0&&<section className="mc-section" aria-labelledby={id+'-files'}><h2 id={id+'-files'}>{t('준비된 파일','Prepared files')} · {readyFiles}/{draft.cards.length}</h2><ol className="mc-files">{draft.cards.map((item,index)=>{const file=outputs[item.id];return file?.snapshot===draft?<li key={item.id}><strong>{index+1}{t('번 카드',' · Card')} · {file.file.type.startsWith('video/')?'MP4':'PNG'}</strong><div className="mc-inline-actions"><button type="button" disabled={busy} aria-label={t(`${index+1}번 카드 저장`,`Save card ${index+1}`)} onClick={()=>void save(item.id,'save')}><Download size={18} aria-hidden="true"/>{t('저장','Save')}</button><button type="button" disabled={busy} aria-label={t(`${index+1}번 카드 공유`,`Share card ${index+1}`)} onClick={()=>void save(item.id,'share')}><Share2 size={18} aria-hidden="true"/>{t('공유','Share')}</button></div></li>:null;})}</ol></section>}
  </div>;
}
