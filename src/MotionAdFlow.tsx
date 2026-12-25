import {offerNextScreen} from './next-screen';
import {KeptNotice} from './ServerResults';
import {fileMark,onPhone,savedToPhone} from './server-results';
import {Children,Fragment,isValidElement,useEffect,useRef,useState,type ReactNode} from 'react';
import {Clapperboard,Download,Image as ImageIcon,ImagePlus,Plus,Share2,Sparkles,Trash2,Type} from 'lucide-react';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import {loadShortformDraft,saveShortformDraft} from './shortform-storage';
import {shortformError} from './shortform-render';
import {exportBatch} from './batch-export';
import {canExportVideo,oldAppVideoNotice} from './native-video-export';
import {ApiRequestFailure} from './generation-client';
import {motionVideoCredits} from './pricing';
import {AiContentReport} from './AiContentReport';
import {StudioError} from './detail-studio/client';
import {motionLimits,withFilmPlan,type MotionPoint} from './motion-directions';
import {drawFinishedPoster,posterFile,motionAccess,asStored,restoreMotion,freshMotion,motionIssue,proposeMotionAd,planWish,startCopy,startParts,chosenParts,usesParts,orderMotionStill,recoverMotionStill,newStillOrder,
 splitAd,clipPlan,copyForFix,posterLayers,newMotionId,motionSteps,furthestStep,makeClip,composePoster,type MotionAccess,type MotionCopy,type MotionDraft,type MotionStep} from './motion-ad-create';
import {listMotions,adoptMotions,dropMotion,keepMotion,readMotion} from './motion-library';
import {rememberScreen,screenMemory} from './screen-memory';
import {videoCodec} from './motion-ad-encode';
import {PosterEditor} from './PosterEditor';
import {MotionPreview} from './MotionPreview';
import {OwnClipField} from './OwnClip';
import {blockTexts,type PosterEdits} from './poster-edits';
import './feed-motion.css';
import './motion-ad.css';

/** 원페이지 화면이 이미 받은 정보. 이미지와 모션이 같은 칸을 함께 쓴다. */
export type MotionInput={name:string;points:string;mood:string;photos:string[]};
const beforeSubmission=new Set(['VIDEO_TRIAL_UNAVAILABLE','VIDEO_PRICE_CHANGED','NO_TEST_CREDITS','BUDGET_UNAVAILABLE','VIDEO_PROVIDER_AUTH']);
const noCredits=new Set(['NO_TEST_CREDITS','INSUFFICIENT_CREDITS']);

/** 주소에 적힌 작업과 단계. 뒤로·앞으로 가기로 돌아오면 그때 보던 것을 연다. */
function wantedScreen(){
 const q=new URLSearchParams(location.hash.split('?')[1]),kept=screenMemory('feed-motion'),id=q.get('ad')??kept?.id,step=q.get('step')??(q.get('ad')?undefined:kept?.view);
 return id?{id,step:motionSteps.find(s=>s===step)}:undefined;
}

function PosterPreview({draft,onError}:{draft:MotionDraft;onError:(e:unknown)=>void}){
 const canvas=useRef<HTMLCanvasElement>(null),copy=draft.copy!;
 useEffect(()=>{let live=true;void(async()=>{try{const made=document.createElement('canvas');await drawFinishedPoster(made,draft);const c=canvas.current;if(!live||!c)return;c.width=made.width;c.height=made.height;c.getContext('2d')?.drawImage(made,0,0);}catch(e){if(live)onError(e);}})();return()=>{live=false;};},[draft.stillId,draft.edits]);
 return <canvas ref={canvas} style={{aspectRatio:`${draft.still!.width}/${draft.still!.height}`}} role="img" aria-label={[copy.eyebrow,...copy.title,copy.sub,...copy.points.map(p=>p.label),copy.price,copy.badge,copy.cta].filter(Boolean).join(', ')}/>;
}
/** 재생 전에는 완성 광고를 보여 준다. 안드로이드 앱은 표지가 없으면 회색 재생 그림을 늘려 놓는다. */
function Finished({file,draft}:{file:File;draft:MotionDraft}){
 const {t}=useUiLanguage(),[media,setMedia]=useState<{url:string;cover?:string}>();
 useEffect(()=>{
  const made=[URL.createObjectURL(file)];let live=true;setMedia(undefined);
  void posterFile(draft).then(image=>{if(live)made.push(URL.createObjectURL(image));}).catch(()=>{}).then(()=>{if(live)setMedia({url:made[0],cover:made[1]});});
  return()=>{live=false;made.forEach(url=>URL.revokeObjectURL(url));};
 },[file]);
 return media?<video src={media.url} poster={media.cover} controls playsInline loop preload="metadata" aria-label={t('완성된 모션 광고 영상','Finished motion ad')}/>:null;
}

/** 정보 → AI 제안(무료) → 이미지 확인(5크레딧) → 8초 영상(16크레딧).
 *  form 은 원페이지 화면의 공통 입력 칸이고, 제안을 받은 뒤에는 접는다. */
