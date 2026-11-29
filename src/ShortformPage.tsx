import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ShortformStudio} from './ShortformStudio';
import {createShortformDraft,shortformLimits,type ShortformDraft} from './shortform';
import {loadShortformDraft,saveShortformDraft} from './shortform-storage';
import {readShortformSource} from './shortform-media';
import {shortformError} from './shortform-render';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';

export function ShortformPage({onAi,imported,onImported,variant='reels'}:{onAi:(draft:ShortformDraft)=>void;imported?:File;onImported:()=>void;variant?:'feed'|'reels'}) {
  const {t}=useUiLanguage();
  const [owner]=useState(storageNamespace),[draft,setDraft]=useState<ShortformDraft>(),[error,setError]=useState(''),[saved,setSaved]=useState(true),[attempt,setAttempt]=useState(0);
  const version=useRef(0),importing=useRef<File|undefined>(undefined);
  // Reels retain their original key. Feed motion has an independent 4:5 draft.
  const scope=variant==='feed'?owner+'::feed-motion':owner;
  const fresh=():ShortformDraft=>variant==='feed'?{...createShortformDraft('4:5'),feedKind:'product',feedCtaStyle:'platform'}:createShortformDraft();
  useEffect(()=>{
    let active=true;setError('');
    void loadShortformDraft(scope).then(value=>{if(active&&storageNamespace()===owner)setDraft(value?(variant==='feed'?{...value,format:'4:5',layout:'poster',feedKind:value.feedKind??'product',feedCtaStyle:value.feedCtaStyle??(value.cta.length?'graphic':'platform')}:value):fresh());}).catch(()=>{if(active)setError(t('저장한 숏폼 구성을 읽지 못했어요. 다시 불러와 주세요.','Could not read the saved composition. Please retry.'));});
    return()=>{active=false;};
  },[owner,attempt,scope,variant]);
  useLayoutEffect(()=>{
    if(!draft)return;
    const current=++version.current;setSaved(false);
    void saveShortformDraft(draft,scope).then(()=>{if(version.current===current)setSaved(true);}).catch(()=>{if(version.current===current)setError(t('이 기기에 구성을 보관하지 못했어요. 저장 공간을 확인해 주세요.','Could not keep this composition on your device. Check the available storage.'));});
  },[draft,scope]);
  useEffect(()=>{
    if(!draft||!imported||importing.current===imported)return;
    if(draft.sources.length>=shortformLimits.sources){setError(t('자료가 8개예요. 한 개를 삭제한 뒤 만든 영상을 첨부해 주세요.','Eight assets are already attached. Remove one and attach the generated video.'));onImported();return;}
    if(draft.sources.reduce((total,source)=>total+source.file.size,0)+imported.size>shortformLimits.totalBytes){setError(t('영상 추가 후 자료가 40MB를 넘어요. 기존 자료를 줄인 뒤 다시 가져와 주세요.','Adding this video would exceed 40MB. Remove some assets before importing it again.'));onImported();return;}
    importing.current=imported;const controller=new AbortController();
    void readShortformSource(imported,controller.signal).then(source=>{
      if(controller.signal.aborted||storageNamespace()!==owner)return;
      setDraft(current=>current?{...current,sources:[...current.sources,source]}:current);
      onImported();
    }).catch(error=>{if(!controller.signal.aborted){setError(shortformError(error));onImported();}});
    return()=>{controller.abort();importing.current=undefined;};
  },[!!draft,imported,owner]);
  if(!draft)return <section className="sf-studio"><p role={error?'alert':'status'}>{error||t('저장한 숏폼 구성을 불러오는 중…','Loading your short-form composition…')}</p>{error&&<button type="button" onClick={()=>setAttempt(n=>n+1)}>{t('다시 불러오기','Retry')}</button>}</section>;
  if(imported)return <section className="sf-studio"><p role="status">{t('만든 영상을 숏폼 구성에 가져오는 중…','Adding the generated video to your composition…')}</p></section>;
  return <>
    {error&&<p className="wizard-error" role="alert">{error}<button type="button" onClick={()=>{setError('');setDraft({...draft});}}>{t('보관 다시 시도','Retry saving')}</button></p>}
    <ShortformStudio variant={variant} draft={draft} change={next=>{if(storageNamespace()===owner){setError('');setDraft(next);}}} onNew={()=>setDraft(fresh())} onAi={onAi}/>
    <p className="help" role="status">{saved?t('입력한 구성과 자료는 이 기기에 자동 보관됩니다.','Your composition and source files are kept on this device.'):t('이 기기에 구성을 보관하는 중…','Keeping your composition on this device…')}</p>
  </>;
}
