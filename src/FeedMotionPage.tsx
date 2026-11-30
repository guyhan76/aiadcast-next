import {useEffect,useRef,useState} from 'react';
import {ImagePlus,Trash2,Sparkles,Download,Share2} from 'lucide-react';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import {loadShortformDraft,saveShortformDraft} from './shortform-storage';
import {readShortformSource} from './shortform-media';
import {shortformCapability,shortformError} from './shortform-render';
import {exportBatch} from './batch-export';
import {ApiRequestFailure} from './generation-client';
import {feedMotionBriefLimit,feedMotionSeconds} from './feed-motion-plan';
import {freshFeed,restoreFeed,feedIssue,feedQuote,feedNeedsMotion,feedClipSeconds,feedAccess,planFeed,generateFeedMotion,composeFeed,checkFeedOverlay,type FeedDraft,type FeedAccess} from './feed-motion-create';
import './feed-motion.css';

const accept='image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm';
const rejectedBeforeSubmission=new Set(['VIDEO_TRIAL_UNAVAILABLE','VIDEO_PRICE_CHANGED','NO_TEST_CREDITS','BUDGET_UNAVAILABLE','VIDEO_PROVIDER_AUTH']);
function MediaThumb({file,video=false}:{file:File;video?:boolean}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const value=URL.createObjectURL(file);setUrl(value);return()=>URL.revokeObjectURL(value);},[file]);
 return <div className="fm-thumb">{url&&(video?<video src={url} muted playsInline preload="metadata"/>:<img src={url} alt=""/>)}</div>;
}
function Finished({file}:{file:File}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const value=URL.createObjectURL(file);setUrl(value);return()=>URL.revokeObjectURL(value);},[file]);
 return url?<video src={url} controls playsInline preload="metadata" aria-label="완성된 원페이지 모션 영상"/>:null;
}
export function FeedMotionPage({imported,onImported}:{imported?:File;onImported:()=>void}){
 const {language,t}=useUiLanguage(),[owner]=useState(storageNamespace),scope=owner+'::feed-motion';
 const [draft,setDraft]=useState<FeedDraft>(),latest=useRef<FeedDraft|undefined>(undefined);
 const [access,setAccess]=useState<FeedAccess>(),[capability,setCapability]=useState<boolean>(),[busy,setBusy]=useState(false),[saved,setSaved]=useState(true);
 const [stage,setStage]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const [confirm,setConfirm]=useState<{credits:number;snapshot:FeedDraft;assistantAvailable:boolean}>();
 const alive=useRef(true),task=useRef<AbortController|null>(null),sequence=useRef<Promise<void>>(Promise.resolve()),version=useRef(0),handled=useRef<File|undefined>(undefined);
 const logoInput=useRef<HTMLInputElement>(null),mediaInput=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDialogElement>(null);
 const current=(signal?:AbortSignal)=>{signal?.throwIfAborted();if(!alive.current||storageNamespace()!==owner)throw Error('SESSION_CHANGED');};
 function message(cause:unknown){
  const code=cause instanceof Error?cause.message:'';
  const labels:Record<string,[string,string]>={
   FEED_TITLE_REQUIRED:['제목을 입력해주세요.','Enter a title.'],FEED_MEDIA_REQUIRED:['상품·서비스 사진이나 영상을 첨부해주세요.','Attach product or service media.'],
   FEED_BRIEF_TOO_LONG:['강조할 내용은 2,000자까지 입력할 수 있어요.','Enter up to 2,000 characters.'],
   FEED_VIDEO_SPACE:['사진과 함께 사용할 영상은 합계 20MB 이하로 첨부해주세요.','Keep video attachments under 20MB when adding photos.'],
   FEED_PLAN_INVALID:['AI 구성안을 확인하지 못했습니다. 입력 내용을 유지했습니다.','The AI composition could not be verified. Your input is preserved.'],
   FEED_PRICE_CHANGED:['영상 이용권을 다시 확인해주세요.','Review your video credit quote again.'],
   FEED_ACCESS:['현재 Google Veo 영상 제작을 사용할 수 없습니다.','Google Veo motion creation is currently unavailable.'],
   FEED_RENDER:['현재 MP4 합성을 사용할 수 없습니다.','MP4 composition is currently unavailable.'],
   FEED_MOTION_DURATION:['생성된 영상 길이가 예상과 다릅니다. 원본 요청을 보관했습니다.','The generated clip has an unexpected duration. The original request is preserved.'],
   FEED_LOGO:['로고는 JPG, PNG 또는 WebP 이미지로 첨부해주세요.','Attach a JPG, PNG or WebP logo.'],
   VIDEO_WAIT:['AI 영상 요청이 아직 완료되지 않았습니다. 다시 확인하면 같은 요청을 이어갑니다.','The video request is not finished. Retry to check the same request.'],
   VIDEO_SUBMISSION_UNCERTAIN:['영상 접수를 확인하지 못했습니다. 기존 요청만 다시 확인합니다.','Could not confirm submission. Retry to check the same request.'],
   VIDEO_FAILED:['AI 영상 제작이 실패했습니다. 같은 요청을 재접수하지 않습니다.','AI video creation failed. The same request is not charged again.'],
   SHORTFORM_TEXT_OVERFLOW:['제목을 조금 줄여주세요.','Shorten the title to fit the page.'],
   SESSION_CHANGED:['계정이 변경되었습니다. 다시 열어주세요.','The account changed. Reopen this page.'],
  };
  return labels[code]?t(...labels[code]):t(shortformError(cause),'Could not finish the motion ad. Check the input and retry.');
 }
 async function persist(next:FeedDraft){
  current();latest.current=next;setDraft(next);const id=++version.current;setSaved(false);
  const pending=sequence.current.catch(()=>{}).then(()=>{if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');return saveShortformDraft(next,scope);});sequence.current=pending;
  try{await pending;if(alive.current&&version.current===id)setSaved(true);}
  catch(e){if(alive.current&&version.current===id)setError(t('이 기기에 작업을 보관하지 못했습니다. 저장 공간을 확인해주세요.','Could not keep this work on the device. Check available storage.'));throw e;}
 }
 function edit(patch:Partial<FeedDraft>){
  if(task.current||!latest.current)return;if(latest.current.submitted&&!latest.current.finished&&!window.confirm(t('진행 중인 영상 작업은 별도 요청으로 남습니다. 입력 내용을 변경할까요?','The existing video request remains separate. Change these inputs?')))return;setError('');setNotice('');
  void persist({...latest.current,...patch,plan:undefined,submitted:undefined,motionSeconds:undefined,motionFile:undefined,finished:undefined}).catch(()=>{});
 }
 useEffect(()=>{
  alive.current=true;
  const controller=new AbortController();
  const stop=()=>{task.current?.abort();controller.abort();};
  window.addEventListener('aiadcast-session-change',stop);
  return()=>{alive.current=false;stop();window.removeEventListener('aiadcast-session-change',stop);};
 },[owner]);
 useEffect(()=>{
  const controller=new AbortController();setError('');
  void loadShortformDraft(scope).then(value=>{if(!controller.signal.aborted&&alive.current&&storageNamespace()===owner){const next=restoreFeed(value);latest.current=next;setDraft(next);}}).catch(()=>{if(!controller.signal.aborted)setError(t('작업을 불러오지 못했습니다.','Could not load the composition.'));});
  void feedAccess(controller.signal).then(v=>{if(!controller.signal.aborted)setAccess(v);}).catch(()=>{if(!controller.signal.aborted)setAccess({});});
  void shortformCapability(controller.signal).then(v=>{if(!controller.signal.aborted)setCapability(v.available);}).catch(()=>{if(!controller.signal.aborted)setCapability(false);});
  return()=>controller.abort();
 },[scope,retry]);
 useEffect(()=>{if(confirm)dialog.current?.showModal();},[confirm]);
 function start(label:string){
  if(task.current||!latest.current)return;
  const c=new AbortController();task.current=c;setBusy(true);setStage(label);setError('');setNotice('');return c;
 }
 function finish(c:AbortController){
  if(task.current===c){task.current=null;if(alive.current){setBusy(false);setStage('');}}
 }
 async function add(files:File[],logo=false){
  if(!files.length||!latest.current||task.current)return;
  const snapshot=latest.current;
  if(snapshot.submitted&&!snapshot.finished&&!window.confirm(t('기존 영상 요청은 별도로 남습니다. 첨부 자료를 변경할까요?','The existing video request remains separate. Change attachments?')))return;
  if(logo&&(!/^image\/(png|jpeg|webp)$/.test(files[0].type)||files[0].size>5*1024*1024)){setError(message(Error('FEED_LOGO')));return;}
  if(!logo&&(snapshot.sources.length+files.length>8||files.some(f=>!f.size||f.size>20*1024*1024)||[...snapshot.sources.map(s=>s.file),...files].reduce((n,f)=>n+f.size,0)>40*1024*1024)){setError(t('사진·영상은 최대 8개, 전체 40MB까지 첨부해주세요.','Add up to eight files, 40MB in total.'));return;}
  const c=start(t('첨부 자료 확인 중','Checking media'));if(!c)return;
  try{
   const sources=[];for(const file of files){current(c.signal);sources.push(await readShortformSource(file,c.signal));}
   current(c.signal);
   await persist({...snapshot,...(logo?{logo:files[0]}:{sources:[...snapshot.sources,...sources]}),plan:undefined,submitted:undefined,motionSeconds:undefined,motionFile:undefined,finished:undefined});
  }catch(e){if(!c.signal.aborted&&alive.current)setError(message(e));}
  finally{finish(c);}
 }
 useEffect(()=>{
  if(!draft||!imported||handled.current===imported||busy)return;
  handled.current=imported;void add([imported]).finally(onImported);
 },[!!draft,imported,busy]);
 function newDraft(){
  if(task.current)return;
  if(latest.current?.plan&&!latest.current.finished&&!window.confirm(t('진행 중인 광고 작업을 새로 시작할까요?','Start a new ad instead of the pending one?')))return;
  setError('');setNotice('');setConfirm(undefined);void persist(freshFeed()).catch(()=>{});
 }
 async function prepare(){
  if(!latest.current||task.current)return;
  const snapshot=latest.current,issue=feedIssue(snapshot);
  if(issue){setError(message(Error(issue)));return;}
  const c=start(t('제작 가능 여부 확인 중','Checking availability'));if(!c)return;
  try{
   const status=await feedAccess(c.signal);current(c.signal);setAccess(status);
   if(!(await shortformCapability(c.signal)).available)throw Error('FEED_RENDER');
   const credits=feedQuote(snapshot,status);
   if(credits===undefined)throw Error('FEED_ACCESS');
   if(credits>0&&(status.wallet?.credits?.available??0)<credits)throw Error('FEED_PRICE_CHANGED');
   current(c.signal);setConfirm({credits,snapshot,assistantAvailable:status.assistant?.available===true});
  }catch(e){if(!c.signal.aborted&&alive.current)setError(message(e));}
  finally{finish(c);}
 }
 async function create(selection:{credits:number;snapshot:FeedDraft;assistantAvailable:boolean}){
  setConfirm(undefined);
  if(task.current||latest.current!==selection.snapshot)return;
  const c=start(selection.assistantAvailable?t('AI가 광고 구성을 분석하고 있습니다.','AI is analyzing the ad composition.'):t('첨부 자료에 맞춰 광고 구성을 준비하고 있습니다.','Preparing the composition from your media.'));if(!c)return;
  try{
   let next=selection.snapshot;
   if(!next.plan){const plan=await planFeed(next,language,owner,c.signal,selection.assistantAvailable);current(c.signal);next={...next,plan};await persist(next);}
   await checkFeedOverlay(next,c.signal);current(c.signal);
   if(feedNeedsMotion(next)){
    const status=await feedAccess(c.signal),credits=feedQuote(next,status);current(c.signal);setAccess(status);
    if(credits!==selection.credits||credits===undefined||credits>0&&(status.wallet?.credits?.available??0)<credits)throw Error('FEED_PRICE_CHANGED');
    setStage(t('AI 움직임 영상 제작 중','Creating AI motion'));
    const requestSnapshot=next;
    if(!next.submitted){next={...next,submitted:true,motionSeconds:feedMotionSeconds};await persist(next);}
    // A resumed request performs GET only. A lost response cannot trigger a second paid POST.
    let motionFile:File;
    try{motionFile=await generateFeedMotion(requestSnapshot,next.plan!,credits,owner,c.signal,()=>{});}
    catch(error){
     // A definite rejection before dispatch is safe to retry. An uncertain request stays in recovery.
     if(!requestSnapshot.submitted&&error instanceof ApiRequestFailure&&rejectedBeforeSubmission.has(error.code))await persist(requestSnapshot);
     throw error;
    }
    current(c.signal);
    // Persist the paid original before composition; subsequent retries do not submit a new video.
    next={...next,motionFile};await persist(next);
   }
   setStage(t('로고·문구·영상을 한 화면에 합성 중','Composing the one-page ad'));
   const finished=await composeFeed(next,owner,c.signal);current(c.signal);
   await persist({...next,finished});setNotice(t('원페이지 모션 광고가 완성되었습니다.','Your one-page motion ad is ready.'));
  }catch(e){if(!c.signal.aborted&&alive.current)setError(message(e));}
  finally{finish(c);}
 }
 async function deliver(mode:'save'|'share'){
  if(!latest.current?.finished||task.current)return;
  const file=latest.current.finished,c=start(t('영상 저장·공유 중','Saving or sharing'));if(!c)return;
  try{await exportBatch([file],mode,c.signal);current(c.signal);setNotice(t(mode==='save'?'영상 저장을 요청했습니다.':'공유할 앱을 확인해주세요.',mode==='save'?'Video save requested.':'Choose an app to share.'));}
  catch(e){if(!c.signal.aborted&&alive.current)setError(message(e));}finally{finish(c);}
 }
 if(!draft)return <section className="feed-motion"><p role={error?'alert':'status'}>{error||t('작업을 불러오는 중…','Loading composition…')}</p>{error&&<button onClick={()=>setRetry(n=>n+1)}>{t('다시 불러오기','Retry')}</button>}</section>;
 const quote=access?feedQuote(draft,access):undefined;
 return <section className="feed-motion">
  <header className="fm-heading"><h1>{t('원페이지 모션 광고 만들기','Create a one-page motion ad')}</h1><button type="button" disabled={busy} onClick={newDraft}>{t('새로 만들기','Start new')}</button><p>{t('AI가 한 화면의 광고를 만듭니다.','AI creates a one-page ad.')}</p></header>
  <p className="fm-format">{t('피드 광고 · 4:5 · 한 화면 모션','Feed ad · 4:5 · One-page motion')}</p>
  <fieldset disabled={busy} className="fm-fields">
   <section className="fm-section"><h2><span>1</span>{t('회사 로고','Company logo')} <small>{t('선택','Optional')}</small></h2>
    <input ref={logoInput} className="fm-file" type="file" aria-label={t('회사 로고 첨부','Add company logo')} accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void add(files,true);}}/>
    {draft.logo?<div className="fm-logo"><MediaThumb file={draft.logo}/><span>{draft.logo.name}</span><button type="button" aria-label={t('로고 삭제','Remove logo')} onClick={()=>edit({logo:undefined})}><Trash2 size={18}/></button></div>:<button className="fm-upload fm-logo-upload" type="button" onClick={()=>logoInput.current?.click()}><ImagePlus size={21}/>{t('로고 첨부','Add logo')}</button>}
   </section>
   <section className="fm-section"><h2><span>2</span>{t('제목과 강조할 내용','Title and key details')}</h2>
    <label className="fm-label">{t('제목','Title')}<input maxLength={80} value={draft.title} placeholder={t('예: 피부에 수분을 채우는 데일리 세럼','Example: Daily hydration serum')} onChange={e=>edit({title:e.target.value})}/></label>
    <label className="fm-label">{t('강조할 내용','Key details')}<textarea rows={6} maxLength={feedMotionBriefLimit} value={draft.highlights} placeholder={t('예: 가볍고 촉촉한 수분 세럼\n\n히알루론산 함유\n\n끈적임 없는 산뜻한 사용감\n\n30ml · 29,000원','Example: Lightweight hydrating serum\n\nContains hyaluronic acid\n\nFresh, non-sticky finish\n\n30ml · $29')} onChange={e=>edit({highlights:e.target.value})}/></label>
    <p className="fm-hint">{t('상품·서비스의 특징과 홍보할 내용을 자유롭게 입력하세요.','Describe the product or service and what to promote.')}</p>
   </section>
   <section className="fm-section"><h2><span>3</span>{t('사진·영상 첨부','Add photos and videos')} <small>{draft.sources.length}/8</small></h2>
    <input ref={mediaInput} className="fm-file" type="file" accept={accept} multiple aria-label={t('사진·영상 첨부','Add photos and videos')} onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void add(files);}}/>
    <button className="fm-upload" type="button" disabled={draft.sources.length>=8} onClick={()=>mediaInput.current?.click()}><ImagePlus size={25}/><strong>{t('사진·영상 첨부','Add photos and videos')}</strong><small>{t('한 번에 여러 개 선택','Select multiple files')}</small></button>
    {!!draft.sources.length&&<ol className="fm-sources">{draft.sources.map((s,i)=><li key={s.id} aria-label={t(`${i+1}번 장면`,`Scene ${i+1}`)}><MediaThumb file={s.file} video={s.kind==='video'}/><span>{s.name}</span><button type="button" aria-label={t(`${i+1}번 자료 삭제`,`Remove asset ${i+1}`)} onClick={()=>edit({sources:draft.sources.filter(x=>x.id!==s.id)})}><Trash2 size={18}/></button></li>)}</ol>}
   </section>
  </fieldset>
  {error&&<p className="fm-error" role="alert">{error}</p>}
  {busy?<div className="fm-progress" role="status">{stage}<button type="button" onClick={()=>task.current?.abort()}>{t('취소','Cancel')}</button></div>:!draft.finished&&<button className="fm-primary" type="button" disabled={!saved||capability===undefined} onClick={()=>void prepare()}><Sparkles size={19}/>{draft.plan?t('제작 이어서 진행','Continue creation'):t('AI 광고 만들기','Create AI ad')}{quote!==undefined?' · '+quote+t('크레딧',' credits'):''}</button>}
  {draft.finished&&<section className="fm-result"><h2>{t('완성된 광고 영상','Finished ad video')}</h2><Finished file={draft.finished}/><div className="fm-output-actions"><button className="fm-primary" type="button" disabled={busy} onClick={()=>void deliver('save')}><Download size={19}/>{t('저장','Save')}</button><button type="button" disabled={busy} onClick={()=>void deliver('share')}><Share2 size={19}/>{t('공유','Share')}</button></div></section>}
  {draft.plan?.planningMode==='local'&&<p className="fm-hint">{t('기본 자동 구성 적용 · AI 영상 제작은 별도로 진행됩니다.','Automatic layout applied; AI video creation is separate.')}</p>}
  {notice&&<p role="status" className="fm-hint">{notice}</p>}
  <p className="fm-hint" role="status">{saved?t('입력한 구성과 자료는 이 기기에 자동 보관됩니다.','Your composition and source files are kept on this device.'):t('이 기기에 구성을 보관하는 중…','Keeping this composition on your device…')}</p>
  {confirm&&<dialog className="fm-confirm" ref={dialog} aria-label={t('제작 전 확인','Confirm creation')} onCancel={()=>setConfirm(undefined)}><h2>{t('제작 전 확인','Confirm creation')}</h2><p>{confirm.snapshot.plan?.planningMode==='local'||!confirm.snapshot.plan&&!confirm.assistantAvailable?t('AI 구성 분석을 사용할 수 없어 기본 자동 구성을 적용합니다. 영상 제작은 그대로 진행합니다.','AI planning is unavailable. Automatic layout will be used; video creation continues.'):t('AI가 입력 내용과 자료를 분석해 레이아웃과 영상을 만듭니다.','AI analyzes your content and media to create the layout and motion.')}</p><strong>{confirm.snapshot.submitted?t('추가 ','Additional '):''}{confirm.credits}{t('크레딧',' credits')}</strong>{feedNeedsMotion(confirm.snapshot)&&<p>{t(`AI 생성 영상 ${feedClipSeconds(confirm.snapshot)}초 · 첨부 영상은 원본 활용`,`${feedClipSeconds(confirm.snapshot)}s AI-generated clip · uploaded video reused`)}</p>}<p><a href="/video-privacy.html" target="_blank" rel="noreferrer">{t('영상 자료 처리 안내','Video data policy')}</a></p><div className="fm-output-actions"><button type="button" onClick={()=>setConfirm(undefined)}>{t('취소','Cancel')}</button><button type="button" className="fm-primary" onClick={()=>void create(confirm)}>{t('제작 시작','Start creation')}</button></div></dialog>}
 </section>;
}
