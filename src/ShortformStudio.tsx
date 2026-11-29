import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ArrowDownToLine,Copy,ImagePlus,Plus,Sparkles,Trash2,X} from 'lucide-react';
import {useUiLanguage} from './ui-language';
import {exportBatch} from './batch-export';
import {shortformDuration,shortformIssue,normalizeShortformUrl,shortformPublishingText,shortformLimits,type ShortformDraft,type ShortformSource} from './shortform';
import {readShortformSource} from './shortform-media';
import {renderShortform,shortformCapability,shortformError} from './shortform-render';
import {ShortformPreview} from './ShortformPreview';
import {currentFeedMotionPlan,feedMotionKey,feedRenderDraft,localFeedMotionPlan,validFeedMotionPlan,feedPoints} from './feed-motion-plan';
import {loadFeedMotionLogo,requestFeedMotionPlan} from './feed-motion-client';
import './shortform-studio.css';

type Props={draft:ShortformDraft;change:(draft:ShortformDraft)=>void;onNew:()=>void;onAi?:(draft:ShortformDraft)=>void;variant?:'feed'|'reels'};
type Work='reading'|'planning'|'rendering'|'saving';
type Output={file:File;url:string;draft:ShortformDraft};
const {sources:maxFiles,fileBytes:maxFileBytes,totalBytes:maxTotalBytes}=shortformLimits;
const englishProblems:Record<string,string>={
  '사진 또는 1분 미만 영상을 첨부해 주세요.':'Add a photo or a video under one minute.',
  '사진과 영상은 합쳐서 최대 8개까지 사용할 수 있어요.':'Use up to 8 photos and videos in total.',
  '제목을 80자 이내로 입력해 주세요.':'Enter a title of up to 80 characters.',
  '핵심 포인트는 5개, 항목당 60자 이내로 입력해 주세요.':'Enter up to five key points, each up to 60 characters.',
  '추가 요청은 300자 이내로 입력해 주세요.':'Keep additional requests within 300 characters.',
  '강조할 내용은 240자 이내, 최대 세 줄로 입력해 주세요.':'Use up to 240 characters and 3 non-empty lines for key messages.',
  '영상 구성과 움직임을 선택해 주세요.':'Choose a video layout and motion.',
  '장면 길이는 1~30초, 시작 시간은 0초 이상으로 입력해 주세요.':'Use scene lengths from 1 to 30 seconds and start times of 0 or more.',
  '1초 이상, 1분 미만 영상에서 재생할 구간을 선택해 주세요.':'Choose a section within a source video that is at least 1 second and under 1 minute.',
  '사진의 시작 시간은 0초로 설정해 주세요.':'Set a photo’s start time to 0 seconds.',
  '완성 영상은 60초 이내로 구성해 주세요.':'Keep the finished video within 60 seconds.',
  '자료 한 개의 용량은 20MB 이하여야 해요.':'Each file must be no larger than 20MB.',
  '첨부 자료의 전체 용량은 40MB 이하여야 해요.':'Keep all attached files within 40MB in total.',
  '연결 버튼은 최대 두 개까지 넣을 수 있어요.':'Add up to 2 link buttons.',
  '버튼 이름(24자 이내)과 http:// 또는 https://로 시작하는 홈페이지 주소를 입력해 주세요.':'Enter button text of up to 24 characters and a website URL beginning with http:// or https://.',
  '자료 한 개는 20MB 이하로 첨부해 주세요.':'Attach files up to 20MB each.',
  'JPG, PNG, WebP 사진 또는 MP4, MOV, WebM 영상을 첨부해 주세요.':'Attach JPG, PNG or WebP photos, or MP4, MOV or WebM videos.',
  '자료를 열 수 없어요. 재생 가능한 사진이나 영상으로 바꿔 주세요.':'Could not open the file. Choose a playable photo or video.',
  '사진·영상은 3천만 화소 이하, 가로·세로 각각 8192픽셀 이하로 첨부해 주세요.':'Use media up to 30 megapixels and no more than 8192 pixels on either side.',
  '영상 원본은 1초 이상, 1분 미만이어야 해요.':'Source videos must be at least 1 second and under 1 minute.',
  '자료의 길이와 영상 구성을 다시 확인해 주세요.':'Check the file timing and video composition.',
  '다른 영상을 저장하고 있어요. 잠시 후 다시 시도해 주세요.':'Another video is being processed. Please retry shortly.',
  '현재 서버에서 MP4 저장을 준비 중이에요. 구성과 미리보기는 사용할 수 있어요.':'MP4 creation is not ready on this server. You can still edit and preview your composition.',
  '둘러보기에서는 구성을 미리 볼 수 있어요. 로그인 후 MP4를 만들 수 있어요.':'You can preview in demo mode. Sign in to create an MP4.',
  '영상을 만드는 데 시간이 오래 걸렸어요. 자료를 줄여 다시 시도해 주세요.':'Video creation took too long. Use fewer or shorter files and retry.',
  '영상을 완성하지 못했어요. 자료를 확인하고 다시 시도해 주세요.':'Could not finish the video. Check your files and retry.',
  '완성 영상이 저장 제한을 넘었어요. 장면 길이를 줄여 주세요.':'The finished video exceeds the size limit. Shorten the scenes.',
  '문구가 화면에 모두 들어가지 않아요. 제목이나 강조할 내용을 조금 줄여 주세요.':'The text does not fit the frame. Shorten the title or key messages.',
  'MP4를 만들려면 로그인해 주세요.':'Sign in to create an MP4.',
  '계정 또는 연결이 바뀌었어요. 현재 계정에서 다시 열어 주세요.':'Your account or connection changed. Reopen this page with the current account.',
  '첨부 자료의 용량을 줄여 다시 시도해 주세요.':'Use smaller source files and retry.',
  '자료 한 개는 20MB, 전체 자료는 40MB 이하로 첨부해 주세요.':'Keep each file within 20MB and all files within 40MB.',
  '영상을 처리하지 못했어요. 자료와 연결 상태를 확인한 뒤 다시 시도해 주세요.':'Could not process the video. Check your files and connection, then retry.'
};