/** 자주 쓰는 버튼 문구. 고객이 누르거나 직접 적을 때만 광고에 들어간다. */
const ctaIdeas:[string,string][]=[['구매하기','Shop now'],['예약하기','Book now'],['상담하기','Contact us']];
export function MotionAdFlow({input,blocked,form,onDetails,resetRef}:{input:MotionInput;blocked:boolean;form:ReactNode;onDetails:(line:string)=>void;resetRef:React.RefObject<(()=>Promise<boolean>)|null>}){
 const {language,t}=useUiLanguage(),[owner]=useState(storageNamespace),scope=owner+'::motion-ad';
 const [draft,setDraft]=useState<MotionDraft>(),latest=useRef<MotionDraft|undefined>(undefined);
 const [access,setAccess]=useState<MotionAccess>(),[busy,setBusy]=useState(''),[progress,setProgress]=useState<number>(),[error,setError]=useState(''),[notice,setNotice]=useState(''),[short,setShort]=useState(false);
 const [keepError,setKeepError]=useState(false),keeping=useRef<Promise<void>>(Promise.resolve());
 const [answer,setAnswer]=useState(''),[confirm,setConfirm]=useState(false),[confirmAll,setConfirmAll]=useState(false),[retry,setRetry]=useState(0);
 const [editing,setEditing]=useState(false),[planning,setPlanning]=useState(false);
 const task=useRef<AbortController|null>(null),alive=useRef(true),kept=useRef<MotionDraft|undefined>(undefined),unkept=useRef(false),screen=useRef(''),queue=useRef<Promise<void>>(Promise.resolve()),dialog=useRef<HTMLDialogElement>(null),dialogAll=useRef<HTMLDialogElement>(null),logoInput=useRef<HTMLInputElement>(null),top=useRef<HTMLDivElement>(null),plan=useRef<HTMLElement>(null);
 const current=(signal?:AbortSignal)=>{signal?.throwIfAborted();if(!alive.current||storageNamespace()!==owner)throw Error('SESSION_CHANGED');};

 function message(cause:unknown){
  const code=cause instanceof Error?cause.message:'';
  const labels:Record<string,[string,string]>={
   MOTION_PHOTO:['상품 사진을 한 장 이상 넣어 주세요.','Add at least one photo.'],MOTION_NAME:['상품명을 입력해 주세요.','Enter the product name.'],MOTION_POINTS:['상세설명을 입력해 주세요. 단어만 적어도 돼요.','Enter a description. A few words are enough.'],
   MOTION_PARTS:['보여 줄 부품·재료를 두 개 이상 골라 주세요.','Choose at least two parts.'],MOTION_TITLE:['제목 첫 줄을 적어 주세요.','Enter the first title line.'],
   MOTION_AD_UNAVAILABLE:['지금은 모션 제작을 준비 중이에요. 잠시 뒤 다시 눌러 주세요.','Motion ads are not available right now. Try again shortly.'],
   DETAIL_PAGE_UNAVAILABLE:['지금은 이미지를 만들 수 없어요. 차감되지 않았어요.','Images cannot be created right now. You were not charged.'],
   MOTION_POSTER_FAILED:['글자 검사를 통과하지 못해 결과를 내보내지 않았어요. 차감되지 않았으니 다시 눌러 주세요. 문구를 조금 줄이면 더 잘 나와요.','The ad did not pass our copy check, so it was not delivered. You were not charged. Try again, or shorten the copy.'],
   TEXT_SPLIT_FAILED:['글자와 사진을 나누지 못했어요. 차감되지 않았으니 다시 눌러 주세요.','Could not separate the text from the photo. You were not charged. Try again.'],
   MOTION_WISH_FAILED:['적은 내용을 장면으로 바꾸지 못했어요. 다시 눌러 주세요. 크레딧은 들지 않아요.','Could not turn your words into scenes. Try again. No credits used.'],
   MOTION_PROPOSAL_FAILED:['글자와 사진을 나누지 못했어요. 차감되지 않았으니 다시 눌러 주세요.','Could not separate the text from the photo. You were not charged. Try again.'],
   MOTION_PROPOSAL_LIMIT:['오늘 무료로 할 수 있는 횟수를 모두 썼어요. 내일 다시 눌러 주세요.','You used all free tries for today. Try again tomorrow.'],
   MOTION_ENCODER_UNAVAILABLE:['이 기기에서는 영상을 만들 수 없어요. 앱이나 크롬을 최신으로 바꾼 뒤 눌러 주세요. 차감되지 않았어요.','This device cannot create video. Update the app or Chrome. You were not charged.'],
   NO_TEST_CREDITS:['크레딧이 부족해요. 충전한 뒤 이어서 만들 수 있어요.','You need more credits to continue.'],INSUFFICIENT_CREDITS:['크레딧이 부족해요. 충전한 뒤 이어서 만들 수 있어요.','You need more credits to continue.'],
   STUDIO_TIMEOUT:['오래 걸리고 있어요. 다시 누르면 같은 주문의 결과를 이어서 확인해요.','This is taking a while. Tap again to check the same order.'],
   ORDER_NOT_RECEIVED:['주문이 서버에 닿지 않았어요. 인터넷을 확인하고 다시 눌러 주세요. 차감되지 않았어요.','The order did not reach the server. Check your connection. You were not charged.'],
   PROVIDER_SAFETY_REJECTED:['AI가 이 장면을 그리지 않았어요. 문구나 보여 줄 모습을 바꿔 주세요.','AI declined this scene. Change the copy or describe another scene.'],
   VIDEO_WAIT:['영상을 아직 만들고 있어요. 다시 누르면 같은 주문을 확인해요.','The clip is still being made. Tap again to check the same order.'],
   VIDEO_SUBMISSION_UNCERTAIN:['접수를 확인하지 못했어요. 다시 누르면 같은 주문만 확인해요.','Submission is unconfirmed. Tap again to check the same order.'],
   EXPORT_FAILED:['기기에 저장하거나 공유하지 못했어요. 만든 광고는 이 화면에 남아 있어요. 다시 눌러 주세요.','Could not save or share. Your ad is still here. Tap again.'],EXPORT_TIMEOUT:['기기가 응답하지 않았어요. 만든 광고는 이 화면에 남아 있어요. 다시 눌러 주세요.','The device did not respond. Your ad is still here. Tap again.'],
   VIDEO_EXPORT_UNSUPPORTED:[oldAppVideoNotice.ko,oldAppVideoNotice.en],
   VIDEO_FAILED:['AI 영상을 만들지 못했어요. 차감되지 않았으니 다시 눌러 주세요.','The clip failed. You were not charged. Try again.'],
   SHORTFORM_TEXT_OVERFLOW:['제목을 조금 줄여 주세요.','Shorten the title.'],SESSION_CHANGED:['계정이 바뀌었어요. 화면을 다시 열어 주세요.','The account changed. Reopen this page.'],
  };
  const label=labels[code]??(cause instanceof ApiRequestFailure?labels[cause.code]:undefined);
  if(label)return t(...label);
  if(cause instanceof StudioError)return t('이미지를 만들지 못했어요. 다시 눌러 주세요. 실패한 주문은 차감되지 않아요.','Could not create the image. Try again. Failed orders are not charged.');
  if(cause instanceof ApiRequestFailure||cause instanceof TypeError)return t('서버와 연결이 끊겼어요. 다시 누르면 이어서 진행해요.','The connection was lost. Tap again to continue.');
  return t(shortformError(cause),'Could not finish. Please try again.');
 }
 function report(e:unknown){setError(message(e));setShort(e instanceof Error&&noCredits.has(e.message));}
 async function persist(next:MotionDraft){
  current();latest.current=next;setDraft(next);
  const pending=queue.current.catch(()=>{}).then(()=>{if(storageNamespace()!==owner)throw Error('SESSION_CHANGED');return saveShortformDraft(asStored(next),scope);});queue.current=pending;
  // 내 프로젝트 보관은 따로 저장한다. 실패해도 만들던 작업은 멈추지 않고, 덮어쓰기 전에 다시 묻는다.
  const keep=keeping.current.then(async()=>{const before=kept.current;await keepMotion(owner,next,before);kept.current=next;unkept.current=false;}).catch(()=>{unkept.current=true;if(alive.current)setKeepError(true);});keeping.current=keep;
  try{await pending;if(next.still||next.stillOrder)await keep;}catch(e){if(alive.current)setError(t('이 기기에 작업을 보관하지 못했어요. 저장 공간을 확인해 주세요.','Could not keep this work on the device. Check available storage.'));throw e;}
 }
 const patch=(value:Partial<MotionDraft>)=>{if(!task.current&&latest.current){setError('');void persist({...latest.current,...value}).catch(()=>{});}};
 /** 한 번에 한 작업만 한다. 화면을 떠나면 멈추고, 주문 번호는 남아 있어 이어서 확인할 수 있다. */
 async function run(label:string,work:(signal:AbortSignal,draft:MotionDraft)=>Promise<void>){
  if(task.current||!latest.current)return;
  const c=new AbortController();task.current=c;setBusy(label);setProgress(undefined);setError('');setNotice('');setShort(false);
  try{await work(c.signal,latest.current);}
  catch(e){if(alive.current&&!c.signal.aborted)report(e);}
  finally{if(task.current===c)task.current=null;if(alive.current){setBusy('');setProgress(undefined);}}
 }
 useEffect(()=>{
  alive.current=true;const stop=()=>task.current?.abort();window.addEventListener('aiadcast-session-change',stop);
  return()=>{alive.current=false;stop();window.removeEventListener('aiadcast-session-change',stop);};
 },[]);
 useEffect(()=>{
  const c=new AbortController();
  void (async()=>{
   let raw:unknown=await loadShortformDraft(scope);const wanted=wantedScreen();
   if(wanted&&restoreMotion(raw).projectId!==wanted.id){
    // 다른 작업을 찾으면 지금 작업을 보관함에 남긴 뒤 바꿔 연다.
    const found=await readMotion(owner,wanted.id).catch(()=>undefined);
    if(found){await adoptMotions(owner);await saveShortformDraft(asStored(restoreMotion(found)),scope);raw=found;}
   }
   return {raw,wanted};
  })().then(({raw,wanted})=>{
   if(c.signal.aborted)return;
   let next=restoreMotion(raw);
   if(wanted){if(wanted.step&&motionSteps.indexOf(wanted.step)<motionSteps.indexOf(next.step)&&!next.stillOrder&&!(wanted.step==='proposal'&&!next.proposal))next={...next,step:wanted.step};}
   // 완성한 이미지나 영상이 있으면 언제나 그 화면을 연다. 제안만 받아 둔 때에 다른 상품을 적고 들어왔으면 입력부터 보여 준다.
   else if(!next.still&&!next.stillOrder&&!next.source&&input.name.trim()&&next.facts.name&&input.name.trim().slice(0,motionLimits.name)!==next.facts.name)next={...next,step:'info'};
   latest.current=next;setDraft(next);
   if(next.still||next.stillOrder)keeping.current=adoptMotions(owner).catch(()=>{unkept.current=true;});
   if(next.step==='info')return;
   if(next.source&&!next.still)splitNow();
   else if(next.stillOrder)void still(false);
   // 화면을 떠난 사이 끝난 영상은 같은 주문으로 받아 마무리한다. 새로 주문하지 않는다.
   else if(!wanted?.step&&next.step==='still'&&(next.clip||next.clipPlan))video();
  }).catch(()=>{if(!c.signal.aborted)setError(t('작업을 불러오지 못했어요.','Could not load your work.'));});
  void motionAccess(c.signal).then(v=>{if(!c.signal.aborted)setAccess(v);}).catch(()=>{if(!c.signal.aborted)setAccess({});});
  return()=>c.abort();
 },[scope,retry]);
 useEffect(()=>{if(confirm)dialog.current?.showModal();},[confirm]);
 useEffect(()=>{if(confirmAll)dialogAll.current?.showModal();},[confirmAll]);
 const step=draft?.step;
 // 단계가 바뀔 때마다 방문 기록을 한 칸 남겨, 뒤로·앞으로 가기로 만든 단계에 다시 갈 수 있게 한다.
 useEffect(()=>{
  if(!draft)return;
  const key=draft.step+'|'+draft.projectId,first=!screen.current;
  if(key===screen.current||!first&&(draft.step==='still'&&draft.clip||draft.step==='info'&&!draft.proposal))return;// 글자를 다시 얹는 잠깐과 빈 새 작업은 남기지 않는다.
  screen.current=key;
  if(first){if(!new URLSearchParams(location.hash.split('?')[1]).has('ad'))rememberScreen('feed-motion',draft.projectId!,draft.step);return;}
  if(location.hash.slice(1).split('?')[0]==='feed-motion')location.hash='feed-motion?'+new URLSearchParams({ad:draft.projectId!,step:draft.step});
 },[draft?.step,draft?.projectId]);
 // 앞 단계를 보고 있을 때 앞으로 가기를 누르면 이미 만든 화면으로 간다. 방문 기록이 없어도 된다.
 const made=draft&&!busy&&motionSteps.indexOf(draft.step)<motionSteps.indexOf(furthestStep(draft));
 useEffect(()=>{if(made)return offerNextScreen(()=>{if(latest.current)patch({step:furthestStep(latest.current)});});},[made]);
 const shown=useRef<MotionStep|undefined>(undefined);
 useEffect(()=>{if(shown.current&&step&&shown.current!==step)top.current?.scrollIntoView({block:'start'});shown.current=step;},[step]);

 /** 만든 광고 이미지를 글자와 사진으로 나눈다(무료). */
 function splitNow(){
  void run(t('광고의 글자와 사진을 나누고 있어요. 30초쯤 걸려요. 크레딧은 들지 않아요.','Separating the text from the photo. About 30 seconds, no credits.'),async(signal,d)=>{const made=await splitAd(d,language,signal);current(signal);await persist({...d,...made,step:'still'});});
 }
 /** 크레딧을 쓴 이미지·영상이 사라지기 전에 한 번 묻는다. */
 const mayReplace=()=>{const d=latest.current;return !d?.still&&!d?.stillOrder||!unkept.current||window.confirm(t('지금 만든 이미지와 영상을 내 프로젝트에 보관하지 못했어요. 계속하면 사라져요. 먼저 저장하시겠어요? 저장하려면 취소를 눌러 주세요.','This work could not be kept in My projects and will be lost if you continue. Cancel to save it first.'));};
 /** 새 결과는 새 작업으로 만든다. 앞에서 만든 이미지와 영상은 내 프로젝트에 그대로 남는다. */
 const separate=(d:MotionDraft):MotionDraft=>d.still&&!unkept.current?{...d,projectId:newMotionId(),fromId:d.fromId??d.projectId}:d;
 /** 새 주문이 실패하면 앞에서 만든 작업을 그대로 되돌린다. */
 async function giveBack(d:MotionDraft){
  if(!d.fromId)return false;
  const old=await readMotion(owner,d.fromId).catch(()=>undefined);if(!old)return false;
  await persist(restoreMotion(old));await dropMotion(owner,d.projectId!).catch(()=>{});return true;
 }
 resetRef.current=async()=>{if(task.current||!mayReplace())return false;try{await persist(freshMotion());setError('');setNotice('');return true;}catch{return false;}};

 function propose(options:{extra?:string}={}){
  const base=latest.current;if(!base||blocked)return;
  const facts={name:input.name.trim().slice(0,motionLimits.name),points:[input.points.trim(),options.extra].filter(Boolean).join('\n').slice(0,motionLimits.points),offer:base.facts.offer.trim(),mood:input.mood.trim().slice(0,motionLimits.mood)};
  const next:MotionDraft={...freshMotion(),facts,photos:input.photos.slice(0,motionLimits.photos),logo:base.logo,attached:base.attached,own:base.attached};
  const issue=motionIssue(next);if(issue){setError(message(Error(issue)));return;}
  if(!mayReplace())return;
  void run(t('AI가 문구를 쓰고 광고를 기획하고 있어요. 30초쯤 걸려요.','AI is writing and planning your ad. About 30 seconds.'),async signal=>{
   // 직접 찍은 영상에는 AI가 만드는 연출이 없어 글자에 맞는 기본 연출로 문구만 받는다.
   const {proposal,limited}=await proposeMotionAd(next,language,signal,next.own?'living':undefined);current(signal);
   await persist({...next,step:'proposal',proposal,parts:startParts(proposal),copy:startCopy(proposal,facts,language)});
   setAnswer('');
   if(limited)setNotice(t('오늘 AI 제안 횟수를 모두 써서, 적어 주신 내용으로 기본 제안을 만들었어요.','You used all AI proposals for today, so this one is built from your own words.'));
   else if(proposal.planned==='local')setNotice(t('AI 제안을 받지 못해 적어 주신 내용으로 기본 제안을 만들었어요. 그대로 쓰거나 다시 받을 수 있어요.','AI was unavailable, so this proposal is built from your own words.'));
  });
 }
 /** 적은 말을 장면으로 푼다(무료). 만든 이미지로 할 수 없는 것이면 이미지부터 다시 만들지 먼저 묻는다. */
 function applyWish(){
  const d=latest.current;if(!d?.proposal||!d.wish?.trim())return;
  const onImage=d.step!=='proposal'&&!!d.still;
  if(!onImage&&d.still&&!mayReplace())return;
  setPlanning(true);
  void run(t('적은 내용을 장면으로 바꾸고 있어요. 5초쯤 걸려요.','Turning your words into scenes. About 5 seconds.'),async(signal,start)=>{
   const made=await planWish(start,onImage,language,signal);current(signal);
   if(onImage&&made.remake){await persist({...start,remake:made});return;}
   const applied={remake:undefined,wish:start.wish,wished:start.wish!.trim(),proposal:withFilmPlan(start.proposal!,made)};
   if(onImage)await persist({...start,...applied,still:{...start.still!,film:made.film}});
   // 이미 만든 이미지가 있으면 새 작업으로 이어 간다. 앞에서 만든 것은 내 프로젝트에 남는다.
   else await persist(start.still?{...freshMotion(),facts:start.facts,photos:start.photos,logo:start.logo,copy:start.copy,step:'proposal',...applied}:{...start,...applied});
  }).finally(()=>{if(alive.current){setPlanning(false);setTimeout(()=>plan.current?.scrollIntoView({block:'nearest'}),0);}});
 }
 const setWish=(wish:string)=>patch({wish,remake:undefined});
 function reply(){
  const d=latest.current!,value=answer.trim();if(!value)return;
  if(d.proposal!.ask.kind==='price'){setAnswer('');patch({facts:{...d.facts,offer:value.slice(0,motionLimits.offer)},copy:{...d.copy!,price:value.slice(0,40)},proposal:{...d.proposal!,ask:{kind:'none',question:''}}});return;}
  onDetails(value);propose({extra:value});
 }
 const admin=access?.wallet?.unlimited===true,available=access?.wallet?.credits?.available;
 const stillCredits=access?.motionAd?.stillCredits??5;
 const videoCredits=access?.feedMotionVideo?.credits??motionVideoCredits;
 const oldApp=!canExportVideo(),oldAppNote=oldApp&&<p className="fm-hint" role="status">{t(oldAppVideoNotice.ko,oldAppVideoNotice.en)}</p>;
 const cost=(n:number)=>admin?t('관리자 · 차감 없음','Admin · no charge'):t(`${n}크레딧`,`${n} credits`);
 const enough=(n:number)=>{if(!admin&&available!==undefined&&available<n)throw Error('NO_TEST_CREDITS');};
 async function refresh(signal:AbortSignal){const v=await motionAccess(signal);current(signal);setAccess(v);return v;}

 /** auto: 이미지가 검사를 통과하면 묻지 않고 영상까지 이어서 만든다. 두 금액은 시작하기 전에 한 번에 확인받는다. */
 function still(fresh=true,change='',auto=false){
  const own=!!latest.current!.own;
  setConfirmAll(false);
  const d=latest.current!;
  if(fresh&&!d.stillOrder){
   const issue=d.proposal!.direction==='explode'&&chosenParts(d).length<2?'MOTION_PARTS':!d.copy!.title[0].trim()?'MOTION_TITLE':'';
   if(issue){setError(message(Error(issue)));return;}
   if(d.still&&!change&&!window.confirm(t(`이미지를 새로 만들면 ${stillCredits}크레딧을 다시 써요. 계속할까요?`,`A new image uses ${stillCredits} credits again. Continue?`)))return;
  }
  return run(own?t('영상에 얹을 글자를 디자인하고 있어요. 이어서 광고 영상까지 완성해요. 2~4분쯤 걸려요.','Designing the copy for your video, then finishing the ad. 2 to 4 minutes.'):auto||d.auto?t('광고 이미지를 디자인하고 검사하고 있어요. 이어서 영상까지 만들어요. 모두 3~6분쯤 걸려요.','Designing and checking your ad, then the video follows. 3 to 6 minutes in total.'):t('광고를 디자인하고 글자와 상품을 검사하고 있어요. 1~3분 걸려요. 다른 화면에 다녀와도 결과는 남아 있어요.','Designing and checking your ad. 1 to 3 minutes. You can leave this page and come back.'),async(signal,start)=>{
   let next=start;
   try{
    let result;
    if(next.stillOrder)result=await recoverMotionStill(next.stillOrder,signal);
    else{
     if(own){if(!await videoCodec(1920))throw Error('MOTION_ENCODER_UNAVAILABLE');enough(stillCredits);}
     else if(auto){
      // 영상까지 완성할 수 있는지 먼저 보고 이미지를 주문한다.
      if(!await videoCodec(1920))throw Error('MOTION_ENCODER_UNAVAILABLE');
      const status=await refresh(signal);if(!status.feedMotionVideo?.available)throw Error('MOTION_AD_UNAVAILABLE');
      if(!status.wallet?.unlimited&&status.wallet?.credits&&status.wallet.credits.available<stillCredits+videoCredits)throw Error('NO_TEST_CREDITS');
     }else enough(stillCredits);
     next={...separate(next),stillOrder:newStillOrder(),pendingLogo:next.logo,fix:change||undefined,auto:auto||undefined,...(change&&next.remake?{proposal:withFilmPlan(next.proposal!,next.remake),proposalBefore:next.proposal}:{})};await persist(next);
     result=await orderMotionStill(next,stillCredits,signal);
    }
    current(signal);
    const copy=next.fix&&next.still?copyForFix(next):next.copy;
    await persist({...next,...(next.fix?{wished:next.fix,remake:undefined}:{}),fromId:undefined,step:'still',still:result,copy,edits:undefined,fix:undefined,proposalBefore:undefined,auto:next.auto&&!result.review||undefined,stillId:next.stillOrder,stillLogo:next.pendingLogo,stillOrder:undefined,video:undefined,clip:next.own?.clip,lastClip:undefined,clipPlan:undefined});
    if(next.auto&&result.review)setNotice(t('이미지에 확인할 점이 있어 영상은 아직 만들지 않았어요. 이미지를 보고 괜찮으면 아래에서 영상을 만들어 주세요.','The image needs a look, so the video has not been started. If it looks right, create the video below.'));
    void refresh(signal).catch(()=>{});
   }catch(e){
    // 확실히 끝난 실패만 주문 번호를 지운다. 결과를 모르는 주문은 같은 번호로 다시 확인한다.
    if(e instanceof StudioError&&e.final&&next.stillOrder&&!await giveBack(next).catch(()=>false))await persist({...next,proposal:next.proposalBefore??next.proposal,proposalBefore:undefined,stillOrder:undefined,fix:undefined,auto:undefined}).catch(()=>{});
    throw e;
   }
  })?.then(()=>{
   const made=latest.current;if(!alive.current||task.current||!made?.auto||!made.still||made.stillOrder)return;
   return persist({...made,auto:undefined}).then(()=>video());
  }).catch(()=>{});
 }
 function video(){
  setConfirm(false);
  void run(latest.current?.clip?t('광고 영상을 완성하고 있어요.','Finishing your video.'):t('AI가 광고 사진을 실제 영상처럼 움직이고 있어요. 1~3분쯤 걸려요.','AI is bringing your ad to life. 1 to 3 minutes.'),async(signal,start)=>{
   let next=start;
   if(!next.clip){
    const recover=!!next.clipPlan;
    if(!recover&&!canExportVideo())throw Error('VIDEO_EXPORT_UNSUPPORTED');
    // 이 기기에서 완성할 수 있는지 먼저 보고 주문한다.
    if(!await videoCodec(next.still&&next.still.height/next.still.width<1.5?1350:1920))throw Error('MOTION_ENCODER_UNAVAILABLE');
    if(!recover){const status=await refresh(signal);if(!status.feedMotionVideo?.available)throw Error('MOTION_AD_UNAVAILABLE');enough(videoCredits);next={...next,clipPlan:await clipPlan(next)};current(signal);await persist(next);}
    try{const clip=await makeClip(next,admin?0:videoCredits,recover,signal);current(signal);next={...next,clip,lastClip:undefined,fromId:undefined};await persist(next);}
    catch(e){
     if(e instanceof Error&&(e.message==='VIDEO_FAILED'||!recover&&e instanceof ApiRequestFailure&&beforeSubmission.has(e.code))&&!await giveBack(next).catch(()=>false))await persist({...next,clipPlan:undefined,clip:next.lastClip,lastClip:undefined});// 새 움직임이 실패하면 쓰던 영상으로 돌아간다.
     throw e;
    }
   }
   setBusy(t('글자를 차례로 올리고 있어요. 이 화면을 켜 두세요.','Adding your copy. Keep this page open.'));
   const file=await composePoster(next,signal,n=>{if(alive.current)setProgress(n);});current(signal);
   await persist({...next,video:file,step:'done'});setNotice(t('8초 모션 광고가 완성됐어요.','Your 8-second motion ad is ready.'));void refresh(signal).catch(()=>{});
  });
 }
 /** 글자·버튼만 고친다. 받은 영상이 있으면 그 위에 다시 올린다. */
 function saveEdits(edits:PosterEdits){
  setEditing(false);
  void run(t('고친 글자를 반영하고 있어요. 이 화면을 켜 두세요.','Applying your edits. Keep this page open.'),async(signal,start)=>{
   // 새 영상이 완성되기 전에 멈춰도 '영상 마무리하기'로 이어 갈 수 있게 먼저 저장한다.
   const next={...start,edits,video:undefined,step:'still' as const};await persist(next);
   if(!next.clip)return;
   const file=await composePoster(next,signal,n=>{if(alive.current)setProgress(n);});current(signal);
   await persist({...next,video:file,step:'done'});setNotice(t('고친 내용으로 영상을 바꿨어요.','Your video is updated.'));
  });
 }
 /** 움직임만 새로 만든다. 이미지는 그대로 쓴다. */
 function newMotion(){
  setConfirm(false);const d=latest.current;if(!d||task.current)return;
  void persist({...separate(d),clip:undefined,lastClip:d.clip,clipPlan:undefined,video:undefined,step:'still'}).then(()=>video()).catch(()=>{});
 }
 const savePoster=()=>void run(t('이미지를 준비하고 있어요.','Preparing the image.'),async(signal,d)=>{await exportBatch([await posterFile(d)],'save',signal);current(signal);setNotice(t('이미지 저장을 요청했어요.','Image save requested.'));});
 const deliver=(mode:'save'|'share')=>{
  if(oldApp){setError(t('이 앱 버전은 영상을 저장하거나 공유하지 못해요. 앱을 업데이트하면 할 수 있어요.','Update the app to save or share videos.'));return;}
  void run(t('영상을 준비하고 있어요.','Preparing the video.'),async(signal,d)=>{await exportBatch([d.video!],mode,signal);current(signal);if(mode==='save')savedToPhone(d.projectId!,fileMark(d.video!));setNotice(mode==='save'?t('영상 저장을 요청했어요.','Video save requested.'):t('공유할 앱을 골라 주세요.','Choose an app to share.'));});
 };
 function pickLogo(file?:File){
  if(!file)return;
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>5*1024*1024){setError(t('로고는 5MB 이하 JPG, PNG, WebP로 넣어 주세요.','Use a JPG, PNG or WebP logo up to 5MB.'));return;}
  patch({logo:file});
 }
 const editCopy=(value:Partial<MotionCopy>)=>patch({copy:{...latest.current!.copy!,...value}});
 const editPoint=(i:number,value:Partial<MotionPoint>)=>editCopy({points:latest.current!.copy!.points.map((p,j)=>j===i?{...p,...value}:p)});

 if(!draft)return <div className="feed-motion motion-ad"><p role={error?'alert':'status'}>{error||t('작업을 불러오는 중…','Loading…')}</p>{error&&<button type="button" onClick={()=>{setError('');setRetry(n=>n+1);}}>{t('다시 불러오기','Retry')}</button>}</div>;
 const p=draft.proposal,copy=draft.copy,parts=!!p&&usesParts(p.direction),paid=!!draft.clip;
 const steps=[t('정보','Info'),t('AI 제안','Proposal'),t('이미지','Image'),t('영상','Video')],at={info:0,proposal:1,still:2,done:3}[draft.step];

 const titles=copy&&p?[p.title,...p.hooks].filter((h,i,all)=>all.findIndex(o=>o.join()===h.join())===i):[];
 const copyEditor=copy&&<div className="ma-copy">
  <label className="fm-label">{t('브랜드·상품 종류','Brand or product type')}<input maxLength={motionLimits.eyebrow} value={copy.eyebrow} placeholder={t('넣지 않음','None')} onChange={e=>editCopy({eyebrow:e.target.value})}/></label>
  <label className="fm-label">{t('제목 첫 줄','Title, line 1')}<input maxLength={24} value={copy.title[0]} onChange={e=>editCopy({title:[e.target.value,copy.title[1]]})}/></label>
  <label className="fm-label">{t('제목 둘째 줄','Title, line 2')}<input maxLength={24} value={copy.title[1]} onChange={e=>editCopy({title:[copy.title[0],e.target.value]})}/></label>
  <label className="fm-label">{t('제목 아래 한 줄','Line under the title')}<input maxLength={motionLimits.sub} value={copy.sub} placeholder={t('넣지 않음','None')} onChange={e=>editCopy({sub:e.target.value})}/></label>
  <fieldset className="ma-points"><legend>{t('보여 줄 내용','Key points')}</legend>{copy.points.map((q,i)=><div key={i} className={q.value||p?.direction==='number'?'ma-point has-value':'ma-point'}>
    {(q.value||p?.direction==='number')&&<input aria-label={t(`${i+1}번 숫자`,`Figure ${i+1}`)} maxLength={14} value={q.value} onChange={e=>editPoint(i,{value:e.target.value})}/>}
    <input aria-label={t(`${i+1}번 내용`,`Point ${i+1}`)} maxLength={18} value={q.label} onChange={e=>editPoint(i,{label:e.target.value})}/>
    <input className="ma-point-text" aria-label={t(`${i+1}번 설명`,`Detail ${i+1}`)} placeholder={t('짧은 설명(선택)','Short detail (optional)')} maxLength={30} value={q.text} onChange={e=>editPoint(i,{text:e.target.value})}/>
    <button type="button" aria-label={t(`${i+1}번 내용 빼기`,`Remove point ${i+1}`)} disabled={copy.points.length<2} onClick={()=>editCopy({points:copy.points.filter((_,j)=>j!==i)})}><Trash2 size={17}/></button>
   </div>)}
   {copy.points.length<motionLimits.pointCount&&<button type="button" className="ma-add" onClick={()=>editCopy({points:[...copy.points,{label:'',value:'',text:''}]})}><Plus size={17}/>{t('내용 추가','Add a point')}</button>}</fieldset>
  <label className="fm-label">{t('가격','Price')}<input maxLength={40} value={copy.price} placeholder={t('넣지 않음','None')} onChange={e=>editCopy({price:e.target.value})}/></label>
  <label className="fm-label">{t('강조 스티커','Badge')}<input maxLength={motionLimits.badge} value={copy.badge} placeholder={t('예: 당일배송','Example: Free gift')} onChange={e=>editCopy({badge:e.target.value})}/></label>
  <div className="ma-logo"><input ref={logoInput} className="fm-file" type="file" aria-label={t('회사 로고 첨부','Add company logo')} accept="image/png,image/jpeg,image/webp" onChange={e=>{pickLogo(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/>
   {draft.logo?<><span>{draft.logo.name}</span><button type="button" onClick={()=>patch({logo:undefined})}>{t('로고 빼기','Remove logo')}</button></>:<button type="button" onClick={()=>logoInput.current?.click()}><ImagePlus size={18}/>{t('로고 넣기 (선택)','Add logo (optional)')}</button>}</div>
 </div>;

 const waiting=!!draft.clipPlan&&!draft.clip;
 const typed=draft.wish?.trim()??'',unread=!!typed&&typed!==(draft.wished??'');
 /** 칩에 보이는 짧은 말과 칸에 들어가는 문장. */
 const ideas:[label:[string,string],text:[string,string]][]=p?.cta==='book'?[[['일하는 모습 가까이','Work up close'],['일하는 모습을 가까이 보여 주세요','Show the work up close']],[['끝난 모습 크게','Finished result'],['끝난 뒤 모습을 크게 보여 주세요','Show the finished result large']],[['사람은 빼기','No people'],['사람은 빼 주세요','No people']]]
  :[[['상품만 크게','Product large'],['상품만 크게 보여 주세요','Show only the product, large']],[['좌우로 살짝 돌리기','Slight turn'],['좌우로 살짝 돌려 주세요','Turn it slightly left and right']],[['상품에 빛이 지나가게','Passing light'],['상품에 빛이 지나가게 해 주세요','Let light pass over the product']],[['손·사람은 빼기','No hands or people'],['손과 사람은 빼 주세요','No hands or people']]];
 const addIdea=(value:string)=>{const now=latest.current?.wish?.trim()??'',next=now?now+(/[.!?]$/.test(now)?' ':'. ')+value:value;if(!now.includes(value)&&next.length<=motionLimits.wish)setWish(next);};
 const wishBox=(title:string,button:string)=><section className="ma-wish-box"><label className="fm-label"><strong>{title}</strong><textarea rows={3} maxLength={motionLimits.wish} value={draft.wish??''} placeholder={t('예: 손은 빼고 신발만 크게, 살짝 돌려 보여 주세요','Example: No hands, just the shoe, large and slightly turning')} onChange={e=>setWish(e.target.value)}/></label>
  <p className="fm-hint">{t('누르면 위 칸에 들어가요','Tap to add to the box')}</p><div className="ma-chips">{ideas.map(([label,text])=><button type="button" key={label[0]} onClick={()=>addIdea(t(...text))}>{t(...label)}</button>)}</div>
  <button type="button" className="ma-apply" data-ready={unread||undefined} disabled={!unread||!!draft.remake} onClick={applyWish}>{button} · {t('무료','free')}</button></section>;
 const unreadNote=unread&&!draft.remake&&<p className="ma-note" role="note">{t('적은 내용이 아직 반영되지 않았어요. 위의 무료 버튼을 먼저 눌러 주세요.','Your words are not applied yet. Tap the free button above first.')}</p>;
 const planningNote=<div className="ma-pick" role="status"><p>{t('적은 내용을 장면으로 바꾸고 있어요. 5초쯤 걸려요.','Turning your words into scenes. About 5 seconds.')}</p><progress aria-label={t('장면 짜는 중','Planning scenes')}/></div>;
 const sceneList=p&&<ol className="ma-scenes" aria-label={t('8초 동안 보여 줄 장면','What appears in 8 seconds')}>{p.scenes.map((s,i)=><li key={i}><b>{['0~3','3~6','6~8'][i]}{t('초','s')}</b>{s}</li>)}</ol>;
 const changes=draft.stillOrder?<button type="button" onClick={()=>void still(false)}>{t('고치던 이미지 확인하기','Check my image update')}</button>:<>
  <button type="button" onClick={()=>setEditing(true)}><Type size={18}/>{t('글자·버튼 고치기 · 무료','Edit text and buttons · free')}</button>
  {paid&&!draft.own&&<button type="button" disabled={oldApp||unread} onClick={()=>setConfirm(true)}><Clapperboard size={18}/>{t('영상만 다시 만들기','Make the video again')} · {cost(videoCredits)}</button>}
  {!waiting&&<button type="button" onClick={()=>patch({step:draft.source?'info':'proposal'})}>{draft.source?t('이미지부터 새로 만들기','Start over with a new image'):draft.own?t('문구와 디자인 새로 만들기','Start over with new copy'):t('제안부터 다시 보기','Back to the proposal')}</button>}
 </>;

 // 영상 첨부 칸은 사진 첨부 바로 아래에 둔다. 받은 입력 칸 묶음의 첫 칸이 사진이다.
 const [photoForm,...restForm]=Children.toArray(isValidElement<{children?:ReactNode}>(form)&&form.type===Fragment?form.props.children:form);

 return <div className="feed-motion motion-ad" ref={top}>
  <ol className="ma-steps" aria-label={t('진행 단계','Steps')}>{steps.map((s,i)=><li key={s} aria-current={i===at?'step':undefined} data-done={i<at||undefined}>{i+1} {s}</li>)}</ol>
  {/* 입력 칸은 접어도 화면에 남겨 두어 사진과 글이 사라지지 않게 한다. */}
  <div hidden={draft.step!=='info'}><fieldset disabled={!!busy} className="fm-fields">{photoForm}
   <OwnClipField value={draft.attached} disabled={!!busy} onChange={attached=>patch({attached})}/>
   {restForm}
   <label className="fm-label ma-offer">{t('가격·혜택','Price or offer')} <small>{t('선택','Optional')}</small><input maxLength={motionLimits.offer} value={draft.facts.offer} placeholder={t('예: 49,000원, 이번 주까지 할인','Example: $49, on sale this week')} onChange={e=>patch({facts:{...draft.facts,offer:e.target.value}})}/></label>
  </fieldset></div>

  {draft.step==='info'&&!busy&&<>
   {error&&<p className="fm-error" role="alert">{error}</p>}
   <button className="fm-primary" type="button" disabled={blocked} onClick={()=>propose()}><Sparkles size={19}/>{t('AI 제안 받기 · 무료','Get an AI proposal · free')}</button>
   <p className="fm-cost">{draft.attached?t(`제안은 무료예요. 내 영상으로 만들면 모두 ${stillCredits}크레딧이에요.`,`The proposal is free. An ad from your own video takes ${stillCredits} credits in total.`):t(`제안은 무료예요. 영상까지 완성하면 모두 ${stillCredits+videoCredits}크레딧이에요(이미지 ${stillCredits} + 영상 ${videoCredits}).`,`The proposal is free. A finished video takes ${stillCredits+videoCredits} credits in total (image ${stillCredits} + video ${videoCredits}).`)}</p>
  </>}

  {draft.step!=='info'&&<div className="ma-given"><div>{draft.photos[0]&&<img src={draft.photos[0]} alt=""/>}<span><strong>{draft.facts.name}</strong><small>{draft.facts.points.replace(/\n+/g,' · ')}</small></span></div><button type="button" disabled={!!busy} onClick={()=>patch({step:'info'})}>{t('정보 고치기','Edit info')}</button></div>}

  {draft.step==='proposal'&&p&&copy&&<fieldset disabled={!!busy} className="fm-fields">
   {draft.own&&<section className="ma-pick ma-with"><img src={draft.own.frame} alt=""/><div><h2>{t('내 영상에 광고 글자를 얹어요','Your copy over your own video')}</h2><p>{t('찍은 영상은 그대로 두고, 아래 문구를 디자인해 차례로 보여 줘요.','Your video stays as it is. The copy below is designed and appears in sequence.')}</p></div></section>}
   {!draft.own&&!draft.stillOrder&&wishBox(t('상품을 어떻게 보여 줄까요?','How should we show it?'),t('쓴 내용으로 미리보기','Preview my idea'))}
   {!draft.own&&(planning?planningNote:<section className="ma-pick" ref={plan}><h2>{t('8초 장면','8 seconds')}</h2>{!draft.wished&&<p>{p.reason}</p>}
    {p.note&&<p className="ma-note" role="note"><b>{t('이렇게 바꿔서 보여 드려요.','We adjusted this.')}</b> {p.note}</p>}
    <MotionPreview photo={draft.photos[0]} moves={p.moves??['whole','closer','whole']} scenes={p.scenes}/></section>)}
   <section className="fm-section"><h2>{t('광고 첫 문구','Opening line')}</h2><div className="ma-titles">{titles.map(h=><button type="button" key={h.join()} aria-pressed={h.join()===copy.title.join()} onClick={()=>editCopy({title:[...h]})}>{h[0]}<br/>{h[1]}</button>)}</div></section>
   {p.ask.kind!=='none'&&<section className="ma-ask"><label className="fm-label">{p.ask.question}<input value={answer} maxLength={120} placeholder={t('답하지 않아도 만들 수 있어요','Optional')} onChange={e=>setAnswer(e.target.value)}/></label><button type="button" disabled={!answer.trim()} onClick={reply}>{p.ask.kind==='price'?t('가격 넣기','Add the price'):t('반영해서 다시 제안 받기 · 무료','Update the proposal · free')}</button></section>}
   {parts&&<PartPicker draft={draft} onChange={parts=>patch({parts})}/>}
   <section className="fm-section ma-cta"><h2>{t('버튼','Button')}</h2>
    <div role="group" aria-label={t('버튼','Button')}>{['',...ctaIdeas.map(c=>t(...c))].map(c=><button type="button" key={c||'none'} aria-pressed={copy.cta===c} onClick={()=>editCopy({cta:c})}>{c||t('넣지 않음','None')}</button>)}</div>
    <label className="fm-label">{t('원하는 문구 직접 적기','Write your own')}<input maxLength={16} value={copy.cta} placeholder={t('예: 무료 견적 받기','Example: Get a free quote')} onChange={e=>editCopy({cta:e.target.value})}/></label>
    <p className="fm-hint">{t('고르거나 적은 문구만 버튼으로 들어가요. 색상·위치·크기는 이미지가 나온 뒤 무료로 바꿀 수 있어요.','A button appears only if you choose or write one. You can change its color, position and size for free once the image is ready.')}</p></section>
   <details className="ma-edit"><summary><span>{t('화면에 나올 글자','On-screen copy')}<small>{[copy.title.filter(Boolean).join(' '),copy.points.map(q=>[q.label,q.value||q.text].filter(Boolean).join(' ')).filter(Boolean).join(', '),copy.price].filter(Boolean).join(' · ')}</small></span><em>{t('고치기','Edit')}</em></summary>{copyEditor}</details>
  </fieldset>}

  {draft.step==='still'&&draft.source&&!draft.still&&<><section className="fm-preview"><h2>{t('이 광고를 움직여요','Bring this ad to life')}</h2><img src={draft.source} alt={t('움직일 광고 이미지','The ad to animate')}/></section>{!busy&&<button className="fm-primary" type="button" onClick={splitNow}>{t('글자와 사진 나누기 · 무료','Separate text and photo · free')}</button>}</>}

  {(draft.step==='still'||draft.step==='done')&&p&&copy&&draft.still&&<>
   {draft.step==='done'&&draft.video?<section className="fm-result"><Finished file={draft.video} draft={draft}/></section>
    :<section className="fm-preview" aria-label={t('이미지 확인','Check the image')}><h2>{t('이미지 확인','Check the image')}</h2><PosterPreview draft={draft} onError={report}/><p className="fm-hint">{t('영상 마지막에 보이는 완성 광고예요.','This is the finished ad shown at the end of the video.')}</p></section>}
   {draft.step==='still'&&<p className="fm-hint" role="note">{draft.source?t('글자와 사진을 나눠 다시 맞춘 화면이에요. 원래 광고와 달라 보이면 영상도 똑같이 나오니 만들지 마세요.','This is your ad put back together from separate text and photo. If it looks different from your ad, the video will too.'):draft.still.review?t('AI 검사에서 확인이 필요하다고 나왔어요. 상품 모양과 글자를 꼭 살펴봐 주세요.','Our check flagged this image. Please look closely at the product and copy.'):t('상품 모양과 글자가 맞는지 한 번 확인해 주세요.','Please check the product and copy once.')}</p>}
  </>}

  {draft.step!=='info'&&error&&<p className="fm-error" role="alert">{error}</p>}
  {short&&<a className="ma-charge" href="#credits">{t('크레딧 충전하기','Get credits')}</a>}
  {busy&&!planning&&<div className="fm-progress ma-progress" role="status"><span>{busy}{progress!==undefined&&<b>{Math.round(progress*100)}%</b>}</span>{progress!==undefined&&<progress max={1} value={progress} aria-label={t('영상 제작 진행률','Video progress')}/>}</div>}
  {!busy&&draft.step==='proposal'&&p&&<div className="ma-actions">
   {!draft.stillOrder&&unreadNote}
   {draft.still&&<button type="button" onClick={()=>patch({step:furthestStep(draft)})}>{draft.video?t('만든 영상으로 돌아가기','Back to my video'):t('만든 이미지로 돌아가기','Back to my image')}</button>}
   {oldAppNote}
   {draft.stillOrder?<button className="fm-primary" type="button" disabled={!access} onClick={()=>void still()}><Sparkles size={19}/>{t('만들던 이미지 확인하기','Check my image order')}</button>:draft.own?<button className="fm-primary" type="button" disabled={!access||oldApp} onClick={()=>void still(true,'',true)}><Sparkles size={19}/>{t('내 영상으로 광고 만들기','Create the ad from my video')+' · '+cost(stillCredits)}</button>:<>
    <button className="fm-primary" type="button" disabled={!access||oldApp||unread} onClick={()=>setConfirmAll(true)}><Sparkles size={19}/>{t('영상까지 한 번에 만들기','Create the finished video')+' · '+cost(stillCredits+videoCredits)}</button>
    <button type="button" disabled={!access||unread} onClick={()=>void still()}><ImageIcon size={18}/>{t('이미지만 먼저 만들기','Make the image first')+' · '+cost(stillCredits)}</button></>}
   <p className="fm-cost">{draft.own?t('완성됐을 때만 차감돼요. 글자와 버튼은 만든 뒤에도 무료로 고칠 수 있어요.','You are charged only when it is finished. Text and buttons stay editable for free.'):t(`이미지만 먼저 만들면, 마음에 들 때 영상(${videoCredits}크레딧)을 만들 수 있어요.`,`If you make the image first, you can add the video later (${videoCredits} credits).`)}</p></div>}
  {(draft.step==='still'||draft.step==='done')&&p&&draft.still&&!draft.own&&!waiting&&!draft.stillOrder&&(planning?planningNote:!busy&&<>
   {wishBox(t('바꾸고 싶은 점이 있으세요?','Anything to change?'),t('바꿀 수 있는지 보기','See if it can change'))}
   {draft.remake?<section className="ma-pick" ref={plan}><p className="ma-note" role="note"><b>{t('이미지부터 다시 만들어야 해요.','The image has to be made again.')}</b> {draft.source?t('올리신 광고 그림은 여기서 바꿀 수 없어요. 사진으로 새 광고를 만들어 주세요.','This uploaded ad cannot be changed here. Start a new ad from photos.'):t('이 이미지가 영상의 첫 장면이라, 움직임만 바꾸면 지금 모습이 그대로 나와요. 지금 이미지는 내 프로젝트에 남아요.','The video starts from this image, so changing only the motion keeps what is in it. This image stays in My projects.')}</p>
     {!draft.source&&<><button type="button" className="fm-primary" disabled={!access} onClick={()=>void still(true,typed)}>{t('이미지 다시 만들기','Make the image again')} · {cost(stillCredits)}</button><p className="fm-hint">{t(`지금은 이미지만 만들어요. 새 이미지를 확인한 뒤 영상(${videoCredits}크레딧)을 만들지 정해요.`,`Only the image is made now. Check it, then decide on the video (${videoCredits} credits).`)}</p></>}
     <button type="button" className="ma-keep" onClick={()=>setWish('')}>{t('고치지 않고 이 이미지 쓰기','Keep this image as it is')}</button></section>
    :!!typed&&!unread&&<section className="ma-pick" ref={plan}><h2>{t('이 장면으로 만들어요','Your 8 seconds')}</h2>{p.note&&<p className="ma-note" role="note">{p.note}</p>}{sceneList}{paid&&<p className="fm-hint">{t('바꾼 움직임은 영상을 다시 만들어야 보여요.','Make the video again to see the new motion.')}</p>}</section>}
  </>)}
  {!busy&&draft.step==='still'&&p&&<div className="ma-actions">
   {!waiting&&!draft.stillOrder&&unreadNote}
   {oldAppNote}
   <button className="fm-primary" type="button" disabled={!access||!!draft.stillOrder||(oldApp||unread)&&!paid&&!draft.clipPlan} onClick={()=>paid||draft.clipPlan?video():setConfirm(true)}><Sparkles size={19}/>{paid?t('영상 마무리하기 · 무료','Finish my video · free'):draft.clipPlan?t('만들던 영상 확인하기','Check my video order'):t('이대로 8초 영상 만들기','Create the 8s video')+' · '+cost(videoCredits)}</button>
   {changes}
   <button type="button" onClick={savePoster}><ImageIcon size={18}/>{t('이미지 저장 · 무료','Save image · free')}</button>
  </div>}
  {!busy&&draft.step==='done'&&draft.video&&<><div className="fm-output-actions"><button className="fm-primary fm-save-phone" type="button" onClick={()=>deliver('save')}><Download size={21}/>{onPhone()?t('휴대폰에 저장','Save to phone'):t('영상 저장','Save video')}</button><button className="fm-share" type="button" onClick={()=>deliver('share')}><Share2 size={19}/>{t('공유','Share')}</button></div>
   <KeptNotice made={{id:draft.projectId!,kind:'motion',name:draft.facts.name,mark:fileMark(draft.video),file:()=>draft.video!,thumb:async()=>(await listMotions(owner)).find(c=>c.id===draft.projectId)?.thumb}}/>
   <div className="ma-actions">{!draft.stillOrder&&unreadNote}{changes}<button type="button" onClick={savePoster}><ImageIcon size={18}/>{t('이미지 저장 · 무료','Save image · free')}</button></div>
   {copy?.cta&&<p className="fm-hint">{t('영상 속 버튼은 그림이에요. 링크는 올리는 곳의 광고 버튼이나 프로필에 넣어 주세요.','The button in the video is artwork. Add the link where you publish.')}</p>}
   <AiContentReport area="원페이지 모션" reference={draft.stillId} count={1}/></>}
  {!busy&&draft.still&&(draft.step==='still'||draft.step==='done')&&(keepError?<p className="fm-error" role="alert">{t('저장 공간이 부족해 내 프로젝트에 보관하지 못했어요. 지금 저장 버튼으로 휴대폰에 저장해 주세요.','Not enough space to keep this in My projects. Save it to your device now.')}</p>:<p className="fm-hint">{t('내 프로젝트에 자동으로 보관했어요.','Kept in My projects automatically.')} <a href="#projects?media=video">{t('보기','View')}</a></p>)}
  {notice&&<p role="status" className="fm-hint ma-notice">{notice}</p>}

  {editing&&draft.still&&copy&&<PosterEditor addable named={!!draft.source} still={draft.still} load={()=>posterLayers(draft)} texts={blockTexts(draft.still.blocks,copy)} edits={draft.edits} done={paid} onSave={saveEdits} onClose={()=>setEditing(false)}/>}
  {confirmAll&&p&&<dialog className="fm-confirm" ref={dialogAll} aria-label={t('한 번에 만들기 전 확인','Confirm image and video')} onClose={()=>setConfirmAll(false)}><h2>{admin?t('영상까지 한 번에 만들까요?','Create the finished video?'):t(`${stillCredits+videoCredits}크레딧으로 영상까지 만들까요?`,`Use ${stillCredits+videoCredits} credits for the finished video?`)}</h2><p>{t('완성됐을 때만 차감돼요.','You are charged only when it is finished.')}</p>
   <div className="fm-output-actions"><button type="button" onClick={()=>setConfirmAll(false)}>{t('취소','Cancel')}</button><button type="button" className="fm-primary" onClick={()=>void still(true,'',true)}>{admin?t('만들기','Create'):t(`${stillCredits+videoCredits}크레딧으로 만들기`,`Create · ${stillCredits+videoCredits} credits`)}</button></div></dialog>}
  {confirm&&p&&<dialog className="fm-confirm" ref={dialog} aria-label={t('영상 만들기 전 확인','Confirm the video')} onClose={()=>setConfirm(false)}><h2>{admin?t('이대로 영상을 만들까요?','Create the video?'):t(`${videoCredits}크레딧으로 영상을 만들까요?`,`Use ${videoCredits} credits for the video?`)}</h2>{paid&&sceneList}<p>{t('완성됐을 때만 차감돼요.','You are charged only when it is finished.')}</p>
   <div className="fm-output-actions"><button type="button" onClick={()=>setConfirm(false)}>{t('취소','Cancel')}</button><button type="button" className="fm-primary" onClick={paid?newMotion:video}>{admin?t('만들기','Create'):t(`${videoCredits}크레딧으로 만들기`,`Create · ${videoCredits} credits`)}</button></div></dialog>}
 </div>;
}

function PartPicker({draft,onChange}:{draft:MotionDraft;onChange:(parts:NonNullable<MotionDraft['parts']>)=>void}){
 const {t}=useUiLanguage(),[name,setName]=useState(''),parts=draft.parts??[],on=parts.filter(p=>p.on).length;
 const add=()=>{const value=name.trim();if(!value||parts.some(p=>p.name===value))return;onChange([...parts,{name:value,text:'',on:on<motionLimits.parts}]);setName('');};
 return <section className="fm-section"><h2>{draft.proposal!.direction==='gather'?t('보여 줄 재료','Ingredients to show'):t('보여 줄 부품','Parts to show')} <small>{on}/{motionLimits.parts}</small></h2>
  <p className="fm-hint">{t('실제로 들어 있는 것만 골라 주세요. 두 개부터 다섯 개까지예요.','Choose only what is really inside. Two to five.')}</p>
  <div className="ma-chips">{parts.map((p,i)=><button type="button" key={p.name} aria-pressed={p.on} disabled={!p.on&&on>=motionLimits.parts} onClick={()=>onChange(parts.map((q,j)=>j===i?{...q,on:!q.on}:q))}>{p.name}</button>)}</div>
  <div className="ma-part-add"><input aria-label={t('직접 적기','Add your own')} placeholder={t('직접 적기','Add your own')} maxLength={14} value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();add();}}}/><button type="button" disabled={!name.trim()} onClick={add}>{t('추가','Add')}</button></div>
 </section>;
}
