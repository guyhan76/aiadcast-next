import {useEffect,useRef,useState} from 'react';
import type {Project} from './model';
import {apiRequest,ApiRequestFailure,type ApiStatus,type GenerationJob,type CreditQuote} from './generation-client';
import {storageNamespace} from './beta-session';
import {PrecisionEditAction} from './PrecisionEditAction';
import {SelectiveImageEditor} from './SelectiveImageEditor';
import {acceptedEditSourceMatches,isEditableReferencedProduct} from './selective-source';
import {useUiLanguage} from './ui-language';

export function AcceptedAdEdit({project,referencedProduct=false,disabled=false}:{project:Project;referencedProduct?:boolean;disabled?:boolean}){
 const {t}=useUiLanguage(),latest=useRef(project);latest.current=project;
 const request=useRef<AbortController|null>(null),alive=useRef(true),lock=useRef(false);
 const [localOnly,setLocalOnly]=useState<Project>();
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[editing,setEditing]=useState<{source:GenerationJob;quote:CreditQuote}>();
 useEffect(()=>{alive.current=true;const cancel=()=>{request.current?.abort();setEditing(undefined);};window.addEventListener('aiadcast-session-change',cancel);window.addEventListener('hashchange',cancel);return()=>{alive.current=false;request.current?.abort();window.removeEventListener('aiadcast-session-change',cancel);window.removeEventListener('hashchange',cancel);};},[]);
 async function open(){
  if(lock.current||!project.generated)return;lock.current=true;setBusy(true);setMessage('');
  const source=project,owner=storageNamespace(),controller=new AbortController();request.current=controller;
  const valid=()=>alive.current&&!controller.signal.aborted&&latest.current===source&&storageNamespace()===owner;
  try{
   const [status,result]=await Promise.all([apiRequest<ApiStatus>('/api/status',undefined,controller.signal),apiRequest<{job:GenerationJob}>(`/api/generations/${encodeURIComponent(source.generated!.jobId)}`,undefined,controller.signal).catch(error=>{
    if(error instanceof ApiRequestFailure && (error.status===404||error.status===410))return null;
    throw error;
   })]);
   if(!valid())return;
   if(referencedProduct&&source.generated?.acceptedAt&&status.generation.selectiveEdit&&status.generation.creditQuote&&
      (!result||result.job?.state==='expired'||status.generation.selectiveEditProofVersion!==1)){
    setLocalOnly(source);return;
   }
   if(!status.generation.selectiveEdit||status.generation.selectiveEditProofVersion!==1||!status.generation.creditQuote){setMessage(t('부분수정 연결을 준비 중입니다. 원본은 보관되어 있습니다.','Area editing is not available yet. Your original is preserved.'));return;}
   if(!result||!acceptedEditSourceMatches(source,result.job,referencedProduct&&isEditableReferencedProduct(source)))throw Error('SOURCE_MISMATCH');
   setEditing({source:result.job,quote:status.generation.creditQuote});
  }catch{if(valid())setMessage(t('수정할 원본을 확인하지 못했습니다. 원본은 변경하지 않았습니다.','Could not verify this original. It has not been changed.'));}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 if(localOnly===project && project.generated)return <><p role="status">{t('원래 상품 사진을 불러올 수 없습니다. 기기에 저장한 광고 이미지만 사용합니다.','Original product photos are unavailable. Only the ad saved on this device will be used.')}</p><PrecisionEditAction disabled={disabled} label={t('저장 이미지로 편집','Edit saved image')} getInput={()=>({data:project.generated!.asset.data,name:project.name})}/></>;
 return <><button type="button" className={referencedProduct?'precision-launch':undefined} disabled={busy||disabled} onClick={()=>void open()}>{referencedProduct?t('정밀 편집','Precision edit'):t('부분수정','Edit selected area')}</button>{message&&<p role="status">{message}</p>}{editing&&<SelectiveImageEditor source={editing.source} quote={editing.quote} project={project} onClose={()=>setEditing(undefined)}/>}</>;
}
