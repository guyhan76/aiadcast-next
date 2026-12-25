import {useEffect,useState,useSyncExternalStore} from 'react';
import {Clapperboard,Download,FileImage,Trash2} from 'lucide-react';
import {exportBatch} from './batch-export';
import {daysLeft,keepOnServer,knownResult,listServerResults,onPhone,removeServerResult,savedToPhone,serverResultFile,watchResults,type Finished,type ServerResult} from './server-results';
import {useUiLanguage} from './ui-language';
import './server-results.css';

/** 완성 화면의 한 줄 안내. 화면이 열려 있는 동안 완성본을 서버에 한 번 올리고, 휴대폰에 저장했는지와 남은 날을 알려 준다. */
export function KeptNotice({made}:{made:Finished}){
 const {t}=useUiLanguage(),{id,mark}=made;
 const raw=useSyncExternalStore(watchResults,()=>JSON.stringify(knownResult(id,mark)??null)),known=JSON.parse(raw) as ReturnType<typeof knownResult>|null;
 useEffect(()=>{const c=new AbortController();void keepOnServer(made,c.signal);return()=>c.abort();},[id,mark]);
 const left=known?.expiresAt?daysLeft(known.expiresAt):0,phone=onPhone(),page=made.kind==='detail';
 if(known?.saved)return <p className="kept-notice">{phone?t('휴대폰에 저장했어요.','Saved to your phone.'):t('저장했어요.','Saved.')}</p>;
 return <p className="kept-notice unsaved"><strong>{phone?t('아직 휴대폰에 저장하지 않았어요.','Not saved to your phone yet.'):t('아직 저장하지 않았어요.','Not saved yet.')}</strong>{' '}
  {left>0?(page?t(`서버의 긴 이미지는 ${left}일 뒤에 지워져요.`,`The long image on the server is deleted in ${left} days.`):t(`서버에서는 ${left}일 뒤에 지워져요.`,`The server copy is deleted in ${left} days.`)):t('지금 저장해 두세요.','Save it now.')}</p>;
}

/** 이 휴대폰에는 없고 서버에만 남은 완성본. 앱을 다시 설치했거나 휴대폰을 바꿨을 때 다시 받는다. */
export function ServerResults({kind,onDevice}:{kind:ServerResult['kind'];onDevice:string[]}){
 const {t}=useUiLanguage(),[rows,setRows]=useState<ServerResult[]>([]),[busy,setBusy]=useState(''),[note,setNote]=useState<{id:string;ok:boolean}>();
 useEffect(()=>{const c=new AbortController();void listServerResults(c.signal).then(all=>{if(!c.signal.aborted)setRows(all.filter(r=>r.kind===kind));}).catch(()=>{});return()=>c.abort();},[kind]);
 const shown=rows.filter(r=>!onDevice.includes(r.id)&&daysLeft(r.expiresAt)>0);
 async function save(row:ServerResult){
  if(busy)return;setBusy(row.id);setNote(undefined);
  try{const signal=new AbortController().signal;await exportBatch([await serverResultFile(row,signal)],'save',signal);savedToPhone(row.id);setNote({id:row.id,ok:true});}catch{setNote({id:row.id,ok:false});}
  finally{setBusy('');}
 }
 async function remove(row:ServerResult){
  if(busy||!window.confirm(t('서버에 남은 완성본을 지울까요? 지우면 되돌릴 수 없어요.','Delete this server copy? This cannot be undone.')))return;
  try{await removeServerResult(row.id);setRows(all=>all.filter(r=>r.id!==row.id));}catch{setNote({id:row.id,ok:false});}
 }
 if(!shown.length)return null;
 return <section className="server-results"><h2>{t('서버에 남은 완성본','Finished ads on the server')}</h2>
  <ul aria-label={t('서버에 남은 완성본','Finished ads on the server')}>{shown.map(row=><li key={row.id}>
   {row.thumb?<img src={row.thumb} alt=""/>:<span className="server-result-blank">{kind==='motion'?<Clapperboard size={24} aria-hidden="true"/>:<FileImage size={24} aria-hidden="true"/>}</span>}
   <div><strong>{row.name||t('이름 없는 광고','Untitled ad')}</strong><small>{t(`${daysLeft(row.expiresAt)}일 뒤에 지워져요`,`Deleted in ${daysLeft(row.expiresAt)} days`)}</small></div>
   <button type="button" className="server-result-delete" aria-label={t((row.name||'광고')+' 서버에서 지우기','Delete '+(row.name||'ad')+' from server')} onClick={()=>void remove(row)}><Trash2 size={18}/></button>
   <button type="button" className="server-result-save" disabled={!!busy} onClick={()=>void save(row)}><Download size={18}/>{busy===row.id?t('받는 중…','Downloading…'):onPhone()?t('휴대폰에 저장','Save to phone'):t('저장','Save')}</button>
   {note?.id===row.id&&<p role={note.ok?'status':'alert'}>{note.ok?t('저장을 요청했어요.','Save requested.'):t('처리하지 못했어요. 다시 눌러 주세요.','That did not work. Try again.')}</p>}
  </li>)}</ul></section>;
}
