import {exportBatch} from './batch-export';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {SelectiveComparison} from './SelectiveComparison';
import {verifiedPreservation,type SelectivePreservation} from './selective-preservation';
import {apiRequest,ApiRequestFailure,verifiedArtifact,verifiedOriginalBlob,type GenerationJob,type CreditQuote} from './generation-client';
import {storageNamespace} from './beta-session';
import type {Asset,Project} from './model';
import {saveProjectCopy} from './storage';
import {generatedCompatibilityKey} from './generated';
import {generationSourceHash} from './generation-input';
import {completeAdKey} from './complete-ad';
import {useUiLanguage} from './ui-language';
import {resolveDimensionEditPrompt} from './dimension-vector-request.mjs';
import {cameraViews,replaceCameraView,selectedCameraView} from './edit-camera';
import './selective-image-editor.css';
type Pending={requestId:string;projectId:string;sourceHash:string;maskHash?:string;jobId?:string;prompt?:string};
type EditIssue={code:string;status:number|null};
const editIssueCodes=new Set(['PROJECT_EXPIRED','IDEMPOTENCY_CONFLICT','REQUEST_PROJECT_MISMATCH','CREDIT_QUOTE_CHANGED','BUDGET_NOT_AVAILABLE','NO_TEST_CREDITS','GENERATION_ALREADY_RUNNING','INVALID_IMAGE','INVALID_EDIT_SOURCE','INVALID_EDIT_REQUEST','INVALID_EDIT_MASK','EMPTY_EDIT_MASK','UNSUPPORTED_EDIT_SIZE','UNSUPPORTED_EDIT_MODEL','REGION_EDIT_NOT_AVAILABLE','STORAGE_LIMIT','STORAGE_CAPACITY_UNAVAILABLE','STORAGE_CONTENT_CONFLICT','STORAGE_CONTENT_MISMATCH','SUPABASE_UPLOAD_FAILED','SUPABASE_CONNECTION_FAILED','STORAGE_NOT_FOUND','STORAGE_OWNER_MISMATCH','REQUEST_TOO_LARGE','SERVER_BUSY','RATE_LIMITED','ORIGIN_REQUIRED','ORIGIN_NOT_ALLOWED','CLIENT_HEADER_REQUIRED','AUTH_REQUIRED','FORBIDDEN','INVALID_JSON','JSON_REQUIRED','GENERATION_DISABLED','PROVIDER_NOT_CONFIGURED','CREDIT_RESERVATION_FAILED','REVIEW_REQUIRED_AFTER_REJECTIONS','CLOUD_ACTIVATING','INTERNAL_ERROR','SOURCE_MISMATCH','API_UNAVAILABLE']);
function safeEditIssue(error:unknown,httpStatus:number|null,timeout:boolean):EditIssue{
 const status=error instanceof ApiRequestFailure?error.status:httpStatus;
 const raw=error instanceof ApiRequestFailure?error.code:error instanceof Error?error.message:'';
 return {code:timeout?'LOOKUP_TIMEOUT':editIssueCodes.has(raw)?raw:status?'HTTP_ERROR':'NETWORK_ERROR',status:Number.isInteger(status)&&status!>=100&&status!<=599?status:null};
}
const requestIdentifier=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{8,100}$/.test(value);
// apiRequest's supplied signal replaces its default timeout. Bound this dialog's
// network requests without losing its existing account, route and unmount aborts.
function editDeadline(parent:AbortSignal,ms:number){
 const controller=new AbortController();
 const abort=()=>controller.abort(parent.reason);
 if(parent.aborted)abort();else parent.addEventListener('abort',abort,{once:true});
 const timer=window.setTimeout(()=>controller.abort(new DOMException('Edit request timed out','TimeoutError')),ms);
 return {signal:controller.signal,dispose:()=>{window.clearTimeout(timer);parent.removeEventListener('abort',abort);}};
}
function samePending(a:Pending,b:Pending){
 return a.requestId===b.requestId&&a.projectId===b.projectId&&a.sourceHash===b.sourceHash&&a.jobId===b.jobId&&a.maskHash===b.maskHash&&a.prompt===b.prompt;
}
export function SelectiveImageEditor({source,project,quote,onClose,uploaded,initialPrompt='',dimensionContext='',onUseImage}:{initialPrompt?:string;dimensionContext?:string;onUseImage?:(asset:Asset)=>void;source:Pick<GenerationJob,'id'|'artifactId'|'artifact'|'projectId'>;project:Project;quote:CreditQuote;onClose:()=>void;uploaded?:Asset}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [preservation,setPreservation]=useState<SelectivePreservation|null>(null),inspection=useRef(0);
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
 const {t}=useUiLanguage(),lock=useRef(false),alive=useRef(true),owner=useRef(storageNamespace()),snapshot=useRef(project),controller=useRef(new AbortController());
 const latest=useRef(project);latest.current=project;const initialSource=useRef(source.id+source.artifactId),latestSource=useRef(source.id+source.artifactId);latestSource.current=source.id+source.artifactId;
 const key=owner.current+':selective-edit:'+source.id;
 const pending=useRef<Pending|null>(null),[job,setJob]=useState<GenerationJob|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[prompt,setPrompt]=useState(initialPrompt),[ready,setReady]=useState(false),[original,setOriginal]=useState(''),[result,setResult]=useState(''),[saved,setSaved]=useState(false);
 const [replayAllowed,setReplayAllowed]=useState(false),pausedRecovery=useRef(false);
 const [submissionIssue,setSubmissionIssue]=useState<EditIssue|null>(null);
 const valid=()=>alive.current&&owner.current===storageNamespace()&&snapshot.current===latest.current&&initialSource.current===latestSource.current;
 const remember=(v:Pending|null)=>{pending.current=v;if(v)localStorage.setItem(key,JSON.stringify(v));else localStorage.removeItem(key);};
 useEffect(()=>{alive.current=true;controller.current=new AbortController();let cancelled=false;void verifiedArtifact(source).then(a=>{if(!cancelled){setOriginal(a.data);setReady(true);}}).catch(()=>setMessage(t('원본을 확인하지 못했습니다.','Cannot verify original.')));try{const p=JSON.parse(localStorage.getItem(key)??'null');if(p?.sourceHash===source.artifactId&&requestIdentifier(p.requestId)&&requestIdentifier(p.projectId)&&(!p.jobId||requestIdentifier(p.jobId))){pending.current=p;if(typeof p.prompt==='string'&&p.prompt.length<=2000)setPrompt(p.prompt);void recover();}else if(p){setMessage(t('이전 수정 기록을 확인할 수 없습니다. 원본은 유지됩니다.','Cannot verify the earlier edit record. Original preserved.'));}}catch{}const exit=()=>{alive.current=false;controller.current.abort();onClose();};window.addEventListener('aiadcast-session-change',exit);window.addEventListener('hashchange',exit);return()=>{cancelled=true;alive.current=false;controller.current.abort();window.removeEventListener('aiadcast-session-change',exit);window.removeEventListener('hashchange',exit);};},[]);
 function matches(next:GenerationJob){return !!pending.current&&next.projectId===pending.current.projectId&&(!pending.current.jobId||next.id===pending.current.jobId)&&(next.requestId===pending.current.requestId||next.requestIds?.includes(pending.current.requestId))&&next.selectiveEdit?.sourceProjectId===source.projectId&&next.selectiveEdit?.sourceJobId===source.id&&next.selectiveEdit?.sourceHash===source.artifactId&&(!pending.current.maskHash||pending.current.maskHash===next.selectiveEdit?.maskHash);}
 function inspect(next:GenerationJob){return next.artifact&&next.selectiveEdit?verifiedPreservation(next.preservation,{sourceHash:source.artifactId!,maskHash:next.selectiveEdit.maskHash,resultHash:next.artifactId!,width:source.artifact!.width,height:source.artifact!.height}):null;}
 async function show(next:GenerationJob){
  if(!valid())return;
  if(!matches(next)){
   pausedRecovery.current=true;setReplayAllowed(false);
   setMessage(t('요청한 수정 결과를 확인하지 못했습니다.','Could not verify this edit request.'));
   return;
  }
  const epoch=++inspection.current;
  pausedRecovery.current=false;setReplayAllowed(false);setSubmissionIssue(null);setJob(next);setMessage('');
  if(['failed','rejected','expired','refunded'].includes(next.state)){
   setPreservation(null);setResult('');remember(null);
   // Preserve the user's current input; never expose a server-expanded dimension instruction.
   if(next.errorCode==='EDIT_NOT_DELIVERED'){
    setMessage(t('수정본을 저장하지 못해 요청이 종료됐습니다. 크레딧은 차감되지 않았습니다. 같은 내용으로 다시 수정할 수 있습니다.','This edit ended without a saved result. No credits were charged. You can retry the same instructions.'));
    return;
   }
   if(next.editReview){
    setMessage(t('이 시안은 크레딧 차감 없이 보류됐습니다. 아래에서 원본과 비교하고 수정 요청을 보완할 수 있습니다.','No credits were charged. Compare the draft with the original and revise your instructions.'));
    return;
   }
   setMessage(next.errorCode==='EDIT_POSE_QUALITY_FAILED'?t('수정 시안이 검수를 통과하지 못했습니다. 크레딧은 차감되지 않았습니다.','The edited draft did not pass review. No credits were charged.'):next.errorCode==='DIMENSION_LABEL_UNCLEAR'?t('기존 규격 숫자를 정확히 찾지 못했습니다. 원본은 유지되며 크레딧은 차감되지 않았습니다.','Could not locate the existing dimension labels accurately. Original preserved; no credits charged.'):next.errorCode==='EDIT_TARGET_UNCLEAR'?t('수정 대상을 구분하지 못했습니다. 바꿀 대상과 원하는 모습을 문장으로 알려주세요. 크레딧은 차감되지 않았습니다.','Could not distinguish the target. Describe the target and the desired change. No credits were charged.'):next.errorCode==='EDIT_NO_CHANGE'?t('이미지가 변경되지 않았습니다. 크레딧은 차감되지 않습니다.','The image was unchanged. No credits were charged.'):t('수정 요청이 종료됐습니다.','This edit request has ended.'));
   return;
  }
  if(!next.artifact){
   if(!['running','uncertain'].includes(next.state)){pausedRecovery.current=true;setMessage(t('수정 결과를 다시 확인해 주세요.','Check the edit result again.'));}
   return;
  }
  const asset=await verifiedArtifact(next);
  if(valid()&&inspection.current===epoch){
   setResult(asset.data);
   setPreservation(asset.width===source.artifact?.width&&asset.height===source.artifact?.height?inspect(next):null);
  }
 }
 async function recover(){
  if(lock.current||!pending.current||!valid())return;
  const active=pending.current,parent=controller.current.signal,deadline=editDeadline(parent,45_000);
  lock.current=true;setBusy(true);setReplayAllowed(false);
  try{
   let id=active.jobId;
   if(!id){
    const found=await apiRequest<{state:string;jobId:string|null;projectId?:string}>(`/api/selective-edits/requests/${encodeURIComponent(active.requestId)}?sourceJobId=${encodeURIComponent(source.id)}`,undefined,deadline.signal);
    if(!valid()||parent.aborted||pending.current?.requestId!==active.requestId)return;
    if(found?.state==='not-recorded'&&found.jobId===null){
     // Missing is a point-in-time observation, NOT permission to mint a new key.
     // A delayed admission can still win; the same key is protected by the
     // server's transactional generation_keys uniqueness/fingerprint checks.
     pausedRecovery.current=true;setReplayAllowed(true);
     setMessage(t('이전 접수 기록이 없습니다. 수정 내용을 입력하고 다시 요청해 주세요. 같은 요청 번호를 사용합니다.','No receipt found. Enter your changes and retry using the same request ID.'));
     return;
    }
    if(found?.state!=='found'||!requestIdentifier(found.jobId)||!requestIdentifier(found.projectId))throw Error('INVALID_EDIT_RECEIPT');
    id=found.jobId;remember({...active,projectId:found.projectId,jobId:id});
   }
   const {job:next}=await apiRequest<{job:GenerationJob}>(`/api/generations/${encodeURIComponent(id)}`,undefined,deadline.signal);
   if(!valid()||parent.aborted)return;
   await show(next);
  }catch{
   if(valid()&&!parent.aborted){
    pausedRecovery.current=true;
    setMessage(deadline.signal.aborted?t('조회가 지연됐습니다. 결과 확인을 다시 눌러주세요.','Lookup timed out. Check the result again.'):t('연결을 확인하고 결과를 다시 조회해 주세요.','Check the connection and try checking the result again.'));
   }
  }finally{deadline.dispose();lock.current=false;if(valid())setBusy(false);}
 }
 const pendingId=pending.current?.requestId;
 useEffect(()=>{
  if(!pendingId||(job&&!['running','uncertain'].includes(job.state)))return;
  const refresh=()=>{if(!pausedRecovery.current&&document.visibilityState==='visible'&&navigator.onLine)void recover();};
  const interval=window.setInterval(refresh,job?3000:10000);
  const timeout=window.setTimeout(()=>{
   if(valid()&&!pausedRecovery.current)setMessage(t('완료되면 수정 시안을 표시합니다.','The edited draft will appear when it is ready.'));
  },120000);
  window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
  return ()=>{
   window.clearInterval(interval);window.clearTimeout(timeout);
   window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh);
  };
 },[pendingId,job?.id,job?.state]);
 async function submit(){
  if(saved||lock.current||!ready||!prompt.trim()||!valid())return;
  const prior=pending.current;
  if(prior&&(!replayAllowed||prior.jobId))return;
  // Check the persisted record again after confirmation (another tab may have
  // recovered it). Never silently discard a pending or malformed record.
  const storageMatches=()=>{
   try{const raw=localStorage.getItem(key);return prior?!!raw&&samePending(prior,JSON.parse(raw)):raw===null;}catch{return false;}
  };
  const stale=()=>setMessage(t('이전 수정 상태가 변경됐습니다. 편집을 다시 열어 확인해 주세요.','The previous edit status changed. Reopen the editor to check it.'));
  if(!storageMatches()){stale();return;}
  if(!window.confirm(prior?t('기존 요청 번호로만 다시 접수합니다. 기존 결과가 있으면 확인해 주세요. ','Retry with the original request ID only. If a result already exists, check it. ')+chargeConfirmation:chargeConfirmation))return;
  if(!valid()||!storageMatches()){stale();return;}
  const parent=controller.current.signal,deadline=editDeadline(parent,90_000);
  let responseStatus:number|null=null,reconcile=false;
  lock.current=true;setBusy(true);pausedRecovery.current=false;setReplayAllowed(false);setSubmissionIssue(null);setJob(null);setMessage('');
  try{
   if(!valid()||document.visibilityState!=='visible')return;
   const mask={mode:'scene'};
   const p={...(prior??{requestId:crypto.randomUUID(),projectId:crypto.randomUUID(),sourceHash:source.artifactId!}),prompt:prompt.trim()};
   remember(p);
   const r=await apiRequest<{job:GenerationJob}>(uploaded?'/api/selective-edits/upload':'/api/selective-edits',{...(uploaded?{original:{width:uploaded.width,height:uploaded.height,sha256:uploaded.sha256,dataUrl:uploaded.data}}:{}),requestId:p.requestId,projectId:p.projectId,sourceHash:p.sourceHash,sourceJobId:source.id,prompt:resolveDimensionEditPrompt(dimensionContext||initialPrompt,prompt.trim()),mask,creditQuote:quote},deadline.signal,status=>{responseStatus=status;});
   if(valid()&&!parent.aborted){
    if(r.job.selectiveEdit?.sourceJobId!==source.id||r.job.selectiveEdit?.sourceHash!==source.artifactId)throw Error('SOURCE_MISMATCH');
    remember({...p,projectId:r.job.projectId,jobId:r.job.id});await show(r.job);
   }
  }catch(error){
   if(valid()&&!parent.aborted){
    // A rejection of the retry does not establish that an earlier submission
    // using that key was rejected. Keep it recoverable in every retry error.
    const issue=safeEditIssue(error,responseStatus,deadline.signal.aborted);setSubmissionIssue(issue);
    // A 410 PROJECT_EXPIRED is the cloud server's explicit tombstone, not a missing receipt.
    // The old job has been retired. Only an explicit later click may create a new request.
    const expired=error instanceof ApiRequestFailure&&error.status===410&&error.code==='PROJECT_EXPIRED'&&!pending.current?.jobId;
    const refused=!prior&&error instanceof ApiRequestFailure&&['UNSUPPORTED_EDIT_SIZE','UNSUPPORTED_EDIT_MODEL','REGION_EDIT_NOT_AVAILABLE','INVALID_EDIT_REQUEST','INVALID_EDIT_SOURCE','INVALID_IMAGE','GENERATION_ALREADY_RUNNING','STORAGE_LIMIT','STORAGE_CAPACITY_UNAVAILABLE','CREDIT_RESERVATION_FAILED','INVALID_EDIT_MASK','EMPTY_EDIT_MASK','BUDGET_NOT_AVAILABLE','NO_TEST_CREDITS','CREDIT_QUOTE_CHANGED'].includes(error.code);
    if(expired||refused)remember(null);
    if(pending.current){pausedRecovery.current=true;reconcile=true;}
    setMessage(expired?t('이전 요청이 만료됐습니다. 수정 내용을 확인한 뒤 다시 요청하세요.','The earlier request expired. Review your instructions and submit again.'):pending.current?t('접수 상태를 확인합니다. 새 요청을 자동으로 보내지 않습니다.','Checking receipt status. No new request is sent automatically.'):t('수정 요청을 접수하지 못했습니다. 아래 사유를 확인해 주세요.','The edit was not admitted. Check the reason below.'));
   }
  }finally{deadline.dispose();lock.current=false;if(valid())setBusy(false);}
  // A read-only reconciliation is safe after a lost response, even when the
  // first request is still being admitted. Never make a second POST here.
  if(reconcile&&valid()&&pending.current)void recover();
 }
 async function download(){
  const signal=controller.current.signal;
  const blob=await verifiedOriginalBlob(job!);
  if(!valid())return;
  await exportBatch([new File([blob],`aiadcast-${job!.artifactId!.slice(0,8)}-01.png`,{type:'image/png'})],'save',signal);
 }
 async function save(){if(saved){try{await download();}catch{if(valid())setMessage(t("PNG 저장을 다시 시도해주세요.","Please retry the PNG download."));}return;}if(lock.current||!job?.artifact||!result||!pending.current||!preservation||preservation.changedSelectedPixels===0)return;lock.current=true;setBusy(true);try{const r=job.state==='accepted'?{job}:await apiRequest<{job:GenerationJob}>(`/api/generations/${job.id}/accept`,{artifactId:job.artifactId},controller.current.signal);if(!valid()||!matches(r.job)||r.job.state!=='accepted'||r.job.artifactId!==job.artifactId||!inspect(r.job))throw Error('RESULT_MISMATCH');setJob(r.job);const a=await verifiedArtifact(r.job);if(!valid())return;if(onUseImage){remember(null);onUseImage(a);return;}const copy:Project={...structuredClone(project),id:pending.current.projectId,adBatch:undefined,resultSet:undefined,requestedImageCount:1,name:project.name.slice(0,60)+t(' · 수정 사본',' · Edited copy'),updatedAt:new Date().toISOString(),generated:{editParent:{jobId:source.id,projectId:source.projectId,artifactId:source.artifactId!},jobId:r.job.id,sourceHash:generationSourceHash(project),mode:'creative',role:'creative',asset:a,model:r.job.model,createdAt:r.job.createdAt,acceptedAt:new Date().toISOString(),specificationKey:generatedCompatibilityKey(project),composition:'complete-ad',compositionKey:completeAdKey(project)}};const inserted=await saveProjectCopy(copy,owner.current,controller.current.signal);if(!valid())return;remember(null);setSaved(true);window.dispatchEvent(new Event("aiadcast-project-copy-saved"));await download();setMessage(inserted?t('새 프로젝트와 PNG 사본을 저장했습니다. 원본은 유지됩니다.','Saved a new project and PNG copy. Original preserved.'):t('기존 수정 사본을 덮어쓰지 않고 PNG를 저장했습니다.','Existing edited project preserved; PNG downloaded.'));}catch{if(valid())setMessage(t('저장을 완료하지 못했습니다. 같은 결과를 다시 확인해주세요.','Save incomplete. Check the same result again.'));}finally{lock.current=false;if(valid())setBusy(false);}}
 async function reject(){if(lock.current||!job||job.state!=='ready')return;lock.current=true;setBusy(true);try{const r=await apiRequest<{job:GenerationJob}>(`/api/generations/${job.id}/reject`,{},controller.current.signal);if(valid()){if(!matches(r.job)||r.job.state!=='rejected')throw Error('RESULT_MISMATCH');setJob(r.job);setResult('');remember(null);setMessage(t('수정 시안을 반려했습니다. 원본은 유지됩니다.','Edit rejected. Original preserved.'));}}catch{if(valid())setMessage(t('반려 결과를 확인해주세요.','Check rejection status.'));}finally{lock.current=false;if(valid())setBusy(false);}}
 const jobStatus:Record<GenerationJob['state'],string>={running:t('수정 시안 생성 중','Generating edit'),uncertain:t('요청 상태 확인 중','Checking request status'),ready:t('수정 결과 검토','Review edited result'),accepted:t('사용 확정','Accepted'),rejected:t('반려됨','Rejected'),failed:t('실패','Failed'),expired:t('만료됨','Expired'),refunded:t('환급됨','Refunded')};
 const charge=quote.amount===0?t('0 크레딧','0 credits'):quote.unit==='credit-v2'?t(quote.amount+' 크레딧',quote.amount+' credits'):t('이용권 '+quote.amount+'장',quote.amount+' ticket');
 const chargeConfirmation=quote.amount===0?t('차감 0 크레딧으로 수정을 시작할까요?','Start the edit at no charge (0 credits)?'):
  quote.unit==='credit-v2'?t('수정본이 제공되면 '+charge+'이 차감됩니다. 수정을 시작할까요?','Start editing? '+charge+' will be charged on delivery.'):
  t('사용 확정 시 이용권 '+quote.amount+'장이 차감됩니다. 수정을 시작할까요?','Start editing? '+charge+' will be charged on acceptance.');
 const working=!!pending.current&&!result;
 const issueMessages:Record<string,string>={PROJECT_EXPIRED:t('이전 요청이 만료됐습니다.','The earlier request expired.'),IDEMPOTENCY_CONFLICT:t('기존 요청과 수정 내용이 다릅니다. 기존 결과를 확인합니다.','The earlier request has different instructions. Checking its result.'),CREDIT_QUOTE_CHANGED:t('차감 조건이 변경됐습니다. 편집 창을 다시 열어주세요.','The credit quote changed. Reopen the editor.'),BUDGET_NOT_AVAILABLE:t('이미지 생성 공급사 예산을 확인해 주세요.','Check the image provider budget.'),NO_TEST_CREDITS:t('편집에 사용할 크레딧이 부족합니다.','Not enough edit credits.'),GENERATION_ALREADY_RUNNING:t('다른 이미지 제작 요청이 처리 중입니다.','Another image request is being processed.'),STORAGE_CAPACITY_UNAVAILABLE:t('서버 저장 공간이 부족합니다.','Server storage capacity is insufficient.'),INVALID_IMAGE:t('원본 이미지 파일을 처리하지 못했습니다.','The source image could not be processed.'),INVALID_EDIT_SOURCE:t('수정할 원본 이미지를 확인하지 못했습니다.','The source image could not be verified.'),UNSUPPORTED_EDIT_SIZE:t('지원하지 않는 이미지 크기입니다.','This image size is unsupported.'),REGION_EDIT_NOT_AVAILABLE:t('정밀편집 서버 연결을 확인해 주세요.','Check the precision edit connection.'),SUPABASE_CONNECTION_FAILED:t('저장 서버 연결에 실패했습니다.','The storage connection failed.'),LOOKUP_TIMEOUT:t('서버 응답 시간이 초과됐습니다.','The server response timed out.'),CLOUD_ACTIVATING:t('서버가 시작 중입니다.','The server is starting.'),NETWORK_ERROR:t('서버 응답을 받지 못했습니다.','No server response was received.')};
 return createPortal(<dialog ref={dialog} className="selective-editor" onCancel={e=>{e.preventDefault();onClose();}} aria-label={t('정밀 편집','Precision edit')}>
  <header><h2>{t('정밀 편집','Precision edit')}</h2><button type="button" aria-label={t('닫기','Close')} onClick={onClose}>×</button></header>
  {job?.state==='failed'&&job.editReview&&original&&<div role="status">
   <p>{t('검수에서 보류된 시안','Draft that needs revision')}</p>
   <SelectiveComparison original={original} result={job.editReview.preview} width={source.artifact!.width} height={source.artifact!.height}/>
   <p>{t('다시 확인할 부분','Check these details')} · {job.editReview.failedChecks.map(check=>({
    poseMatchesRequest:t('요청한 자세','Requested pose'),coherentLimbs:t('팔·다리 연결','Limb connections'),previousGestureResolved:t('이전 자세의 흔적','Remnants of the previous pose'),
    requestedChangesApplied:t('요청한 변경','Requested changes'),sceneContinuous:t('장면과 경계의 연결','Scene continuity'),allOtherRequestedEditsCorrect:t('함께 요청한 변경','Other requested changes'),unrelatedContentPreserved:t('기존 문구와 배경','Original text and background')
   })[check]).filter(Boolean).join(', ')}</p>
   {job.editReview.differences?.map((item,index)=><p key={index}>{item.kind==='copy'
    ?t('요청 기준','Expected')+' “'+(item.expected||t('삭제','removed'))+'” · '+t('시안','Draft')+' “'+(item.observed||t('누락','missing'))+'”'
    :item.subject+' · '+t('원본','Original')+' '+item.expected+' / '+t('시안','Draft')+' '+item.observed}</p>)}
  </div>}
  {result?<SelectiveComparison original={original} result={result} width={source.artifact!.width} height={source.artifact!.height}/>:
   original&&!(job?.state==='failed'&&job.editReview)&&<img className="edit-original" src={original} alt={t('원본 광고','Original ad')}/>}
  {!result&&<>

   <label>{t('무엇을 바꿀까요?','What would you like to change?')}<textarea maxLength={2000} value={prompt} disabled={busy} onChange={e=>setPrompt(e.target.value)} placeholder={t('예: 가격을 599,000원으로 변경, 상세 문구 수정, 무료배송 삭제, 가로 400mm로 변경','Examples: Change the price to $599, edit the description, remove free shipping, change width to 400 mm.')}/></label>
   <label>{t('카메라 앵글','Camera angle')}<select value={selectedCameraView(prompt)?.id??''} disabled={busy} onChange={e=>{
    const view=cameraViews.find(item=>item.id===e.target.value);
    const next=replaceCameraView(prompt,view?t(view.koText,view.enText):'');
    if(next.length>2000){setMessage(t('앵글을 추가하려면 수정 내용을 조금 줄여주세요.','Shorten the edit instructions to add a camera angle.'));return;}
    setPrompt(next);setMessage('');
   }}>
    <option value="">{t('수정 내용에 따름','Follow edit instructions')}</option>
    {cameraViews.map(view=><option key={view.id} value={view.id}>{t(view.ko,view.en)}</option>)}
   </select></label>
   <button className="primary-action" disabled={!ready||busy||!prompt.trim()||(working&&!replayAllowed)} onClick={()=>void submit()}>{working&&replayAllowed?t('수정 다시 요청','Retry edit'):t('수정하기','Edit')} · {charge}</button>
  </>}
  {working&&<div role="status"><p>{replayAllowed?t('이전 접수 기록 없음','No earlier receipt'):job?jobStatus[job.state]:busy?t('수정 요청 확인 중…','Checking your edit…'):t('이전 수정 요청 확인 필요','Check the earlier edit')}</p><button disabled={busy} onClick={()=>void recover()}>{t('결과 확인','Check result')}</button></div>}
  {result&&<div className="edit-decisions">
   <button className="primary-action" disabled={busy||!preservation?.changedSelectedPixels} onClick={()=>void save()}>{onUseImage?t('첫 장면으로 사용','Use as opening'):saved?t('다시 저장','Save again'):t('수정본 저장','Save edit')}</button>
   {job?.state==='ready'&&<button disabled={busy} onClick={()=>void reject()}>{t('원본 유지','Keep original')}</button>}
   {!preservation?.changedSelectedPixels&&<p role="alert">{t('수정 결과를 확인하지 못했습니다.','Could not verify the edit.')} <button onClick={()=>void recover()}>{t('다시 확인','Retry')}</button></p>}
  </div>}
  {message&&<p role="status">{message}</p>}
  {submissionIssue&&<div role="alert"><p>{issueMessages[submissionIssue.code]??t('수정 요청 오류가 발생했습니다.','An edit request error occurred.')}</p><small>{submissionIssue.status?'HTTP '+submissionIssue.status+' · ':''}{submissionIssue.code}</small></div>}
 </dialog>,document.body);
}
