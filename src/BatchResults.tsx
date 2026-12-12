import {VideoDraftAction} from './VideoDraftAction';
import {ResultReport} from './ResultReport';
import {MixedCarouselAction} from './MixedCarouselAction';
import {Check, Download, Share2} from 'lucide-react';
import {saveProjectSet} from './storage';
import {ProductPrecisionEdit} from './ProductPrecisionEdit';
import {dimensionVectorPrompt} from './dimension-vector-prompt';
import {useEffect,useRef,useState} from 'react';
import type {Project} from './model';
import type {AdBatch} from './batch-price';
import type {CarouselBatchReview} from './carousel-result';
import {apiRequest,verifiedArtifact,type GenerationJob} from './generation-client';
import {dimensionInputHash,projectAiDimensionKey,aiDimensionRequested,parseAiDimensionDisplay,validAiDimensionReview} from './ai-dimension-display';
import {buildGenerationRequest} from './generation';
import {generationMatchKey} from './generation-match';
import {completeAdKey} from './complete-ad';
import {generatedCompatibilityKey,projectWithGenerated} from './generated';
import {generationSourceHash} from './generation-input';
import {render} from './render';
import {recoverReferenceDimensions} from './reference-dimension-recovery';
import {withCoordinatePlacement,coordinatePreview,coordinateReview} from './coordinate-dimension-plan';
import {ManualDimensionPanel} from './ManualDimensionPanel';
import {manualRequested,manualIncomplete} from './manual-dimensions';
import {manualBaseExport} from './dimension-annotation';
import {exportBatch} from './batch-export';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import './ad-batch.css';

