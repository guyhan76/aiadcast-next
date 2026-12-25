import {AiContentReport} from './AiContentReport';
import {detailPageEnabled,feedMotionEnabled,imageFirstRelease,releaseRoute} from './release-channel';
import {VideoAdPage} from './VideoAdPage';
import {ShortformPage} from './ShortformPage';
import {FeedMotionPage} from './FeedMotionPage';
import {DetailPageEntry} from './DetailPageEntry';
import {MixedCarouselPage} from './MixedCarouselPage';
import {OpenMixedCarousel,type CarouselImageImport} from './MixedCarouselAction';
import type {ShortformDraft} from './shortform';
import {carouselCount} from './story-carousel';
import {videoDraft} from './VideoDurationEditor';
import {OpenVideoDraft} from './VideoDraftAction';
import './creation-home.css';
import {HomeShowcase} from './HomeShowcase';
import homeImageCover from './assets/home-lipstick-palette.jpg';
import homeVideoCover from './assets/showcase-travel.webp';
import type {BatchPrice} from './batch-price';
import {submitAdBatch} from './submit-ad-batch';
import {createResultSet} from './result-set';
import {useWorkspaceHistory} from './workspace-history';
import {useNextScreen} from './next-screen';
import {usePrecisionReturn} from './precision-return';
import {KakaoBoundary} from './KakaoSignIn';
import {GoogleGate} from './GoogleSignIn';
import {PreviewLeaveGuard,requestPreviewLeave} from './PreviewLeaveGuard';
import {clearLoginDestination} from './login-navigation';
import {CreditsPage} from './CreditsPage';
import {apiIdentity} from './api-origin';
import {readSession} from './account-client';
import {CheckoutReturnPage} from './CheckoutReturnPage';
import {trimBusinessDetails} from './business-details';
import {creativeCampaignDraft} from './consumer-campaign';
import {MaterialStudio} from './MaterialStudio';
import {DemoNotice,OfflineDemoControls} from './OfflineDemoControls';
import {AdminPage} from './AdminPage';
import {BrandLogo as Brand} from './BrandLogo';
import {offlineDemo} from './demo-mode';
import {loadWorkspace,saveWorkspace,type WorkspaceDraft,type WizardDraft} from './workspace-draft';
import {betaSession,storageNamespace} from './beta-session';
import {EmailAccountPage,CheckoutPage,VerifyEmailPage,PaymentBrowserPage} from './AccountPages';
import {ProjectLibrary,UsageGuide} from './LibraryGuide';
import './simple-pages.css';
import {BetaAccount} from './BetaAccount';
import {AccountBar} from './AccountBar';
import {WorkspaceHeader} from './WorkspaceHeader';
import {TestConnection} from './TestConnection';
import {useUiLanguage} from './ui-language';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {BookOpen,Clapperboard,FileText,FolderOpen,House,Image as MediaImage,Layers,ShieldCheck,Ticket} from 'lucide-react';
import Editor from './App';
import {SimpleAdResult} from './SimpleAdResult';
import {CarouselCopyReview} from './CarouselCopyReview';
import {ImageCarouselCampaign} from './ImageCarouselCampaign';
import {submitCarouselBatch} from './submit-carousel-batch';
import {CreateCampaign} from './CreateCampaign';
import {newProject,referenceAssets} from './model';
import {movable,startFromAd} from './motion-ad-create';
import {adoptMotions} from './motion-library';
import {motionVideoCredits} from './pricing';
import {render} from './render';
import {manualBaseExport} from './dimension-annotation';
import type {Project} from './model';
import {deleteProjects,projects,saveProject,saveProjectSet} from './storage';
import './studio.css';
import './premium.css';
import './campaign-cover.css';
type Page='detail-page'|'image-carousel'|'feed-motion'|'shortform'|'carousel'|'carousel-media'|'video'|'home'|'create'|'projects'|'guide'|'studio'|'signup'|'login'|'credits'|'plans'|'checkout'|'verify'|'pay'|'payment-return'|'checkout-return'|'admin'|'editor';
const navigation=[['home','홈',House],['projects','내 프로젝트',FolderOpen],['plans','이용권 안내',Ticket],['guide','사용 안내',BookOpen]] as const;
const carouselReturnKey='aiadcast.carousel-video-return';
function readCarouselReturn():string|undefined {
 try {const value=JSON.parse(sessionStorage.getItem(carouselReturnKey)??'null');return value?.owner===storageNamespace()&&typeof value.cardId==='string'&&value.cardId.length>0&&value.cardId.length<=100?value.cardId:undefined;}catch{return undefined;}
}
function currentPage():Page {if(new URLSearchParams(location.search).get('checkout')==='return')return 'payment-return';const route=releaseRoute(location.hash.slice(1).split('?')[0]);return ['detail-page','image-carousel','feed-motion','shortform','carousel','carousel-media','video','home','create','projects','guide','studio','signup','login','credits','plans','checkout','verify','pay','payment-return','checkout-return','admin','editor'].includes(route)?route as Page:'home';}
export default function StudioApp(){
 useEffect(()=>{const publish=()=>window.dispatchEvent(new CustomEvent('aiadcast-export-context',{detail:{owner:storageNamespace()}}));window.addEventListener('aiadcast-session-change',publish);return()=>window.removeEventListener('aiadcast-session-change',publish);},[]);
 return <KakaoBoundary><GoogleGate><AuthenticatedStudioApp/></GoogleGate></KakaoBoundary>;
}
function AuthenticatedStudioApp(){
 const [route,setRoute]=useState(currentPage);
 useEffect(()=>{if(route!=='login'&&route!=='signup')clearLoginDestination();},[route]);
 useEffect(()=>{const update=()=>setRoute(currentPage());window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);
 useEffect(()=>{const resume=()=>{location.hash='checkout-return';};window.addEventListener('aiadcast-checkout-return',resume);return()=>window.removeEventListener('aiadcast-checkout-return',resume);},[]);
 if(['localhost','127.0.0.1'].includes(location.hostname)&&new URLSearchParams(location.search).get('materialStudio')==='1')return <MaterialStudio/>;
 if(route==='verify'||route==='pay'||route==='payment-return'||route==='checkout-return')return <div className="studio-shell account-standalone"><AccountBar preserve={async()=>{await loadWorkspace();}}/><div className="app-page"><a className="account-brand" href="#home"><Brand/></a>{route==='checkout-return'?<CheckoutReturnPage/>:route==='verify'?<VerifyEmailPage/>:<PaymentBrowserPage returning={route==='payment-return'}/>}</div></div>;
 return <><PreviewLeaveGuard/><WorkspaceLoader/></>;
}
function WorkspaceLoader(){
 const {t}=useUiLanguage();
 const [loaded,setLoaded]=useState<{draft?:WorkspaceDraft}|null>(null),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
 const pending=useRef(false);
 useEffect(()=>{
  let active=true;pending.current=true;setError(false);
  const timer=setTimeout(()=>{if(active){active=false;pending.current=false;setError(true);}},15000);
  loadWorkspace().then(draft=>{if(active){active=false;pending.current=false;clearTimeout(timer);setLoaded({draft});}}).catch(()=>{if(active){active=false;pending.current=false;clearTimeout(timer);setError(true);}});
  return()=>{active=false;pending.current=false;clearTimeout(timer);};
 },[attempt]);
 if(!loaded)return <section className="google-signin"><div className="google-signin-card">{error?<><p role="alert">{t('저장된 작업을 읽지 못했습니다. 입력 내용은 변경하지 않았습니다.','Could not read saved work. Your inputs have not been changed.')}</p><button type="button" onClick={()=>{if(pending.current)return;pending.current=true;setAttempt(a=>a+1);}}>{t('저장된 작업 다시 읽기','Reload saved work')}</button></>:<p role="status">{t('저장된 작업을 불러오는 중…','Loading saved work…')}</p>}</div></section>;
 return <StudioWorkspace restored={loaded.draft}/>;
}
function StudioWorkspace({restored}:{restored?:WorkspaceDraft}){
 const [workspaceScope]=useState(storageNamespace);
 useEffect(()=>{const publish=()=>window.dispatchEvent(new CustomEvent('aiadcast-export-context',{detail:{owner:storageNamespace()}}));
  // 저장 직전(앱 저장 통로가 계정 확인을 요청할 때): 계정 확인은 보통 앱이 넣는 연결 스크립트가 전한다.
  // 그 스크립트가 없으면 앱이 저장 요청을 응답 없이 버리므로, 그때만 직접 전한다.
  const beforeExport=()=>{publish();const w=window as Window&{AiadcastNative?:{postMessage:(json:string)=>void};__aiadcastNativeDownloads?:boolean};
   if(w.AiadcastNative&&!w.__aiadcastNativeDownloads)w.AiadcastNative.postMessage(JSON.stringify({type:'export-context',owner:storageNamespace()}));};
  publish();window.addEventListener('aiadcast-export-context-needed',beforeExport);return()=>window.removeEventListener('aiadcast-export-context-needed',beforeExport);},[workspaceScope]);
 const {language,text,t}=useUiLanguage();
 const priorPage=useRef<Page>(currentPage()),creditsBack=useRef<Page>('home'),videoCheckout=useRef(false);
 const [page,setPage]=useState<Page>(currentPage),[seed,setSeed]=useState<Project>(()=>restored?.editor??({...newProject(),locale:language})),[current,setCurrent]=useState<Project>(seed),[editorKey,setEditorKey]=useState(0);
 const [visitedHome,setVisitedHome]=useState(page==='home');
 useEffect(()=>{if(page==='home')setVisitedHome(true);},[page]);
 // 직접 찍은 영상으로 만드는 예전 화면은 주소에 own=1 이 있을 때만 연다.
 const [ownMotion,setOwnMotion]=useState(()=>location.hash.startsWith('#feed-motion?own=1')),motionForm=page==='feed-motion'&&!ownMotion;
 const creating=page==='create'||page==='carousel'||motionForm;
 const [video,setVideo]=useState(()=>videoDraft());
 const [videoKey,setVideoKey]=useState(0);
 const [shortformImport,setShortformImport]=useState<File>();
 const [carouselImport,setCarouselImport]=useState<{file:File;cardId?:string}>();
 const [carouselImageImport,setCarouselImageImport]=useState<CarouselImageImport>();
 const [carouselVideoTarget,setCarouselVideoTarget]=useState<string|undefined>(readCarouselReturn);
 const [shortformScope,setShortformScope]=useState(storageNamespace);
 const [videoReturnPage,setVideoReturnPage]=useState<'shortform'|'feed-motion'>('shortform');
 function rememberCarouselTarget(cardId?:string){
  try{if(cardId)sessionStorage.setItem(carouselReturnKey,JSON.stringify({owner:storageNamespace(),cardId}));else sessionStorage.removeItem(carouselReturnKey);}catch{/* The current in-memory return path remains available. */}
  setCarouselVideoTarget(cardId);
 }
 function beginAiFromShortform(draft:ShortformDraft,returnTo:'shortform'|'feed-motion'='shortform'){
  rememberCarouselTarget();
  setVideoReturnPage(returnTo);
  setVideo(videoDraft(draft.sources.map(source=>({kind:source.kind,media:source.file,name:source.name})),{kind:'product',title:draft.title,description:draft.highlights,emphasis:'',contact:draft.cta.map(c=>c.label+' '+c.url).join('\n')}));
  setVideoKey(key=>key+1);go('video');
 }
 function beginAiFromCarousel(draft:ShortformDraft,cardId:string,kind:'product'|'service'='product'){
  rememberCarouselTarget(cardId);
  setVideo(videoDraft(draft.sources.map(source=>({kind:source.kind,media:source.file,name:source.name})),{kind,title:draft.title,description:draft.highlights,emphasis:'',contact:draft.cta.map(c=>c.label+' '+c.url).join('\n')}));
  setVideoKey(key=>key+1);go('video');
 }
 function beginVideo(){
  if(imageFirstRelease){void begin();return;}
  rememberCarouselTarget();
  setVideoReturnPage('shortform');
  setVideo(videoDraft());
  setVideoKey(key=>key+1);
  go('video');
 }
 useEffect(()=>{
  const clear=()=>{setVideo(videoDraft());setShortformImport(undefined);setCarouselImport(undefined);setCarouselImageImport(undefined);rememberCarouselTarget();setShortformScope(storageNamespace());};
  window.addEventListener('aiadcast-session-change',clear);
  return()=>window.removeEventListener('aiadcast-session-change',clear);
 },[]);
 // Project history belongs to the account. Only resume form inputs from this login
 // (or an explicit continuation such as checkout). A home visit alone keeps the stored draft.
 const [formSession]=useState(()=>betaSession()?.formSession);
 const [storedWizard,setStoredWizard]=useState(restored?.wizard);
 const wizard=!formSession||storedWizard?.formSession===formSession ? storedWizard : undefined;
 const [wizardSeed,setWizardSeed]=useState(wizard);
 const setWizard=useCallback((next:WizardDraft|undefined)=>{
  setStoredWizard(next&&{...next,formSession});
 },[formSession]);
 const submittedWizard=useRef<string|undefined>(restored?.returnPage==='studio'?wizard?.project.id:undefined);
 const libraryRead=useRef(0);
 const [wizardKey,setWizardKey]=useState(0),[items,setItems]=useState<Project[]>([]),[libraryError,setLibraryError]=useState('');
 const [,setDraftSaving]=useState(false),[draftError,setDraftError]=useState(false);
 const [paymentNotice,setPaymentNotice]=useState(()=>{const v=readSession<{userId:string;origin:string;credits:number;balance:number;confirmedAt:number}>('aiadcast.checkout-confirmed');return v?.userId===betaSession()?.user.id&&v?.origin===apiIdentity()&&Number.isFinite(v.confirmedAt)&&Date.now()-v.confirmedAt>=0&&Date.now()-v.confirmedAt<60000?v:undefined;});
 useEffect(()=>{
  if(!paymentNotice)return;
  const clear=()=>{sessionStorage.removeItem('aiadcast.checkout-confirmed');setPaymentNotice(undefined);};
  if(!['home','create','studio','editor'].includes(page)){clear();return;}
  const timer=setTimeout(clear,Math.max(0,60000-(Date.now()-paymentNotice.confirmedAt)));return()=>clearTimeout(timer);
 },[page,paymentNotice]);
 const [switchError,setSwitchError]=useState('');const [generationIntent,setGenerationIntent]=useState<string|undefined>();

 const [returnPage,setReturnPage]=useState<WorkspaceDraft['returnPage']>(restored?.returnPage??'home');
 useEffect(()=>{if(creating||page==='image-carousel')setReturnPage('create');else if(page==='studio'||page==='editor')setReturnPage(page);},[page,creating]);
 const snapshot:WorkspaceDraft={wizard,editor:current,returnPage};
 const screenHistory=useWorkspaceHistory(workspaceScope,snapshot,draft=>{setGenerationIntent(undefined);setCurrent(draft.editor);setSeed(draft.editor);setWizard(draft.wizard);setWizardSeed(draft.wizard);setWizardKey(k=>k+1);setReturnPage(draft.returnPage);submittedWizard.current=undefined;});
 async function preserve(){await saveWorkspace({...snapshot,wizard:storedWizard},workspaceScope);}
 // Persist every committed edit immediately: a debounce discarded photos on quick reloads.
 useLayoutEffect(()=>{let active=true;setDraftSaving(true);void saveWorkspace({wizard:storedWizard,editor:current,returnPage},workspaceScope).then(()=>{if(active){setDraftSaving(false);setDraftError(false);}}).catch(()=>{if(active){setDraftSaving(false);setDraftError(true);}});return()=>{active=false;};},[storedWizard,current,returnPage,workspaceScope]);
 usePrecisionReturn();
 const nextScreen=useNextScreen(),headerHistory={...screenHistory,canForward:screenHistory.canForward||!!nextScreen,forward:()=>{if(nextScreen&&(nextScreen.first||!screenHistory.canForward))nextScreen.open();else screenHistory.forward();}};
 useEffect(()=>{const onHash=()=>{const next=currentPage();setOwnMotion(location.hash.startsWith('#feed-motion?own=1'));if(next!=='studio')setGenerationIntent(undefined);if(next==='credits'&&priorPage.current!=='credits')creditsBack.current=priorPage.current;if(next==='checkout'||next==='plans')videoCheckout.current=priorPage.current==='video'||(priorPage.current==='credits'&&creditsBack.current==='video');priorPage.current=next;setPage(next);window.scrollTo(0,0);};window.addEventListener('hashchange',onHash);return()=>window.removeEventListener('hashchange',onHash);},[]);
 useEffect(()=>{
  if(page!=='projects')return;
  let alive=true;
  const refresh=()=>{
   const read=++libraryRead.current;
   projects(true).then(p=>{if(alive&&read===libraryRead.current){setItems(p);setLibraryError('');}})
    .catch(()=>{if(alive&&read===libraryRead.current)setLibraryError(text('이 기기의 저장된 작업을 읽지 못했습니다.'));});
  };
  const resume=()=>{if(!document.hidden)refresh();};
  refresh();window.addEventListener('aiadcast-project-copy-saved',refresh);document.addEventListener('visibilitychange',resume);
  return()=>{alive=false;window.removeEventListener('aiadcast-project-copy-saved',refresh);document.removeEventListener('visibilitychange',resume);};
 },[page]);
 function go(next:Page){const target=releaseRoute(next) as Page;location.hash=target;setPage(target);window.scrollTo(0,0);}
 useEffect(()=>{
  const back=(event:Event)=>{
   if(event.defaultPrevented)return;
   // Window-targeted native events run in registration order. Close the active
   // dialog before navigating, using the same cancellable path as Escape.
   const modal=(document.activeElement?.closest('dialog[open]')??Array.from(document.querySelectorAll('dialog[open]')).at(-1)) as HTMLDialogElement|undefined;
   if(modal){event.preventDefault();event.stopImmediatePropagation();if(modal.dispatchEvent(new Event('cancel',{cancelable:true})))modal.close();return;}
   if(!screenHistory.canBack)return;
   event.preventDefault();screenHistory.back();
  };
  window.addEventListener('aiadcast-native-back',back);
  return()=>window.removeEventListener('aiadcast-native-back',back);
 },[page,current,seed,language,screenHistory.canBack]);
 async function begin(target:'home'|'create'|'feed-motion'|'carousel'|'image-carousel'='create'){screenHistory.checkpoint();try{if(current.presentation==='campaign'||current.generated||JSON.stringify(current)!==JSON.stringify(seed))await saveProject({...current,updatedAt:new Date().toISOString()});setGenerationIntent(undefined);submittedWizard.current=undefined;setWizardSeed(undefined);setWizard(undefined);setWizardKey(k=>k+1);setSwitchError('');if(target==='feed-motion'){location.hash='feed-motion?new='+Date.now().toString(36);setPage(target);window.scrollTo(0,0);}else go(target);}catch{setSwitchError(text('현재 광고를 보관하지 못해 전환하지 않았습니다. 다시 시도해주세요.'));}}
 function homeNavigation(event:React.MouseEvent<HTMLAnchorElement>){
  if(page==='home'){
   event.preventDefault();
   window.scrollTo(0,0);
  }else if(page==='studio'||page==='editor'){
   event.preventDefault();
   requestPreviewLeave(()=>void begin('home'));
  }
 }
 function openImageForm(event:React.MouseEvent<HTMLAnchorElement>){
  if(wizard && wizard.project.id===submittedWizard.current){
   event.preventDefault();
   void begin();
  }else if(wizard?.project.storyCarousel){
   event.preventDefault();
   const next={...wizard,project:{...wizard.project,storyCarousel:false,storyPlan:undefined,resultSet:undefined,requestedImageCount:1}};
   setWizardSeed(next);setWizard(next);setWizardKey(key=>key+1);go('create');
  }
 }
 /** 이미지 광고에 쓴 사진과 설명을 모션 화면으로 그대로 옮긴다. 원래 광고는 바뀌지 않는다. */
 function makeMotion(p:Project){
  const next:WizardDraft={project:creativeCampaignDraft(p),step:0,industryChosen:true};
  setGenerationIntent(undefined);setWizardSeed(next);setWizard(next);setWizardKey(k=>k+1);go('feed-motion');
 }
 /** 지금 보이는 광고 이미지를 그대로 움직인다. 이미지를 새로 만들지 않아 이미지 크레딧이 들지 않는다. */
 const [moving,setMoving]=useState(false),[moveError,setMoveError]=useState('');
 async function moveThisAd(p:Project){
  if(moving)return;setMoving(true);setMoveError('');
  try{
   const owner=storageNamespace(),canvas=document.createElement('canvas');
   if((await render(canvas,p,undefined,manualBaseExport(p))).length)throw Error('RENDER');
   // 만들던 모션 작업은 내 프로젝트에 남긴다. 남기지 못했을 때만 묻는다.
   if(!await adoptMotions(owner).then(()=>true,()=>false)&&!window.confirm(t('만들던 모션 작업이 새 작업으로 바뀌어요. 계속할까요?','Your current motion project will be replaced. Continue?')))return;
   if(storageNamespace()!==owner)return;
   await startFromAd(canvas.toDataURL('image/jpeg',.94),{name:p.productName||t('내 광고','My ad'),points:p.productProfile.material},referenceAssets(p).map(a=>a.data));
   makeMotion({...p,productName:p.productName||t('내 광고','My ad')});
  }catch{setMoveError(t('광고 이미지를 옮기지 못했어요. 다시 눌러 주세요.','Could not open this ad. Try again.'));}
  finally{setMoving(false);}
 }
 function openCarouselForm(event:React.MouseEvent<HTMLAnchorElement>){
  event.preventDefault();
  if(!wizard&&current===seed){go('image-carousel');return;}
  if(wizard&&wizard.project.id!==submittedWizard.current){
   const next={...wizard,project:{...wizard.project,storyCarousel:true,format:wizard.project.storyCarousel?wizard.project.format:'4:5' as const,requestedImageCount:wizard.project.storyCarousel?wizard.project.requestedImageCount:carouselCount,storyPlan:undefined,resultSet:undefined}};
   setWizardSeed(next);setWizard(next);setWizardKey(key=>key+1);go('image-carousel');
  }else void begin('image-carousel');
 }
 async function open(p:Project,preferIncoming=false){
  screenHistory.checkpoint();
  try{const changed=JSON.stringify(current)!==JSON.stringify(seed);const snapshot=changed?{...current,updatedAt:new Date().toISOString()}:current;if(changed)await saveProject(snapshot);if(preferIncoming&&p.id===current.id&&JSON.stringify(p)!==JSON.stringify(current))await saveProject({...snapshot,id:crypto.randomUUID(),resultSet:undefined,name:(snapshot.name+' '+(language==='ko'?'기기 보관본':'local copy')).slice(0,80)});const next=changed&&p.id===current.id&&!preferIncoming?snapshot:p;setSeed(next);setCurrent(next);setEditorKey(k=>k+1);setSwitchError('');go('studio');return true;}
  catch{setSwitchError(text('현재 편집 내용을 저장하지 못해 작업 전환을 멈췄습니다. 편집기로 돌아가 프로젝트 파일을 백업해주세요.'));return false;}
 }
 async function ready(p:Project,price?:BatchPrice){p=trimBusinessDetails(p);if(price){const submit=page==='image-carousel'?submitCarouselBatch:submitAdBatch;const batch=await submit(p,price,storageNamespace());if(!await open(batch,true))throw Error('OPEN_FAILED');submittedWizard.current=p.id;setGenerationIntent(undefined);return;}const submittedId=p.id,owner=storageNamespace();const check=()=>{if(owner!==storageNamespace())throw Error('OWNER_CHANGED');};if(p.id===current.id&&current.generated)p=creativeCampaignDraft(p);const set=await createResultSet(p,p.dimensionControl?1:p.requestedImageCount??1);check();if(set.length===1){await saveProject(set[0],owner);p=set[0];}else{p=(await saveProjectSet(set,owner))[0];}check();if(!await open(p,true))throw Error(text('현재 작업 저장 실패'));check();submittedWizard.current=submittedId;setGenerationIntent(crypto.randomUUID());}
 function editDetails(){
  screenHistory.checkpoint();
  submittedWizard.current=undefined;
  const draft={project:current.storyCarousel?{...current,id:crypto.randomUUID(),adBatch:undefined,generated:undefined,resultSet:undefined,storyPlan:undefined}:current,step:0};
  setWizardSeed(draft);setWizard(draft);setWizardKey(k=>k+1);setGenerationIntent(undefined);
  go(current.storyCarousel?'image-carousel':'create');
 }
 async function createCreativeDraft(){
  screenHistory.checkpoint();
  const next=creativeCampaignDraft(current);submittedWizard.current=undefined;
  await saveProject({...current,updatedAt:new Date().toISOString()});
  setWizardSeed({project:next,step:0});setWizard({project:next,step:0});setWizardKey(k=>k+1);setGenerationIntent(undefined);go('create');
 }
 const simpleStudio=page==='studio'&&current.presentation==='campaign';
 async function removeSaved(ids:string[]){
  await deleteProjects(ids,workspaceScope);
  if(storageNamespace()!==workspaceScope)return;
  libraryRead.current++;
  const deleted=new Set(ids),empty={...newProject(),locale:language};
  screenHistory.forgetProjects(deleted,empty);
  if(deleted.has(current.id)){setCurrent(empty);setSeed(empty);setGenerationIntent(undefined);setEditorKey(k=>k+1);}
  if(storedWizard&&deleted.has(storedWizard.project.id)){setWizard(undefined);setWizardSeed(undefined);setWizardKey(k=>k+1);}
  if(submittedWizard.current&&deleted.has(submittedWizard.current))submittedWizard.current=undefined;
  setItems(list=>list.filter(p=>!deleted.has(p.id)));
  window.dispatchEvent(new Event('aiadcast-project-copy-saved'));
 }
 // The request snapshot in the editor predates the saved output receipts in IndexedDB.
 const showWorkspace=!current.adBatch&&(current.presentation==='campaign'||JSON.stringify(current)!==JSON.stringify(seed))&&
  (current.generated||!items.some(p=>p.id===current.id&&p.generated));
 // Keep saved output receipts on the stored batch while displaying its latest editor name.
 const libraryItems=showWorkspace?[current,...items.filter(p=>p.id!==current.id)]:items.map(item=>{
  if(current.adBatch&&item.id===current.id&&item.adBatch?.id===current.adBatch.id&&
     current.name!==item.name&&current.updatedAt>item.updatedAt)return {...item,name:current.name};
  return item;
 });

 return <OpenMixedCarousel.Provider value={imageFirstRelease?null:input=>{setCarouselImport(undefined);rememberCarouselTarget();setCarouselImageImport(input);go('carousel-media');}}><OpenVideoDraft.Provider value={imageFirstRelease?null:(sources,brief)=>{rememberCarouselTarget();setVideo(videoDraft(sources,brief));go('video');}}><div className={`studio-shell ${(page==='editor'||page==='studio'&&!simpleStudio)?'editor-route':''}`}>
  <aside className="app-sidebar"><a href="#home" onClick={homeNavigation} className="app-brand" aria-label={text("aiadcast 홈")}><Brand/><small>{language==='ko'?'내 브랜드의 광고 제작 파트너':'YOUR CREATIVE PARTNER'}</small></a><nav aria-label={text("주 메뉴")}>{navigation.filter(([id])=>id!=='plans').map(([id,label,Icon])=><a href={'#'+id} onClick={id==='home'?homeNavigation:undefined} key={id} aria-current={(page===id)?'page':undefined}><Icon size={19}/><span>{text(label)}</span></a>)}</nav><div className="sidebar-bottom"><div className="studio-mark"><ShieldCheck size={20}/><span>{text("당신의 상품.")}<br/><strong>{text("당신의 브랜드.")}</strong></span></div><span>aiadcast Studio<br/>by selluplabs</span></div></aside>
  <div className="app-content"><WorkspaceHeader onHome={homeNavigation} preserve={async()=>{await preserve();await saveProject(current);}} history={headerHistory}/><DemoNotice/>{page==='guide'&&new URLSearchParams(location.search).get('support')==='1'&&<details className="account-drawer"><summary>{language==='ko'?'테스트 계정 · 서버 연결':'Test account & connection'}</summary><OfflineDemoControls preserve={preserve} beforeChange={async()=>{await preserve();await saveWorkspace(snapshot,'guest');}}/>{!offlineDemo()&&<TestConnection preserve={preserve} beforeChange={async()=>{await preserve();await saveWorkspace(snapshot,'guest');}}/>}{!offlineDemo()&&<BetaAccount current={current} onOpen={p=>open(p,true)}/>}</details>}

   {draftError&&<p className="wizard-error" role="alert">{text('입력 내용을 기기에 보관하지 못했습니다. 저장 공간을 확인해주세요.')}</p>}
   {switchError&&<p className="wizard-error" role="alert">{switchError}</p>}
   {paymentNotice&&['home','create','studio','editor'].includes(page)&&<div className="connection-notice" role="status">{language==='ko'?`이용권 ${paymentNotice.credits}개 지급 확인 · 현재 잔액 ${paymentNotice.balance}개.`:`${paymentNotice.credits} credits confirmed · Balance ${paymentNotice.balance}.`}<button type="button" onClick={()=>{sessionStorage.removeItem('aiadcast.checkout-confirmed');setPaymentNotice(undefined);}}>{language==='ko'?'확인':'Dismiss'}</button></div>}


   {page==='home'&&<main className="app-page home-page creation-home" aria-labelledby="creation-home-heading">
    <h1 id="creation-home-heading">{t('어떤 광고를 만들까요?', 'What would you like to create?')}</h1>
    <nav className="creation-choices" data-korean-image-cards={imageFirstRelease && language === 'ko' || undefined} aria-labelledby="creation-home-heading">
     <a href="#create" onClick={openImageForm} aria-labelledby="home-image-title" aria-describedby="home-image-detail">
      <div className="creation-choice-copy">
       <MediaImage className="creation-choice-icon" size={22} aria-hidden="true"/>
       <strong id="home-image-title">{imageFirstRelease ? (language === 'ko' ? <>원페이지<br/>광고 만들기</> : 'Create a one-page ad') : t('피드 광고 만들기','Create a feed ad')}</strong>
       <span id="home-image-detail">{imageFirstRelease?(feedMotionEnabled?t('이미지 또는 8초 모션 영상','An image or an 8-second motion video'):t('사진과 정보로 만드는 1장 이미지','Ads from your photos and details')):t('정지 이미지 · 원페이지 모션','Static image · One-page motion')}</span>
      </div>
      <div className="creation-choice-cover"><img src={homeImageCover} alt=""/></div>
     </a>
     <a href="#carousel" onClick={openCarouselForm} aria-labelledby="home-carousel-title" aria-describedby="home-carousel-detail">
      <div className="creation-choice-copy">
       <Layers className="creation-choice-icon" size={22} aria-hidden="true"/>
       <strong id="home-carousel-title">{imageFirstRelease && language === 'ko' ? <>캐러셀<br/>광고 이미지 만들기</> : t('캐러셀 광고 만들기','Create a carousel ad')}</strong>
       <span id="home-carousel-detail">{imageFirstRelease?t('사진과 정보로 만드는 다중 이미지','A series of images from your photos and brief'):t('정지 카드 · 이미지+모션 카드','Still cards · Motion cards')}</span>
      </div>
      <div className="creation-choice-cover"><img src="/ads/home-carousel-skincare.webp" alt=""/></div>
     </a>
     {!imageFirstRelease&&<a href="#shortform" aria-labelledby="home-video-title" aria-describedby="home-video-detail">
      <div className="creation-choice-copy">
       <Clapperboard className="creation-choice-icon" size={22} aria-hidden="true"/>
       <strong id="home-video-title">{t('릴스·숏츠 광고 만들기','Create Reels & Shorts ads')}</strong>
       <span id="home-video-detail">{t('원페이지 · 장면 전환','One-page · Scene sequence')}</span>
      </div>
      <div className="creation-choice-cover"><img src={homeVideoCover} alt=""/></div>
     </a>}
     {detailPageEnabled&&<a href="#detail-page" aria-labelledby="home-detail-title" aria-describedby="home-detail-detail">
      <div className="creation-choice-copy">
       <FileText className="creation-choice-icon" size={22} aria-hidden="true"/>
       <strong id="home-detail-title">{imageFirstRelease && language === 'ko' ? <>상세페이지<br/>만들기</> : t('상세페이지 만들기','Create a product detail page')}</strong>
       <span id="home-detail-detail">{imageFirstRelease?t('사진과 정보로 만드는 상세페이지','A product detail page from your photos and details'):t('쿠팡·스마트스토어 · 분위기 효과','Marketplace pages · Mood effects')}</span>
      </div>
      <div className="creation-choice-cover"><img src="/ads/home-carousel-sneaker.webp" alt=""/></div>
     </a>}
    </nav>
   </main>}
   {(visitedHome||page==='home')&&<div className="app-page" hidden={page!=='home'}><HomeShowcase enabled={page==='home'}/></div>}
   {feedMotionEnabled&&(page==='create'||page==='feed-motion')&&<nav className="carousel-media-tabs" aria-label={t('피드 광고 형식','Feed ad format')}><a href="#create" aria-current={page==='create'?'page':undefined}>{t('이미지','Image')}</a><a href="#feed-motion" aria-current={page==='feed-motion'?'page':undefined}>{t('8초 모션 영상','8-second video')}</a></nav>}
    {page==='detail-page'&&<div className="app-page detail-page-route"><DetailPageEntry key={'detail-'+shortformScope}/></div>}
    {page==='feed-motion'&&ownMotion&&<div className="app-page sf-page feed-motion-page"><FeedMotionPage key={'feed-'+shortformScope} imported={videoReturnPage==='feed-motion'?shortformImport:undefined} onImported={()=>setShortformImport(undefined)}/></div>}
    {page==='shortform'&&<div className="app-page sf-page"><ShortformPage key={'reels-'+shortformScope} variant="reels" onAi={beginAiFromShortform} imported={videoReturnPage==='shortform'?shortformImport:undefined} onImported={()=>setShortformImport(undefined)}/></div>}
   {!imageFirstRelease&&(page==='image-carousel'||page==='carousel'||page==='carousel-media')&&<nav className="carousel-media-tabs" aria-label={t('캐러셀 제작 방식','Carousel creation mode')}><a href="#image-carousel" aria-current={page==='carousel'||page==='image-carousel'?'page':undefined}>{t('정지 이미지 여러 장','Still image cards')}</a><a href="#carousel-media" aria-current={page==='carousel-media'?'page':undefined}>{t('이미지·모션 카드','Images and motion cards')}</a></nav>}
   {page==='carousel-media'&&<div className="app-page"><MixedCarouselPage key={shortformScope} onAi={beginAiFromCarousel} imported={carouselImport} onImported={()=>{setCarouselImport(undefined);rememberCarouselTarget();}} importedImages={carouselImageImport} onImagesImported={()=>setCarouselImageImport(undefined)}/></div>}
   {page==='video'&&<div className="app-page vd-page"><div className="shortform-ai-return"><a href={carouselVideoTarget?'#carousel-media':'#'+videoReturnPage+(videoReturnPage==='feed-motion'?'?own=1':'')}>{carouselVideoTarget?t('캐러셀로 돌아가기','Back to carousel'):videoReturnPage==='feed-motion'?t('피드 광고로 돌아가기','Back to feed ad'):t('릴스·숏츠로 돌아가기','Back to Reels & Shorts')}</a>{video.file&&<button type="button" onClick={()=>{if(carouselVideoTarget){setCarouselImageImport(undefined);setCarouselImport({file:video.file!,cardId:carouselVideoTarget});go('carousel-media');}else{setShortformImport(video.file);if(videoReturnPage==='feed-motion')location.hash='feed-motion?own=1';else go(videoReturnPage);}}}>{carouselVideoTarget?t('이 영상을 카드에 넣기','Use this video in the card'):videoReturnPage==='feed-motion'?t('이 영상으로 피드 모션 만들기','Use in a feed motion ad'):t('이 영상으로 숏폼 꾸미기','Use this video in a short-form ad')}</button>}</div><VideoAdPage key={videoKey} draft={video} change={setVideo} onNew={beginVideo}/></div>}
   {page==='image-carousel'?<div className="app-page"><ImageCarouselCampaign key={wizardKey} draft={wizard??wizardSeed} onDraft={setWizard} onNew={()=>void begin('image-carousel')} onReady={ready}/></div>:<div hidden={!creating} className="app-page"><CreateCampaign motion={motionForm} onNew={()=>void begin(page==='carousel'?'carousel':motionForm?'feed-motion':'create')} initialCarousel={page==='carousel'} active={creating} key={wizardKey} onReady={ready} draft={wizard??wizardSeed} onDraft={creating?setWizard:undefined}/></div>}
   <div hidden={page!=='projects'} className="app-page projects-page">{page==='projects'&&<ProjectLibrary key={betaSession()?.token??workspaceScope} onRemove={removeSaved} items={libraryItems} error={libraryError} onNew={()=>void begin('home')} onOpen={p=>void open(p)} onOpenServer={p=>open(p,true)} showDownloads={!!betaSession()&&!offlineDemo()}/>}</div>
   <div hidden={page!=='guide'} className="app-page guide-page"><UsageGuide onNew={()=>void begin()}/></div>
   {(page==='signup'||page==='login')&&<div className="app-page"><EmailAccountPage key={page} mode={page} preserve={preserve} returnPage={returnPage}/></div>}
   {page==='admin'&&<div className="app-page"><AdminPage/></div>}
   {page==='credits'&&<div className="app-page"><CreditsPage returnPage={creditsBack.current}/></div>}
   {(page==='checkout'||page==='plans')&&<div className="app-page"><CheckoutPage key={page} preserve={preserve} returnPage={videoCheckout.current?'video':returnPage}/></div>}
   {/* Still-image results end with review, precision editing and export. Video starts from saved projects or the separate motion workspace. */}
   {simpleStudio?<div className="app-page">
    {current.storyCarousel&&current.adBatch&&<button type="button" onClick={()=>requestPreviewLeave(editDetails)}>{t('입력 내용 보기·수정','View or edit inputs')}</button>}
    {current.storyCarousel&&current.adBatch&&<CarouselCopyReview key={current.adBatch.id} batchId={current.adBatch.id}/>}
    {current.storyCarousel&&current.adBatch&&<p className="carousel-plan-hint">{t('카드 한 장을 선택하면 정밀 편집할 수 있어요. 수정본은 사본으로 저장됩니다.','Select one card for a precision edit. Edits are saved as copies.')}</p>}
    <OpenVideoDraft.Provider value={null}><OpenMixedCarousel.Provider value={null}><SimpleAdResult project={current} change={fn=>setCurrent(p=>fn(p))} onEdit={()=>requestPreviewLeave(editDetails)} onCreativeDraft={createCreativeDraft} onNewProduct={()=>requestPreviewLeave(()=>void begin(current.storyCarousel?'image-carousel':'create'))} autoRequest={generationIntent} onAutoHandled={()=>setGenerationIntent(undefined)}/></OpenMixedCarousel.Provider></OpenVideoDraft.Provider>
    {feedMotionEnabled&&!current.storyCarousel&&current.generated&&<section className="motion-next"><p>{t('이 광고를 8초 모션 영상으로 만들어 보세요.','Turn this ad into an 8-second motion video.')}</p>
     {movable(current.format)&&<button type="button" className="motion-next-main" disabled={moving} onClick={()=>requestPreviewLeave(()=>void moveThisAd(current))}>{t(`이 이미지 그대로 움직이기 · ${motionVideoCredits}크레딧`,`Animate this image · ${motionVideoCredits} credits`)}</button>}
     {!movable(current.format)&&<p>{t('지금 이미지를 그대로 움직이는 기능은 4:5와 9:16 이미지에서 쓸 수 있어요.','Animating the image as it is works with 4:5 and 9:16 images.')}</p>}
     <button type="button" onClick={()=>requestPreviewLeave(()=>makeMotion(current))}>{t('새 디자인으로 모션 만들기','Make a motion ad with a new design')}</button>
     {moveError&&<p role="alert">{moveError}</p>}</section>}
    <AiContentReport area={current.adBatch?'캐러셀':'광고 이미지'} reference={current.adBatch?.id??current.generated?.jobId??current.id} count={current.adBatch?.count}/>
   </div>:(page==='studio'||page==='editor')&&<div className="editor-container"><Editor key={editorKey} initialProject={current} onProjectChange={setCurrent}/></div>}

  </div>
  <nav className="mobile-app-nav" aria-label={text("모바일 메뉴")}>{navigation.map(([id,label,Icon])=><a key={id} href={'#'+id} onClick={id==='home'?homeNavigation:undefined} aria-current={page===id||(id==='plans'&&page==='checkout')?'page':undefined}><Icon size={20}/><span>{text(label)}</span></a>)}</nav>
 </div></OpenVideoDraft.Provider></OpenMixedCarousel.Provider>;
}
