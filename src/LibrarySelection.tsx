import {useRef,useState} from 'react';
import {CheckSquare,Download,ListChecks,MinusSquare,Share2,Square,Trash2,X} from 'lucide-react';
import {useUiLanguage} from './ui-language';

export function useLibrarySelection(ids:string[],remove:(ids:string[])=>Promise<void>,save?: (ids:string[])=>Promise<string[]>,saveIds:string[]=[],share?:(ids:string[])=>Promise<string[]>){
 const {t}=useUiLanguage(),[editing,setEditing]=useState(false),[selected,setSelected]=useState<Set<string>>(new Set()),[busy,setBusy]=useState(false),[error,setError]=useState(''),lock=useRef(false);
 const chosen=ids.filter(id=>selected.has(id));
 const saveChosen=chosen.filter(id=>saveIds.includes(id));
 const all=chosen.length===ids.length;
 const checkState=all?true:chosen.length?'mixed':false;
 const CheckIcon=all?CheckSquare:chosen.length?MinusSquare:Square;
 const canExportAll=all&&saveChosen.length===chosen.length;
 const saveLabel=canExportAll?t('전체 저장','Save all'):t('선택 저장','Save selected');
 const shareLabel=canExportAll?t('전체 공유','Share all'):t('선택 공유','Share selected');
 const deleteLabel=all?t('전체 삭제','Delete all'):t('선택 삭제','Delete selected');
 const counted=(label:string,n:number)=>n?label+' ('+n+')':label;
 function close(){setEditing(false);setSelected(new Set());setError('');}
 function toggle(id:string){setSelected(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;});}
 async function erase(target:string[]){
  if(lock.current||!target.length)return;
  if(!window.confirm(t('선택한 광고 '+target.length+'건을 내 프로젝트에서 삭제할까요? 이 기기와 서버에 보관된 사본도 함께 삭제됩니다.','Delete '+target.length+' selected ads, including their copies on this device and the server?')))return;
  lock.current=true;setBusy(true);setError('');
  try{await remove(target);close();}catch{setError(t('삭제를 완료하지 못했습니다. 목록을 확인하고 다시 시도해 주세요.','Deletion incomplete. Check the list and retry.'));}finally{lock.current=false;setBusy(false);}
 }
 async function exportItems(target:string[],mode:'save'|'share'){
  const run=mode==='share'?share:save;
  if(!run||lock.current||!target.length)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const remaining=await run(target);
   if(editing){
    if(remaining.length)setSelected(new Set(remaining));
    else close();
   }
  }catch{
   setError(mode==='share'?t('공유를 완료하지 못했습니다. 다시 시도해 주세요.','Could not finish sharing. Please retry.'):t('저장을 완료하지 못했습니다. 다시 시도해 주세요.','Could not finish saving. Please try again.'));
  }finally{lock.current=false;setBusy(false);}
 }
 const saveItems=(target:string[])=>exportItems(target,'save'),shareItems=(target:string[])=>exportItems(target,'share');
 const tools=ids.length>0&&<div className="library-manage" role="group" aria-label={t('광고 관리','Manage ads')}>
  {!editing?<button type="button" className="project-image-action" disabled={busy} onClick={()=>setEditing(true)}>
   <ListChecks size={21} aria-hidden="true"/>{t('이미지 선택','Select images')}
  </button>:<>
   <div className="selection-controls">
    <button type="button" aria-pressed={checkState} onClick={()=>setSelected(all?new Set():new Set(ids))} disabled={busy}>
     <CheckIcon size={20} aria-hidden="true"/>{all?t('선택 해제','Deselect all'):t('전체 선택','Select all')}
    </button>
    <span className="selection-count" role="status" aria-atomic="true">
     <span aria-hidden="true"><strong>{chosen.length}</strong> / {ids.length}{t('장','')}</span>
     <span className="sr-only">{t(ids.length+'장 중 '+chosen.length+'장 선택',chosen.length+' of '+ids.length+' selected')}</span>
    </span>
    <button type="button" onClick={close} disabled={busy}>{t('취소','Cancel')}<X size={18} aria-hidden="true"/></button>
   </div>
   <div className="selection-actions">
    {save&&<button type="button" className="save-chosen" aria-label={counted(saveLabel,saveChosen.length)}
     disabled={!saveChosen.length||busy} onClick={()=>void saveItems(saveChosen)}>
     <Download size={18} aria-hidden="true"/>{t(saveLabel,'Save')}
    </button>}
    {share&&<button type="button" aria-label={counted(shareLabel,saveChosen.length)}
     disabled={!saveChosen.length||busy} onClick={()=>void shareItems(saveChosen)}>
     <Share2 size={18} aria-hidden="true"/>{t(shareLabel,'Share')}
    </button>}
    <button type="button" className="remove-chosen" aria-label={counted(deleteLabel,chosen.length)}
     disabled={!chosen.length||busy} onClick={()=>void erase(chosen)}>
     <Trash2 size={18} aria-hidden="true"/>{t(deleteLabel,'Delete')}
    </button>
   </div>
   {save&&chosen.length>saveChosen.length&&<p className="selection-availability">
    {saveChosen.length?t('선택한 '+chosen.length+'장 중 '+saveChosen.length+'장만 저장·공유할 수 있어요.',
     saveChosen.length+' of '+chosen.length+' available to save or share.'):
     t('선택한 이미지는 저장·공유할 수 없어요.','These images cannot be saved or shared.')}
   </p>}
  </>}
  {error&&<p role="alert">{error}</p>}
 </div>;
 return {editing,busy,error,tools,selected,toggle,erase,saveItems,shareItems};
}
