import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import {readShortformSource} from './shortform-media';
import {shortformError} from './shortform-render';
import type {ShortformDraft} from './shortform';
import {addMixedSources,createMixedCarouselDraft,mixedCarouselFromImages,mixedCarouselLimits,replaceMixedSource,type MixedCarouselDraft,type MixedCarouselImageImport} from './mixed-carousel';
import {loadMixedCarouselDraft,loadPreviousMixedCarouselDraft,saveMixedCarouselDraft} from './mixed-carousel-storage';
import {MixedCarouselStudio} from './MixedCarouselStudio';
import './mixed-carousel.css';

type Props={
  onAi?:(draft:ShortformDraft,cardId:string,kind?:'product'|'service')=>void;
  imported?:{file:File;cardId?:string};onImported:()=>void;
  importedImages?:MixedCarouselImageImport;onImagesImported?:()=>void;
};

export function MixedCarouselPage({onAi,imported,onImported,importedImages,onImagesImported}:Props){
  const {t,language}=useUiLanguage();
  const [owner,setOwner]=useState(storageNamespace),[draft,setDraft]=useState<MixedCarouselDraft>();
  const [loadError,setLoadError]=useState(''),[saveError,setSaveError]=useState(''),[saved,setSaved]=useState(true),[attempt,setAttempt]=useState(0);
  const [hasPrevious,setHasPrevious]=useState(false),[transition,setTransition]=useState(false),[notice,setNotice]=useState('');
  const [importError,setImportError]=useState(''),[importBusy,setImportBusy]=useState(false),[importAttempt,setImportAttempt]=useState(0);
  const ownerRef=useRef(owner),version=useRef(0),alive=useRef(true),importController=useRef<AbortController|null>(null);
  const incomingOwners=useRef(new Map<unknown,string>()),handled=useRef(new Set<unknown>());
  const key:unknown=importedImages?'images:'+importedImages.id:imported?.file;
  if(key!==undefined&&!incomingOwners.current.has(key))incomingOwners.current.set(key,storageNamespace());
  const incoming=key!==undefined&&!handled.current.has(key);
  useEffect(()=>{
    alive.current=true;
    const update=()=>{const next=storageNamespace();if(next!==ownerRef.current){ownerRef.current=next;++version.current;setDraft(undefined);setOwner(next);setSaved(true);setSaveError('');setLoadError('');setHasPrevious(false);setNotice('');setTransition(false);}};
    window.addEventListener('aiadcast-session-change',update);
    return()=>{alive.current=false;window.removeEventListener('aiadcast-session-change',update);};
  },[]);
  useEffect(()=>{
    let active=true;setLoadError('');
    const timer=setTimeout(()=>{if(active){active=false;setLoadError(t('저장한 구성을 읽는 데 시간이 걸려요. 다시 불러와 주세요.','Loading the saved composition is taking too long. Please retry.'));}},15000);
    void Promise.all([loadMixedCarouselDraft(owner),loadPreviousMixedCarouselDraft(owner)]).then(([value,previous])=>{
      if(active&&ownerRef.current===owner&&storageNamespace()===owner){setDraft(value??createMixedCarouselDraft(language));setHasPrevious(!!previous);}
    }).catch(()=>{if(active&&ownerRef.current===owner)setLoadError(t('저장한 캐러셀을 읽지 못했어요. 다시 불러와 주세요.','Could not read the saved carousel. Please retry.'));}).finally(()=>clearTimeout(timer));
    return()=>{active=false;clearTimeout(timer);};
  },[owner,attempt]);
  useLayoutEffect(()=>{
    if(!draft||storageNamespace()!==owner)return;
    const current=++version.current;setSaved(false);
    void saveMixedCarouselDraft(draft,owner).then(async()=>{
      if(alive.current&&ownerRef.current===owner&&version.current===current){setSaved(true);setSaveError('');const previous=await loadPreviousMixedCarouselDraft(owner).catch(()=>undefined);if(alive.current&&ownerRef.current===owner&&version.current===current)setHasPrevious(!!previous);}
    }).catch(()=>{if(alive.current&&ownerRef.current===owner&&version.current===current)setSaveError(t('이 기기에 보관하지 못했어요. 현재 입력은 유지됩니다. 저장 공간을 확인하고 다시 시도해 주세요.','Could not save on this device. Your current inputs are still here. Check storage and retry.'));});
  },[draft,owner]);
  function importMessage(error:unknown){
    const code=error instanceof Error?error.message:'';
    if(code==='MIXED_CARD_MISSING')return t('원래 카드를 찾을 수 없어요. 가져오기를 취소한 뒤 원하는 카드에 영상을 직접 첨부해 주세요.','The original card is no longer here. Cancel the import and attach the video to the card you want.');
    if(code==='MIXED_TOTAL_BYTES')return t('자료의 전체 용량이 40MB를 넘어요. 기존 자료를 줄인 뒤 다시 가져와 주세요.','The assets exceed 40MB. Reduce the existing files and retry the import.');
    if(code==='MIXED_TOO_MANY_CARDS')return t('카드는 최대 10장입니다. 한 장을 삭제한 뒤 다시 가져와 주세요.','A carousel supports up to 10 cards. Remove a card and retry.');
    if(code==='MIXED_IMAGE_IMPORT')return t('가져올 이미지 파일을 확인해 주세요.','Check the image files being imported.');
    return t(shortformError(error),'Could not import the file. Check its format, size and duration, then retry.');
  }
  useEffect(()=>{
    if(!draft||!incoming)return;
    if(incomingOwners.current.get(key)!==owner||storageNamespace()!==owner){setImportBusy(false);setImportError(t('계정이 바뀌어 가져오기를 멈췄어요. 취소한 뒤 현재 계정에서 다시 선택해 주세요.','The account changed, so the import stopped. Cancel and select the files again for this account.'));return;}
    const controller=new AbortController();importController.current=controller;setImportBusy(true);setImportError('');
    void (async()=>{
      try{
        let next:MixedCarouselDraft;
        if(importedImages){
          if(!importedImages.files.length||importedImages.files.length>10)throw Error('MIXED_IMAGE_IMPORT');
          if(importedImages.files.some(file=>!file.size||file.size>mixedCarouselLimits.fileBytes)||importedImages.files.reduce((sum,file)=>sum+file.size,0)>mixedCarouselLimits.totalBytes)throw Error('MIXED_TOTAL_BYTES');
          const sources=[];
          for(const file of importedImages.files)sources.push(await readShortformSource(file,controller.signal));
          next=mixedCarouselFromImages(importedImages,sources,language);
          // A failed save must never discard the prior editable composition.
          await saveMixedCarouselDraft(draft,owner);
        }else if(imported){
          const source=await readShortformSource(imported.file,controller.signal);
          next=imported.cardId?replaceMixedSource(draft,imported.cardId,source):addMixedSources(draft,[source]);
        }else return;
        controller.signal.throwIfAborted();
        if(!alive.current||ownerRef.current!==owner||storageNamespace()!==owner)return;
        handled.current.add(key);setDraft(next);setImportBusy(false);setNotice(importedImages?t('가져온 이미지는 원본 문구를 그대로 표시합니다. 필요하면 카드에서 문구 표시를 켜세요.','Imported images show their existing copy. Turn on text in a card to add an overlay.'):t('만든 영상을 카드에 가져왔습니다.','The generated video was added to the card.'));
        if(importedImages)onImagesImported?.();else onImported();
      }catch(error){if(!controller.signal.aborted&&alive.current&&ownerRef.current===owner){setImportBusy(false);setImportError(importMessage(error));}}
    })();
    return()=>{controller.abort();if(importController.current===controller)importController.current=null;};
  },[owner,!!draft,incoming,key,imported,importedImages,importAttempt]);
  function cancelImport(){importController.current?.abort();handled.current.add(key);setImportError('');setImportBusy(false);setNotice(t('가져오기를 취소했습니다. 기존 구성은 유지됩니다.','Import cancelled. Your existing composition is unchanged.'));if(importedImages)onImagesImported?.();else onImported();}
  async function startNew(){
    if(!draft||transition||storageNamespace()!==owner)return;setTransition(true);setNotice('');
    try{await saveMixedCarouselDraft(draft,owner);if(alive.current&&storageNamespace()===owner)setDraft(createMixedCarouselDraft(language));}
    catch{if(alive.current&&storageNamespace()===owner)setSaveError(t('기존 구성을 보관하지 못해 새 구성을 열지 않았어요. 보관을 다시 시도해 주세요.','Could not keep the current composition, so a new one was not opened. Retry saving.'));}
    finally{if(alive.current&&ownerRef.current===owner)setTransition(false);}
  }
  async function restore(){
    if(!draft||transition||storageNamespace()!==owner)return;setTransition(true);setNotice('');
    try{await saveMixedCarouselDraft(draft,owner);const previous=await loadPreviousMixedCarouselDraft(owner);if(alive.current&&storageNamespace()===owner){if(previous){setDraft(previous);setNotice(t('이전 구성을 복구했습니다.','The previous composition was restored.'));}else setHasPrevious(false);}}
    catch{if(alive.current&&storageNamespace()===owner)setSaveError(t('이전 구성을 읽지 못했어요. 현재 구성을 유지합니다. 다시 시도해 주세요.','Could not restore the previous composition. Your current composition is unchanged. Please retry.'));}
    finally{if(alive.current&&ownerRef.current===owner)setTransition(false);}
  }
  if(!draft)return <section className="mc-status"><p role={loadError?'alert':'status'}>{loadError||t('저장한 캐러셀을 불러오는 중…','Loading your saved carousel…')}</p>{loadError&&<button type="button" onClick={()=>setAttempt(n=>n+1)}>{t('다시 불러오기','Retry loading')}</button>}</section>;
  if(incoming)return <section className="mc-status" aria-busy={importBusy}><p role={importError?'alert':'status'}>{importError||t('자료를 캐러셀에 가져오는 중…','Importing assets into the carousel…')}</p><div className="mc-inline-actions">{importError&&<button type="button" onClick={()=>setImportAttempt(n=>n+1)}>{t('다시 가져오기','Retry import')}</button>}<button type="button" onClick={cancelImport}>{t('가져오기 취소','Cancel import')}</button></div></section>;
  if(transition)return <section className="mc-status"><p role="status">{t('구성을 보관하고 있습니다…','Keeping your composition…')}</p></section>;
  return <>
    {saveError&&<p className="mc-error" role="alert">{saveError}<button type="button" onClick={()=>setDraft({...draft})}>{t('보관 다시 시도','Retry saving')}</button></p>}
    {notice&&<p className="mc-notice" role="status">{notice}</p>}
    <MixedCarouselStudio key={owner} draft={draft} owner={owner} change={next=>{if(storageNamespace()===owner){setNotice('');setDraft(next);}}} onNew={()=>void startNew()} onAi={onAi}/>
    <div className="mc-save-status"><p role="status">{saved?t('구성과 원본 자료를 현재 계정으로 이 기기에 보관했습니다.','The composition and original files are saved on this device for this account.'):t('구성과 원본 자료를 이 기기에 보관하는 중…','Saving the composition and original files on this device…')}</p>{hasPrevious&&<button type="button" onClick={()=>void restore()}>{t('이전 구성 복구','Restore previous composition')}</button>}</div>
  </>;
}