type Preview={file:File;url:string;artifact:string;item:Project;accepted:boolean};
type Summary={id:string;jobs:GenerationJob[];review?:CarouselBatchReview};
export function BatchResults({project,batch,onEdit,onNew,renderDetail}:{project:Project;batch:AdBatch;onEdit:()=>void;onNew?:()=>void;renderDetail:(item:Project,back:()=>void)=>React.ReactNode}){
 const {t}=useUiLanguage(),[jobs,setJobs]=useState<GenerationJob[]>([]),[images,setImages]=useState<Record<string,Preview>>({});
 const [selected,setSelected]=useState<string[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const [detail,setDetail]=useState<Project>(),[busy,setBusy]=useState(false),lock=useRef(false),lifetime=useRef(new AbortController());
 const source=useRef(project),cache=useRef<Record<string,Preview>>({}),confirmed=useRef(new Map<string,GenerationJob>()),autoSelected=useRef(false),owner=useRef(storageNamespace());
 const [carouselReview,setCarouselReview]=useState<CarouselBatchReview>();
 const [zoom,setZoom]=useState<string>(),zoomDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(zoom)zoomDialog.current?.showModal();},[zoom]);
 useEffect(()=>{
  const session=new AbortController();lifetime.current=session;
  const route=location.hash,cancel=()=>session.abort();
  const leave=()=>{if(location.hash!==route)cancel();};
  window.addEventListener('aiadcast-session-change',cancel);window.addEventListener('hashchange',leave);
  return()=>{cancel();window.removeEventListener('aiadcast-session-change',cancel);window.removeEventListener('hashchange',leave);Object.values(cache.current).forEach(im=>URL.revokeObjectURL(im.url));cache.current={};};
 },[]);
 useEffect(()=>{
  const controller=new AbortController(),owner=storageNamespace();let timer:ReturnType<typeof setTimeout>;
  const live=()=>!controller.signal.aborted&&!lifetime.current.signal.aborted&&owner===storageNamespace();
  async function poll(){
   try{
    const p=source.current,signal=controller.signal;
    const result=await apiRequest<Summary>('/api/ad-batches/'+batch.id,undefined,signal);
    if(!live())return;
    if(result.id!==batch.id||result.jobs.length!==batch.count||result.jobs.some((j,i)=>j.projectId!==batch.id+'-'+(i+1)))throw Error('INVALID_BATCH');
    setJobs(result.jobs);
    setCarouselReview(result.review);
    const fingerprint=await dimensionInputHash(generationMatchKey(buildGenerationRequest(p)));
    for(const [index,summary] of result.jobs.entries()){
     if(!live())return;
     const cached=cache.current[summary.id];
     if(!['accepted','ready'].includes(summary.state)||cached?.artifact===summary.artifactId&&(summary.state!=='accepted'||cached?.accepted))continue;
     const {job}=await apiRequest<{job:GenerationJob}>('/api/generations/'+summary.id,undefined,signal);
     if(job.id!==summary.id||job.projectId!==summary.projectId||job.requestFingerprint!==fingerprint||job.composition!=='complete-ad'||job.compositionKey!==completeAdKey(p)||job.sourceHash!==generationSourceHash(p)||!job.artifact)throw Error('INVALID_ARTIFACT');
     const asset=await verifiedArtifact(job),display=await parseAiDimensionDisplay(job.dimensionDisplay);
     if(aiDimensionRequested(p)?display?.inputKey!==projectAiDimensionKey(p):!!display)throw Error('INVALID_ARTIFACT');
     const base=projectWithGenerated({...p,id:job.projectId,...(cached?.artifact===job.artifactId?{dimensionAnnotation:cached.item.dimensionAnnotation}:{})},{...(job.inputMode?{inputMode:job.inputMode}:{}),downloadExpiresAt:job.downloadExpiresAt,jobId:job.id,mode:job.mode,sourceHash:job.sourceHash,asset,role:job.artifact.role,model:job.model,createdAt:job.createdAt,specificationKey:generatedCompatibilityKey(p),composition:job.composition,compositionKey:job.compositionKey,...(display?{dimensionDisplay:display}:{}),...(job.dimensionReview?{dimensionReview:job.dimensionReview}:{})});
     const composed=await recoverReferenceDimensions(withCoordinatePlacement(base,job.dimensionLandmarks,job.coordinateReview),signal),view=coordinatePreview(composed);
     const canvas=document.createElement('canvas'),issues=await render(canvas,view,undefined,manualBaseExport(view));
     if(issues.length)throw Error('RENDER_FAILED');
     const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')),'image/png'));
     if(!live())return;
     const file=new File([png],`aiadcast-${batch.id.slice(4,12)}-${String(index+1).padStart(2,'0')}.png`,{type:'image/png'});
     if(cached)URL.revokeObjectURL(cached.url);
     const item={...composed,name:batch.count>1?(composed.name||composed.productName)+' · '+(index+1):composed.name,adBatch:undefined,resultSet:undefined,requestedImageCount:1 as const};
     cache.current[job.id]={file,url:URL.createObjectURL(file),artifact:asset.sha256,item,accepted:job.state==='accepted'};setImages({...cache.current});
     if(batch.count===1&&!autoSelected.current){autoSelected.current=true;setSelected([job.id]);}
    }
    if(live()&&result.jobs.some(j=>j.state==='running'))timer=setTimeout(()=>void poll(),2500);
   }catch{if(live())setError(t('결과를 불러오지 못했습니다. 다시 확인해주세요.','Could not load the results. Check again.'));}
  }
  void poll();return()=>{controller.abort();clearTimeout(timer);};
 },[batch.id,batch.count,retry,detail]);
 const eligible=jobs.filter(j=>images[j.id]&&['accepted','ready'].includes(j.state)&&images[j.id].artifact===j.artifactId);
 const chosen=eligible.filter(j=>selected.includes(j.id));
 const displayed=eligible.find(j=>j.id===zoom);
 async function applyDimensions(id:string, item:Project){
  const old=cache.current[id];if(!old||manualIncomplete(item)||lock.current||item.generated?.asset.sha256!==old.artifact)return;
  lock.current=true;setBusy(true);
  try{
  const canvas=document.createElement('canvas');const issues=await render(canvas,item);if(issues.length)throw Error('RENDER_FAILED');
  const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')),'image/png'));
  if(lifetime.current.signal.aborted||owner.current!==storageNamespace()||cache.current[id]!==old)return;
  const file=new File([png],old.file.name,{type:'image/png'});URL.revokeObjectURL(old.url);
  cache.current[id]={...old,item,file,url:URL.createObjectURL(file)};setImages({...cache.current});zoomDialog.current?.close();
  }finally{lock.current=false;if(!lifetime.current.signal.aborted)setBusy(false);}
 }
 const [placement,setPlacement]=useState<Project>();
 function canReuse(j:GenerationJob) {
  return !manualIncomplete(images[j.id].item)&&(!images[j.id].item.dimensionAnnotation?.coordinate||j.state==='accepted'||confirmed.current.has(j.id))&&(!j.dimensionDisplay||validAiDimensionReview(confirmed.current.get(j.id)?.dimensionReview??j.dimensionReview,j.dimensionDisplay,j.artifactId!))
   &&(j.creditUnit!=='legacy-ticket'||!j.creditCost||j.state==='accepted'||confirmed.current.has(j.id));
 }
 const dimensionPending=chosen.filter(j=>(j.dimensionDisplay||images[j.id].item.dimensionAnnotation?.coordinate)&&j.state==='ready'&&!confirmed.current.has(j.id));
 const canConfirmDimensions=dimensionPending.length>0&&dimensionPending.every(j=>!manualIncomplete(coordinatePreview(images[j.id].item)));
 const canEditPreview=displayed&&canReuse(displayed);
 async function confirmDimensionAds(){
  if(lock.current||!canConfirmDimensions)return;
  const signal=lifetime.current.signal,targets=dimensionPending.map(j=>({job:j,image:images[j.id]}));
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   for(const {job,image} of targets){
    signal.throwIfAborted();
    if(owner.current!==storageNamespace()||cache.current[job.id]!==image)throw Error('STALE_REVIEW');
    // This explicit click records the user's approval of the displayed ad, not automated accuracy certification.
    const item=coordinatePreview(image.item);
    const review=coordinateReview(item)??(job.dimensionDisplay&&job.artifactId===image.artifact?{inputHash:job.dimensionDisplay.inputHash,artifactHash:image.artifact,values:true as const,axes:true as const,complete:true as const}:undefined);
    if(!review||manualIncomplete(item))throw Error('DIMENSION_PLACEMENT_REVIEW_REQUIRED');
    const canvas=document.createElement('canvas'),issues=await render(canvas,item);
    if(issues.length)throw Error('RENDER_FAILED');
    const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')),'image/png'));
    signal.throwIfAborted();
    if(owner.current!==storageNamespace())throw Error('OWNER_CHANGED');
    const {job:receipt}=await apiRequest<{job:GenerationJob}>('/api/generations/'+job.id+'/accept',{artifactId:image.artifact,dimensionReview:review},signal);
    if(receipt?.id!==job.id||receipt.projectId!==job.projectId||receipt.state!=='accepted'||receipt.artifactId!==image.artifact||item.dimensionAnnotation?.coordinate&&receipt.coordinateReview?.artifactHash!==image.artifact||job.dimensionDisplay&&!validAiDimensionReview(receipt.dimensionReview,job.dimensionDisplay,image.artifact))throw Error('INVALID_RECEIPT');
    signal.throwIfAborted();
    if(owner.current!==storageNamespace())throw Error('OWNER_CHANGED');
    confirmed.current.set(job.id,receipt);
    URL.revokeObjectURL(image.url);
    const acceptedItem={...item,generated:{...item.generated!,acceptedAt:new Date().toISOString(),...(receipt.dimensionReview?{dimensionReview:receipt.dimensionReview}:{})}};
    cache.current[job.id]={...image,accepted:true,item:acceptedItem,file:new File([png],image.file.name,{type:'image/png'}),url:URL.createObjectURL(png)};
    setImages({...cache.current});setJobs(js=>js.map(j=>j.id===job.id?receipt:j));
   }
   setNotice(t('시안 확정 완료 · 저장하거나 공유하세요.','Design accepted. Save or share the ad.'));
  }catch{if(!signal.aborted)setError(t('시안을 확정하지 못했습니다. 기존 결과를 다시 확인해주세요.','Could not accept the design. Check the existing result again.'));}
  finally{lock.current=false;if(!signal.aborted)setBusy(false);}
 }
 async function rejectDimensionAds(){
  if(lock.current||!dimensionPending.length)return;
  const signal=lifetime.current.signal,targets=[...dimensionPending];
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   for(const job of targets){
    signal.throwIfAborted();if(owner.current!==storageNamespace())throw Error('OWNER_CHANGED');
    const {job:receipt}=await apiRequest<{job:GenerationJob}>('/api/generations/'+job.id+'/reject',{},signal);
    if(receipt?.id!==job.id||receipt.projectId!==job.projectId||receipt.state!=='rejected')throw Error('INVALID_RECEIPT');
    signal.throwIfAborted();const old=cache.current[job.id];if(old)URL.revokeObjectURL(old.url);delete cache.current[job.id];
    setImages({...cache.current});setJobs(js=>js.map(j=>j.id===job.id?receipt:j));setSelected(ids=>ids.filter(id=>id!==job.id));
   }
   if(!signal.aborted&&owner.current===storageNamespace())onEdit();
  }catch{if(!signal.aborted)setError(t('시안을 반려하지 못했습니다. 다시 확인해주세요.','Could not reject the design. Check again.'));}
  finally{lock.current=false;if(!signal.aborted)setBusy(false);}
 }
 const blockedPlacement=displayed?.dimensionLandmarks?.status==='review-required'&&!displayed.dimensionLandmarks.manualAllowed&&!displayed.dimensionLandmarks.landmarks;
 async function deliver(mode:'save'|'share'){
  if(lock.current||!chosen.length||dimensionPending.length)return;
  const missing=chosen.find(j=>manualIncomplete(images[j.id].item));if(missing){setPlacement(images[missing.id].item);setZoom(missing.id);return;}
  if(chosen.some(j=>j.dimensionDisplay&&!validAiDimensionReview(confirmed.current.get(j.id)?.dimensionReview??j.dimensionReview,j.dimensionDisplay,j.artifactId!)))return;
  const tickets=chosen.reduce((total,j)=>total+(j.creditUnit==='legacy-ticket'&&j.state==='ready'&&!confirmed.current.has(j.id)?j.creditCost??0:0),0);
  if(tickets&&!window.confirm(t(`선택한 광고에 이용권 ${tickets}장이 사용됩니다. 계속할까요?`,`Use ${tickets} tickets for the selected ads?`)))return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  const signal=lifetime.current.signal;
  try{
   const copies:Project[]=[];
   for(const j of chosen){
    const image=images[j.id];
    let receipt=confirmed.current.get(j.id)??j;
    if(receipt.state==='ready'&&(mode==='save'||j.dimensionDisplay||image.item.dimensionAnnotation?.coordinate||j.creditUnit==='legacy-ticket'&&j.creditCost)){
     const review=coordinateReview(image.item)??j.dimensionReview;
     const response=await apiRequest<{job:GenerationJob}>('/api/generations/'+j.id+'/accept',{artifactId:j.artifactId,...(review?{dimensionReview:review}:{})},signal);
     receipt=response.job;
     if(receipt?.id!==j.id||receipt.projectId!==j.projectId||receipt.artifactId!==image.artifact||receipt.state!=='accepted'||image.item.dimensionAnnotation?.coordinate&&receipt.coordinateReview?.artifactHash!==image.artifact||j.dimensionDisplay&&!validAiDimensionReview(receipt.dimensionReview,j.dimensionDisplay,image.artifact))throw Error('INVALID_RECEIPT');
     confirmed.current.set(j.id,receipt);
    }
    if(mode==='save'){
     const now=new Date().toISOString();
     copies.push({...image.item,updatedAt:now,generated:{...image.item.generated!,acceptedAt:now,...(receipt.dimensionReview?{dimensionReview:receipt.dimensionReview}:{})}});
    }
   }
   if(copies.length){await saveProjectSet(copies,owner.current,signal);window.dispatchEvent(new Event('aiadcast-project-copy-saved'));}
   await exportBatch(chosen.map(j=>images[j.id].file),mode,signal);
   if(!signal.aborted)setNotice(mode==='save'?t('저장한 광고에서 다시 열 수 있습니다.','Available in Saved ads.'):t('공유할 앱에서 전송을 완료해주세요.','Finish sharing in the selected app.'));
  }catch(e){if(!signal.aborted&&!(e instanceof Error&&e.name==='AbortError'))setError(e instanceof Error&&e.message==='SHARE_UNAVAILABLE'?t('이 브라우저는 파일 공유를 지원하지 않습니다. 저장을 이용해주세요.','This browser cannot share files. Use Save.'):t('완료하지 못했습니다. 선택한 이미지로 다시 시도해주세요.','Could not finish. Retry with the selected images.'));}
  finally{lock.current=false;if(!signal.aborted)setBusy(false);}
 }
 function back(){setDetail(undefined);setRetry(n=>n+1);}
 if(detail)return <>{renderDetail(detail,back)}</>;
 const count=eligible.length;
 const pendingDimensions=chosen.find(j=>manualIncomplete(images[j.id].item));
 return <section className="batch-results"><header className="gallery-heading"><h2>{t('생성된 광고 이미지','Generated ad images')}</h2>
  {batch.count>1&&<label><input type="checkbox" disabled={busy||!count} checked={!!count&&chosen.length===count} onChange={e=>setSelected(e.target.checked?eligible.map(j=>j.id):[])}/>{t('전체 선택','Select all')}</label>}</header>
  {!jobs.length&&!error&&<p role="status">{t('이미지 불러오는 중…','Loading images…')}</p>}
  {!!carouselReview?.similarPairs.length&&<p role="status">{t('비슷하게 보이는 이미지가 있습니다. 확대해서 장면과 구도를 확인해주세요.','Some images look similar. Enlarge them to review the scenes and layouts.')} {carouselReview.similarPairs.map(pair=>`${pair.first}·${pair.second}`).join(', ')}{t('번','')}</p>}
  <ol className="batch-grid">{jobs.map((j,i)=>{const image=images[j.id],available=eligible.some(x=>x.id===j.id);return <li key={j.id}>
   {available?<>{manualIncomplete(image.item)&&<p role="status">{image.item.dimensionAnnotation?.manual?.landmarks?t('규격 배치 · 확인 필요','Dimension preview · review required'):t('규격 미적용 · 확인 필요','Dimensions not applied · review required')}</p>}<button className="gallery-image" type="button" aria-label={t(`${i+1}번 이미지 확대`,`Enlarge image ${i+1}`)} onClick={()=>{setPlacement(image.item);setZoom(j.id);}}><img src={image.url} alt={t(`광고 ${i+1} 미리보기`,`Ad ${i+1} preview`)} /></button>
   <label className="gallery-pick"><input type="checkbox" aria-label={t(`광고 ${i+1}`,`Ad ${i+1}`)} checked={selected.includes(j.id)} disabled={busy} onChange={e=>setSelected(ids=>e.target.checked?[...ids,j.id]:ids.filter(id=>id!==j.id))}/><span aria-hidden="true"><Check size={16}/></span></label>{(j.creditCaptured||j.state==='accepted')&&<ResultReport jobId={j.id} reported={Boolean(j.defectReport)}/>}</>:<p className="gallery-pending">{t(`광고 ${i+1}`,`Ad ${i+1}`)} · {['ready','accepted','running'].includes(j.state)?t('준비 중…','Preparing…'):j.errorCode?.startsWith('DIMENSION_')?t('규격 배치 실패','Dimension placement failed'):t('결과 없음','No image')}</p>}
  </li>})}</ol>
  {error&&<p role="alert">{error} <button onClick={()=>{setError('');setRetry(n=>n+1);}}>{t('다시 확인','Retry')}</button></p>}{notice&&<p role="status">{notice}</p>}
  {jobs.length>0&&!count&&!jobs.some(j=>['running','ready','accepted'].includes(j.state))&&<button onClick={onEdit}>{t('입력 내용 수정','Edit details')}</button>}
  {!!chosen.length&&chosen.every(canReuse)&&<VideoDraftAction disabled={busy} project={project} getSources={()=>chosen.map(j=>({name:images[j.id].item.name,media:images[j.id].file,kind:'image'}))}/>}
  {!!chosen.length&&chosen.every(canReuse)&&<MixedCarouselAction disabled={busy} project={project} getFiles={()=>chosen.map(j=>images[j.id].file)}/>}
  {!!count&&<div className="batch-actions gallery-actions gallery-action-grid">
   <span className="gallery-selection-count" aria-live="polite">{t(`${chosen.length}장 선택`,`${chosen.length} selected`)}</span>
   {dimensionPending.length?<><button type="button" className="gallery-primary" disabled={busy||!canConfirmDimensions} onClick={()=>void confirmDimensionAds()}>{t('시안 확정','Accept design')}</button>
    <button type="button" className="gallery-secondary" disabled={busy} onClick={()=>void rejectDimensionAds()}>{t('시안 반려','Reject design')}</button></>:pendingDimensions?<button className="gallery-primary gallery-full" disabled={busy} onClick={()=>{setPlacement(images[pendingDimensions.id].item);setZoom(pendingDimensions.id);}}>{t('규격 위치 수정','Adjust dimensions')}</button>:<>
    <button type="button" className="gallery-primary" disabled={busy||!chosen.length} aria-label={t(`선택 저장 (${chosen.length})`,`Save selected (${chosen.length})`)} onClick={()=>void deliver('save')}><Download size={17}/>{t('저장','Save')}</button>
    <button type="button" className="gallery-secondary" disabled={busy||!chosen.length} aria-label={t(`선택 공유 (${chosen.length})`,`Share selected (${chosen.length})`)} onClick={()=>void deliver('share')}><Share2 size={17}/>{t('공유','Share')}</button></>}
   {chosen.length===1&&(!!chosen[0].dimensionDisplay||!!images[chosen[0].id].item.dimensionAnnotation?.coordinate||canReuse(chosen[0]))&&<div className="gallery-edit-cell"><ProductPrecisionEdit project={images[chosen[0].id].item} disabled={busy} dimensionContext={dimensionVectorPrompt(images[chosen[0].id].item)} getInput={()=>({file:images[chosen[0].id].file,name:project.name})}/></div>}
   {onNew&&<button type="button" className="gallery-secondary gallery-new" disabled={busy} onClick={onNew}>{t('새 광고','New ad')}</button>}
  </div>}
  {displayed&&<dialog className="gallery-preview" ref={zoomDialog} onClose={()=>setZoom(undefined)} aria-label={t('광고 미리보기','Ad preview')}>
   <button className="gallery-close" autoFocus onClick={()=>zoomDialog.current?.close()}>{t('닫기','Close')}</button>
   <img src={images[displayed.id].url} alt={t('광고 미리보기','Ad preview')}/>
   {blockedPlacement&&<p role="alert">{t('규격을 검증하지 못했습니다. 이 원본은 미리보기만 가능합니다.','Dimension verification failed. This base image is preview-only.')}</p>}
   {manualRequested(images[displayed.id].item)&&!images[displayed.id].item.dimensionAnnotation?.coordinate&&!blockedPlacement&&<><ManualDimensionPanel key={displayed.id} project={placement?.id===images[displayed.id].item.id?placement:images[displayed.id].item} change={fn=>setPlacement(p=>fn(p?.id===images[displayed.id].item.id?p:images[displayed.id].item))}/><button disabled={busy||!placement||placement.id!==images[displayed.id].item.id||!!manualIncomplete(placement)} onClick={()=>{if(placement)void applyDimensions(displayed.id,placement).catch(()=>setError(t('규격 합성을 확인해주세요.','Check dimension placement.')));}}>{t('규격 적용','Apply dimensions')}</button></>}
   <div className="gallery-options">{(canEditPreview||!!displayed.dimensionDisplay||!!images[displayed.id].item.dimensionAnnotation?.coordinate)&&<ProductPrecisionEdit project={images[displayed.id].item} dimensionContext={dimensionVectorPrompt(images[displayed.id].item)} getInput={()=>({file:images[displayed.id].file,name:project.name})}/>}<button onClick={()=>{setZoom(undefined);setDetail(confirmed.current.has(displayed.id)||images[displayed.id].accepted?{...images[displayed.id].item,generated:{...images[displayed.id].item.generated!,acceptedAt:displayed.createdAt}}:{...project,id:displayed.projectId,adBatch:undefined,generated:undefined});}}>{t('광고 상세','Ad details')}</button></div>
  </dialog>}
 </section>;
}