function SourceThumbnail({source}:{source:ShortformSource}){
  const [url,setUrl]=useState(''),video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{const next=URL.createObjectURL(source.file);setUrl(next);return()=>URL.revokeObjectURL(next);},[source.file]);
  useEffect(()=>{if(video.current&&video.current.readyState>=1){try{video.current.currentTime=source.start;}catch{/* The full preview reports unreadable media. */}}},[source.start,url]);
  function seek(element:HTMLVideoElement){try{element.currentTime=source.start;}catch{/* The full preview reports unreadable media. */}}
  return <div className="shortform-source-image">{url&&(source.kind==='image'?<img src={url} alt=""/>:<video ref={video} src={url} muted playsInline preload="metadata" aria-hidden="true" onLoadedMetadata={e=>seek(e.currentTarget)}/>)}</div>;
}

export function ShortformStudio({draft,change,onNew,onAi,variant='reels'}:Props){
  const {t,language}=useUiLanguage(),id=useId();
  const input=useRef<HTMLInputElement>(null),logoInput=useRef<HTMLInputElement>(null),manualCopy=useRef<HTMLTextAreaElement>(null);
  const latest=useRef(draft);latest.current=draft;
  const previous=useRef(draft),alive=useRef(true),task=useRef<AbortController|null>(null),capabilityTask=useRef<AbortController|null>(null);
  const [work,setWork]=useState<Work|null>(null),[stage,setStage]=useState<'prepare'|'render'>('prepare'),[cancelling,setCancelling]=useState(false);
  const [output,setOutput]=useState<Output>(),[error,setError]=useState(''),[notice,setNotice]=useState(''),[manual,setManual]=useState<string>();
  const [capability,setCapability]=useState<{available:boolean;reason?:string}>(),[capabilityAttempt,setCapabilityAttempt]=useState(0),[planFailed,setPlanFailed]=useState(false);
  const busy=work!==null,result=output?.draft===draft?output:undefined;
  const feed=variant==='feed'&&!!draft.feedKind;
  const renderDraft=useMemo(()=>feed?feedRenderDraft(draft):draft,[draft,feed]);
  const savedPlan=feed?currentFeedMotionPlan(draft):undefined;
  const duration=shortformDuration(renderDraft),issue=shortformIssue(feed?{...renderDraft,cta:draft.cta}:draft);
  const pointFields=draft.highlights.split(/\r?\n/);
  const cosmetic=draft.feedKind!=='service';
  const pointExamples=cosmetic?[t('예: 수분 보습 케어','e.g. Daily moisturizing care'),t('예: 산뜻한 사용감','e.g. Fresh texture'),t('예: 제품 용량 50mL','e.g. 50 mL size'),t('예: 구매 혜택 안내','e.g. Purchase benefits'),t('예: 공식몰에서 확인','e.g. Visit our official store')]:[t('예: 1:1 상담 안내','e.g. Individual consultation'),t('예: 진료 과정 안내','e.g. Treatment process'),t('예: 의료진 소개','e.g. Meet the medical team'),t('예: 진료 시간 및 위치','e.g. Hours and location'),t('예: 상담 예약 안내','e.g. How to book')];
  const validLinks=draft.cta.flatMap((button,index)=>{const url=normalizeShortformUrl(button.url);return url&&button.label.trim()?[{...button,url,index}]:[];});
  function problemText(value:string){const message=/^[A-Z][A-Z0-9_]+$/.test(value)?shortformError(new Error(value)):value;return t(message,englishProblems[message]??'Check your files, timing, text and links, then retry.');}

  useEffect(()=>{
    alive.current=true;
    const sessionChanged=()=>{task.current?.abort();capabilityTask.current?.abort();setOutput(undefined);setManual(undefined);setNotice('');setError('');setCapabilityAttempt(value=>value+1);};
    window.addEventListener('aiadcast-session-change',sessionChanged);
    return()=>{alive.current=false;task.current?.abort();capabilityTask.current?.abort();window.removeEventListener('aiadcast-session-change',sessionChanged);};
  },[]);
  useEffect(()=>{
    if(previous.current===draft)return;
    previous.current=draft;task.current?.abort();setOutput(undefined);setManual(undefined);setNotice('');setError('');setPlanFailed(false);
  },[draft]);
  useEffect(()=>{if(!output)return;return()=>URL.revokeObjectURL(output.url);},[output]);
  useEffect(()=>{if(manual!==undefined){manualCopy.current?.focus();manualCopy.current?.select();}},[manual]);
  useEffect(()=>{
    const controller=new AbortController();capabilityTask.current=controller;setCapability(undefined);
    void shortformCapability(controller.signal).then(value=>{if(alive.current&&!controller.signal.aborted)setCapability(value);}).catch(cause=>{if(alive.current&&!controller.signal.aborted)setCapability({available:false,reason:shortformError(cause)});});
    return()=>controller.abort();
  },[capabilityAttempt]);

  function edit(patch:Partial<ShortformDraft>){
    if(task.current)return;
    setOutput(undefined);setError('');setNotice('');setManual(undefined);setPlanFailed(false);change({...latest.current,...patch,...(feed?{feedPlan:undefined}: {})});
  }
  function sourceEdit(index:number,patch:Partial<ShortformSource>){edit({sources:latest.current.sources.map((source,i)=>i===index?{...source,...patch}:source)});}
  function move(index:number,offset:number){
    if(task.current)return;
    const sources=[...latest.current.sources],target=index+offset;
    if(target<0||target>=sources.length)return;
    [sources[index],sources[target]]=[sources[target],sources[index]];edit({sources});
  }
  function start(kind:Work){
    if(task.current||!alive.current)return;
    const controller=new AbortController();task.current=controller;setWork(kind);setCancelling(false);setError('');setNotice('');return controller;
  }
  function finish(controller:AbortController){
    if(task.current!==controller)return;
    task.current=null;if(alive.current){setWork(null);setCancelling(false);}
  }
  function cancel(){if(task.current){setCancelling(true);task.current.abort();}}
  async function addFiles(files:File[]){
    if(task.current||files.length===0)return;
    const before=latest.current;
    if(before.sources.length+files.length>maxFiles){setError(t('사진과 영상은 합계 8개까지 첨부할 수 있습니다.','Add up to 8 photos and videos in total.'));return;}
    if(files.some(file=>file.size===0||file.size>maxFileBytes)){setError(t('파일당 20MB 이하의 사진·영상을 선택해주세요. 빈 파일은 첨부할 수 없습니다.','Choose non-empty photo or video files up to 20MB each.'));return;}
    if([...before.sources.map(source=>source.file),...files].reduce((bytes,file)=>bytes+file.size,0)>maxTotalBytes){setError(t('첨부 파일의 전체 용량이 40MB를 넘습니다. 파일을 줄여주세요.','The selected files exceed 40MB in total. Choose fewer or smaller files.'));return;}
    const controller=start('reading');if(!controller)return;
    try{
      const sources:ShortformSource[]=[];
      for(const file of files){controller.signal.throwIfAborted();sources.push(await readShortformSource(file,controller.signal));}
      controller.signal.throwIfAborted();
      if(!alive.current||latest.current!==before)return;
      setOutput(undefined);setManual(undefined);change({...before,sources:[...before.sources,...sources],...(feed?{feedPlan:undefined}:{})});
    }catch(cause){if(alive.current&&!controller.signal.aborted)setError(problemText(shortformError(cause)));}
    finally{finish(controller);}
  }
  async function attachLogo(file:File|undefined){
    if(!file||task.current)return;
    const snapshot=latest.current,controller=start('reading');if(!controller)return;
    try{
      const logo=await loadFeedMotionLogo(file,controller.signal);controller.signal.throwIfAborted();
      if(alive.current&&latest.current===snapshot)change({...snapshot,logo,feedPlan:undefined});
    }catch{if(alive.current&&!controller.signal.aborted)setError(t('로고는 5MB 이하의 JPG·PNG·WebP 파일로 첨부해 주세요.','Attach a JPG, PNG or WebP logo up to 5MB.'));}
    finally{finish(controller);}
  }
  function setPoint(index:number,value:string){
    const lines=latest.current.highlights.split(/\r?\n/);
    while(lines.length<=index)lines.push('');
    lines[index]=value.replace(/[\r\n]+/g,' ');
    edit({highlights:lines.join('\n')});
  }
  async function planFeed(){
    if(task.current)return;
    const snapshot=latest.current,problem=shortformIssue({...feedRenderDraft(snapshot),cta:snapshot.cta});
    if(problem){setError(problemText(problem));return;}
    const controller=start('planning');if(!controller)return;setPlanFailed(false);
    try{
      const plan=await requestFeedMotionPlan(snapshot,language,controller.signal);controller.signal.throwIfAborted();
      if(alive.current&&latest.current===snapshot)change({...snapshot,feedPlan:{key:feedMotionKey(snapshot),plan,origin:'ai'}});
    }catch{if(alive.current&&!controller.signal.aborted){setPlanFailed(true);setError(t('AI 구성을 완료하지 못했습니다. 다시 시도하거나 기본 구성으로 제작하세요.','AI planning did not complete. Retry or use the basic composition.'));}}
    finally{finish(controller);}
  }
  function useBasicPlan(){
    if(task.current)return;const snapshot=latest.current,plan=localFeedMotionPlan(snapshot);
    if(validFeedMotionPlan(plan,snapshot.sources,feedPoints(snapshot.highlights).length))change({...snapshot,feedPlan:{key:feedMotionKey(snapshot),plan,origin:'local'}});
  }
  async function makeVideo(){
    if(task.current)return;
    const snapshot=latest.current,prepared=feed?feedRenderDraft(snapshot):snapshot,problem=shortformIssue(feed?{...prepared,cta:snapshot.cta}:prepared);
    if(feed&&!currentFeedMotionPlan(snapshot))return;
    if(problem){setError(problemText(problem));return;}
    if(!capability?.available){setError(capability?.reason?problemText(capability.reason):t('MP4 제작 준비 상태를 확인해주세요.','Check MP4 availability before continuing.'));return;}
    const controller=start('rendering');if(!controller)return;
    setOutput(undefined);setStage('prepare');
    try{
      const file=await renderShortform(prepared,controller.signal,next=>{if(alive.current&&!controller.signal.aborted)setStage(next);});
      controller.signal.throwIfAborted();
      if(!alive.current||latest.current!==snapshot)return;
      if(file.type!=='video/mp4')throw Error('SHORTFORM_INVALID_OUTPUT');
      setOutput({file,url:URL.createObjectURL(file),draft:snapshot});setNotice(t('MP4가 완성되었습니다. 재생 후 저장하세요.','Your MP4 is ready. Play it, then save it.'));
    }catch(cause){if(alive.current&&!controller.signal.aborted)setError(problemText(shortformError(cause)));}
    finally{finish(controller);}
  }
  async function save(){
    if(!result||result.draft!==latest.current)return;
    const controller=start('saving');if(!controller)return;
    try{await exportBatch([result.file],'save',controller.signal);if(alive.current&&!controller.signal.aborted)setNotice(t('저장을 요청했습니다. 다운로드 또는 저장 창을 확인해주세요.','Save requested. Check your download or file picker.'));}
    catch(cause){if(alive.current&&!controller.signal.aborted)setError(t('영상을 저장하지 못했습니다. 다시 시도해주세요.','Could not save the video. Please retry.'));}
    finally{finish(controller);}
  }
  async function copyPublishing(){
    if(task.current)return;
    const snapshot=latest.current,value=shortformPublishingText(snapshot);
    setError('');setNotice('');
    try{await navigator.clipboard.writeText(value);if(alive.current&&latest.current===snapshot){setManual(undefined);setNotice(t('게시 정보를 복사했습니다.','Publishing details copied.'));}}
    catch{if(alive.current&&latest.current===snapshot){setManual(value);setNotice(t('아래 내용을 선택해 복사해주세요.','Select the text below and copy it.'));}}
  }
  const progress=cancelling?t('취소 중…','Cancelling…'):work==='planning'?t('AI가 광고 구성을 분석하고 있습니다.','AI is planning the advertisement.'):work==='reading'?t('사진·영상을 확인하고 있습니다.','Checking photos and videos.'):work==='saving'?t('저장 중…','Saving…'):stage==='prepare'?t('MP4 제작을 준비하고 있습니다.','Preparing your MP4.'):t('MP4를 만들고 있습니다.','Creating your MP4.');

  return <div className="shortform-studio" data-format={draft.format??'9:16'}>
    <header className="shortform-heading"><div><h1>{variant==='feed'?t('원페이지 모션 광고 만들기','Create a one-page motion ad'):t('릴스·숏츠 광고 만들기','Create Reels & Shorts ads')}</h1><p>{variant==='feed'?t('한 화면에 제목과 로고를 배치하고 핵심 포인트와 사진·영상을 연출합니다.','Keep the headline and logo fixed while directing media and key points.'):t('사진·영상을 조합하거나 AI로 숏폼 광고를 만드세요.','Combine media or create AI short-form ads.')}</p></div><button type="button" disabled={busy} onClick={()=>{if(!task.current)onNew();}}>{t('새로 만들기','Start new')}</button></header>
    <fieldset className="shortform-fields" disabled={busy}>
      {variant==='feed'?<p className="shortform-format-summary">{t('피드 광고 · 4:5 · 한 화면 모션','Feed ad · 4:5 · One-page motion')}</p>:<div className="shortform-choice shortform-layout shortform-ad-types" role="group" aria-label={t('숏폼 광고 유형','Short-form ad type')}>
        <button type="button" aria-pressed={draft.layout==='poster'} onClick={()=>edit({layout:'poster'})}>{t('원페이지 릴스','One-page Reel')}</button>
        <button type="button" aria-pressed={draft.layout==='sequence'} onClick={()=>edit({layout:'sequence'})}>{t('장면 전환형 숏폼','Scene-based short')}</button>
      </div>}
      <section className="shortform-section" aria-labelledby={id+'-media'}>
        <h2 id={id+'-media'}><span>1</span>{t('사진·영상 첨부','Photos and videos')}</h2>
        <input ref={input} className="shortform-file-input" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm" multiple aria-label={t('사진·영상 첨부','Add photos and videos')} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void addFiles(files);}}/>
        <button className="shortform-upload" type="button" disabled={draft.sources.length>=maxFiles} onClick={()=>input.current?.click()}><ImagePlus size={25} aria-hidden="true"/><strong>{t('사진·영상 첨부','Add photos and videos')}</strong><span>{t('한 번에 여러 개 선택','Select several files at once')}</span></button>
        <p className="shortform-help">{t('최대 8개 · 파일당 20MB · 전체 40MB · 영상은 60초 미만','Up to 8 files · 20MB each · 40MB total · videos under 60 seconds')}</p>
        {draft.sources.length>0&&<ol className="shortform-sources">{draft.sources.map((source,index)=><li key={source.id} aria-label={t(`${index+1}번 장면`,`Scene ${index+1}`)}>
          <SourceThumbnail source={source}/>
          <div className="shortform-source-details"><div className="shortform-source-title"><b>{index+1}</b><strong title={source.name}>{source.name}</strong></div><p>{source.kind==='image'?t('사진','Photo'):t('영상','Video')}{source.kind==='video'&&source.mediaDuration!==undefined?` · ${source.mediaDuration.toFixed(1)}${t('초','s')}`:''}</p>
            {!feed&&<div className="shortform-timing"><label>{t('길이(초)','Length (s)')}<input aria-label={t(`장면 ${index+1} 길이(초)`,`Scene ${index+1} length (s)`)} type="number" min={1} max={30} step={0.1} value={Number.isFinite(source.duration)&&source.duration!==0?source.duration:''} onChange={e=>sourceEdit(index,{duration:e.target.value===''?0:Number(e.target.value)})}/></label>{source.kind==='video'&&<label>{t('시작(초)','Start (s)')}<input aria-label={t(`장면 ${index+1} 시작(초)`,`Scene ${index+1} start (s)`)} type="number" min={0} max={source.mediaDuration??59.9} step={0.1} value={Number.isFinite(source.start)?source.start:''} onChange={e=>sourceEdit(index,{start:e.target.value===''?0:Number(e.target.value)})}/></label>}</div>}
            <div className="shortform-source-actions"><button type="button" disabled={index===0} aria-label={t(`${index+1}번 장면 위로`,`Move scene ${index+1} up`)} onClick={()=>move(index,-1)}><ArrowUp size={16} aria-hidden="true"/>{t('위로','Up')}</button><button type="button" disabled={index===draft.sources.length-1} aria-label={t(`${index+1}번 장면 아래로`,`Move scene ${index+1} down`)} onClick={()=>move(index,1)}><ArrowDown size={16} aria-hidden="true"/>{t('아래로','Down')}</button><button type="button" aria-label={t(`${index+1}번 장면 삭제`,`Remove scene ${index+1}`)} onClick={()=>edit({sources:draft.sources.filter((_,i)=>i!==index)})}><Trash2 size={16} aria-hidden="true"/>{t('삭제','Remove')}</button></div>
          </div>
        </li>)}</ol>}
        <div className="shortform-duration" aria-live="polite"><strong>{t('전체 길이','Total duration')}</strong><span>{Number.isFinite(duration)?duration.toFixed(1).replace(/\.0$/,''):'—'}{t('초','s')} <small>/ 60{t('초','s')}</small></span></div>
      </section>
      <section className="shortform-section" aria-labelledby={id+'-copy'}>
        <h2 id={id+'-copy'}><span>2</span>{feed?t('광고 정보','Ad information'):t('제목과 핵심 문구','Title and key messages')}</h2>
        {feed&&<>
          <div className="shortform-choice feed-kind" role="group" aria-label={t('광고 대상','Ad subject')}>
            <button type="button" aria-pressed={cosmetic} onClick={()=>edit({feedKind:'product'})}>{t('상품','Product')}</button>
            <button type="button" aria-pressed={!cosmetic} onClick={()=>edit({feedKind:'service'})}>{t('서비스','Service')}</button>
          </div>
          <div className="shortform-field">{t('회사 로고 (선택)','Company logo (optional)')}
            <input ref={logoInput} className="shortform-file-input" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label={t('회사 로고 첨부','Attach company logo')} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void attachLogo(file);}}/>
            <div className="feed-logo-row">{draft.logo&&<img src={draft.logo.dataUrl} alt={t('첨부한 회사 로고','Attached company logo')}/>}<button type="button" onClick={()=>logoInput.current?.click()}>{draft.logo?t('로고 변경','Change logo'):t('로고 첨부','Attach logo')}</button>{draft.logo&&<button type="button" onClick={()=>edit({logo:undefined})}>{t('로고 삭제','Remove logo')}</button>}</div>
          </div>
        </>}
        <label className="shortform-field">{feed?t('광고 제목','Ad title'):t('제목','Title')}<input maxLength={80} value={draft.title} placeholder={feed?(cosmetic?t('예: 피부를 위한 데일리 수분 크림','e.g. Daily moisturizing cream'):t('예: 자연스러운 아름다움을 위한 상담','e.g. A consultation for natural beauty')):t('예: 오늘의 시원한 한 잔','For example: A refreshing moment')} onChange={e=>edit({title:e.target.value})}/></label>
        {feed?<div className="shortform-field feed-points" role="group" aria-label={t('핵심 포인트','Key points')}>
          <strong>{t('핵심 포인트','Key points')}</strong>
          <p className="shortform-help">{t('상품·서비스의 장점, 특징, 혜택을 한 가지씩 입력하세요.','Enter product or service features, benefits and offers, one per field.')}</p>
          {Array.from({length:5},(_,index)=><label className="feed-point" key={index}><span>{index+1}</span><textarea rows={2} maxLength={60} aria-label={t('핵심 포인트 '+(index+1),'Key point '+(index+1))} value={pointFields[index]??''} placeholder={pointExamples[index]} onChange={e=>setPoint(index,e.target.value)}/></label>)}
          {pointFields.length>5&&<label>{t('기존 입력 문구 · 직접 정리','Existing copy · edit to organize')}<textarea rows={4} value={draft.highlights} onChange={e=>edit({highlights:e.target.value})}/></label>}
        </div>:<label className="shortform-field">{t('강조할 내용','Key messages')}<textarea rows={3} maxLength={240} value={draft.highlights} placeholder={t('강조할 내용을 한 줄씩, 최대 3줄','One key message per line, up to 3 lines')} onChange={e=>{if(e.target.value.split(/\r?\n/).filter(line=>line.trim()).length>3){setError(t('강조할 내용은 최대 3줄까지 입력해주세요.','Enter up to 3 non-empty lines.'));return;}edit({highlights:e.target.value});}}/></label>}
        {feed&&<label className="shortform-field">{t('추가 요청 (선택)','Additional direction (optional)')}<textarea rows={2} maxLength={300} value={draft.feedRequest??''} placeholder={t('예: 고급스럽고 차분한 분위기','e.g. Premium and calm mood')} onChange={e=>edit({feedRequest:e.target.value})}/></label>}
      </section>
      <section className="shortform-section" aria-labelledby={id+'-motion'}>
        <h2 id={id+'-motion'}><span>3</span>{feed?t('AI 자동 연출','AI art direction'):t('움직임','Motion')}</h2>
        {feed?<p className="shortform-help">{t('사진·영상과 광고 내용을 분석해 배치, 장면 순서, 길이와 움직임을 결정합니다.','AI analyzes media and copy to choose the layout, scene order, timing and motion.')}</p>:<>
        <div className="shortform-choice" role="group" aria-label={t('사진 움직임','Photo motion')}>{([['still','그대로','Still'],['zoom','천천히 확대','Slow zoom'],['pan','옆으로 이동','Pan sideways']] as const).map(([motion,ko,en])=><button type="button" key={motion} aria-pressed={draft.motion===motion} onClick={()=>edit({motion})}>{t(ko,en)}</button>)}</div>
        <p className="shortform-help">{t('사진에 확대·이동을 더합니다. 영상은 원래 움직임을 유지합니다.','Photos can zoom or pan. Videos keep their original motion.')}</p></>}
        <label className="shortform-sound"><input type="checkbox" checked={draft.sound} onChange={e=>edit({sound:e.target.checked})}/>{t('원본 영상 소리 사용','Use original video sound')}</label>
        {!feed&&onAi&&<button type="button" className="shortform-ai" onClick={()=>{if(!task.current)onAi(latest.current);}}><Sparkles size={18} aria-hidden="true"/>{t('AI로 새 움직임 만들기','Create new motion with AI')}</button>}
        {!feed&&onAi&&<p className="shortform-help">{t('AI 영상 제작 화면에서 요청과 크레딧을 확인합니다.','Review your request and credits in AI video creation.')}</p>}
      </section>
      <section className="shortform-section" aria-labelledby={id+'-cta'}>
        <h2 id={id+'-cta'}><span>4</span>{feed?t('연결 정보','Link information'):t('연결 버튼','Link buttons')}<small>{t('선택','Optional')}</small></h2>
        {feed&&<><div className="shortform-choice feed-kind" role="group" aria-label={t('연결 표시 방식','Link display mode')}>
          <button type="button" aria-pressed={draft.feedCtaStyle!=='graphic'} onClick={()=>edit({feedCtaStyle:'platform'})}>{t('게시 플랫폼 연결','Platform links')}</button>
          <button type="button" aria-pressed={draft.feedCtaStyle==='graphic'} onClick={()=>edit({feedCtaStyle:'graphic'})}>{t('영상에 문구 표시','Show in video')}</button>
        </div><p className="shortform-help">{t('유료 광고의 클릭 버튼은 게시 플랫폼에서 설정합니다. 일반 게시물은 프로필 링크를 이용하세요.','Set clickable buttons in the ad platform. For ordinary posts, use profile links.')}</p></>}
        <div className="shortform-cta-list">{draft.cta.map((button,index)=>{const validUrl=normalizeShortformUrl(button.url);return <div className="shortform-cta" key={index}>
          <div className="shortform-cta-heading"><strong>{t(`버튼 ${index+1}`,`Button ${index+1}`)}</strong><button type="button" aria-label={t(`버튼 ${index+1} 삭제`,`Remove button ${index+1}`)} onClick={()=>edit({cta:draft.cta.filter((_,i)=>i!==index)})}><X size={18} aria-hidden="true"/>{t('삭제','Remove')}</button></div>
          <label className="shortform-field">{t('버튼 문구','Button text')}<input aria-label={t(`버튼 ${index+1} 문구`,`Button ${index+1} text`)} maxLength={24} value={button.label} placeholder={feed?(cosmetic?t('예: 구매하기','e.g. Shop now'):t('예: 상담 예약','e.g. Book a consultation')):t('예: 상품 보기','For example: View product')} onChange={e=>edit({cta:draft.cta.map((cta,i)=>i===index?{...cta,label:e.target.value}:cta)})}/></label>
          <label className="shortform-field">{t('연결 주소','Destination URL')}<input aria-label={t(`버튼 ${index+1} 연결 주소`,`Button ${index+1} destination URL`)} type="url" inputMode="url" maxLength={2048} autoCapitalize="none" spellCheck={false} value={button.url} placeholder="https://example.com" aria-invalid={!!button.url&&!validUrl} onChange={e=>edit({cta:draft.cta.map((cta,i)=>i===index?{...cta,url:e.target.value}:cta)})} onBlur={()=>{if(validUrl&&validUrl!==button.url)edit({cta:draft.cta.map((cta,i)=>i===index?{...cta,url:validUrl}:cta)});}}/></label>
          {!!button.url&&!validUrl&&<p className="shortform-inline-error">{t('http:// 또는 https://로 시작하는 올바른 주소를 입력해주세요.','Enter a valid address beginning with http:// or https://.')}</p>}
        </div>;})}</div>
        {draft.cta.length<2&&<button type="button" className="shortform-add-button" onClick={()=>edit({cta:[...draft.cta,{label:'',url:''}]})}><Plus size={18} aria-hidden="true"/>{feed?t(draft.cta.length?'두 번째 연결 추가':'연결 추가',draft.cta.length?'Add second link':'Add link'):t('버튼 추가','Add button')}</button>}
        <p className="shortform-help">{feed?t('최대 2개. 영상에 표시된 버튼은 클릭되지 않습니다.','Up to two links. Buttons drawn in the video are not clickable.'):t('영상 속 버튼은 클릭되지 않습니다. 게시 서비스의 광고 버튼이나 홈페이지에 연결 주소를 설정하세요.','Buttons inside a video are not clickable. Set their URLs on the publishing service’s ad buttons or your website.')}</p>
      </section>
    </fieldset>
    <section className="shortform-review" aria-labelledby={id+'-preview'}><h2 id={id+'-preview'}>{t('미리보기','Preview')}</h2>
      {feed&&draft.sources.length>0&&<p className="shortform-help" role="status">{savedPlan?.origin==='ai'?t('AI 구성 완료 · 미리보기 확인','AI plan ready · Review preview'):savedPlan?.origin==='local'?t('기본 구성 · AI 미사용','Basic composition · No AI used'):t('기본 미리보기 · AI 구성 전','Basic preview · Before AI planning')}</p>}
      {draft.sources.length?<ShortformPreview draft={renderDraft} variant={variant}/>:<div className="shortform-preview-empty"><ImagePlus size={32} aria-hidden="true"/><p>{t('사진·영상을 첨부하면 여기서 확인할 수 있습니다.','Add photos or videos to see a preview here.')}</p></div>}
      {feed&&validLinks.length>0&&<p className="shortform-help">{t('아래 링크는 앱에서만 클릭하여 확인할 수 있습니다.','The links below can be opened for testing in this app only.')}</p>}
      {validLinks.length>0&&<div className="shortform-link-preview" aria-label={t('연결 주소 미리보기','Destination preview')}>{validLinks.map(button=><a key={button.index} href={button.url} target="_blank" rel="noopener noreferrer">{button.label}</a>)}</div>}
    </section>
    {error&&<p className="shortform-error" role="alert">{error}</p>}
    {!error&&issue&&draft.sources.length>0&&<p className="shortform-inline-error" role="status">{problemText(issue)}</p>}
    {busy&&<p className="shortform-progress" role="status">{progress}</p>}
    {notice&&<p className="shortform-notice" role="status">{notice}</p>}
    {!busy&&capability?.available===false&&<p className="shortform-inline-error" role="status">{capability.reason?problemText(capability.reason):t('현재 MP4 제작을 사용할 수 없습니다.','MP4 creation is currently unavailable.')} <button type="button" onClick={()=>setCapabilityAttempt(value=>value+1)}>{t('다시 확인','Check again')}</button></p>}
    {feed&&!savedPlan&&!busy&&<p className="shortform-help">{t('AI 구성 시 광고 문구와 첨부 자료의 축소 미리보기가 AI 서비스로 전송됩니다. 사용 권한이 있는 자료만 첨부하세요.','AI planning sends ad copy and reduced media previews to the AI service. Use only media you are authorized to use.')}</p>}
    {feed&&planFailed&&!busy&&<button type="button" className="shortform-add-button" onClick={useBasicPlan}>{t('기본 구성으로 제작','Use basic composition')}</button>}
    <div className="shortform-actions">{busy?<button type="button" disabled={cancelling} onClick={cancel}>{t('취소','Cancel')}</button>:feed&&!savedPlan?<button type="button" className="primary-action" disabled={!!issue} onClick={()=>void planFeed()}>{t('AI 광고 구성','Plan ad with AI')}</button>:<button type="button" className="primary-action" disabled={!!issue||!capability?.available} onClick={()=>void makeVideo()}>{capability===undefined?t('제작 준비 확인 중…','Checking availability…'):t('MP4 만들기','Create MP4')}</button>}</div>
    {result&&<section className="shortform-result" aria-labelledby={id+'-result'}><h2 id={id+'-result'}>{variant==='feed'?t('완성한 피드 모션 광고','Finished feed motion ad'):t('완성한 숏폼','Finished video')}</h2><video src={result.url} controls playsInline preload="metadata" aria-label={t('완성한 숏폼','Finished video')}/><div className="shortform-result-actions"><button type="button" disabled={busy} onClick={()=>void save()}><ArrowDownToLine size={18} aria-hidden="true"/>{t('영상 저장','Save video')}</button><button type="button" disabled={busy} onClick={()=>void copyPublishing()}><Copy size={18} aria-hidden="true"/>{t('게시 정보 복사','Copy publishing details')}</button></div></section>}
    {manual!==undefined&&<label className="shortform-field">{t('직접 복사할 게시 정보','Publishing details to copy')}<textarea ref={manualCopy} readOnly rows={7} value={manual}/></label>}
  </div>;
}
