import {useState} from 'react';
import {apiRequest} from './generation-client';
import {useUiLanguage} from './ui-language';
import './result-report.css';

// In-app reporting for delivered AI results (Google Play AI-generated content policy).
// Every report goes to the existing administrator review queue; it never refunds automatically.
const reasons=[
 {id:'inappropriate',ko:'부적절한 콘텐츠(선정·폭력·혐오·사칭 등)',en:'Inappropriate content (sexual, violent, hateful, impersonation)'},
 {id:'defect',ko:'상품·문구·규격이 입력과 다름',en:'Product, copy or dimensions differ from my input'},
 {id:'other',ko:'기타',en:'Other'}
] as const;
type Reason=typeof reasons[number]['id'];

export function ResultReport({jobId,reported=false,onReported}:{jobId:string;reported?:boolean;onReported?:()=>void}){
 const {t}=useUiLanguage();
 const [reason,setReason]=useState<Reason>('inappropriate'),[detail,setDetail]=useState('');
 const [busy,setBusy]=useState(false),[done,setDone]=useState(reported),[message,setMessage]=useState('');
 const label=reasons.find(r=>r.id===reason)!;
 async function submit(){
  if(busy||done)return;
  setBusy(true);setMessage('');
  try{
   // The server requires at least 10 characters; the reason label always satisfies it.
   await apiRequest(`/api/generations/${encodeURIComponent(jobId)}/report`,{description:('['+label.ko+'] '+detail.trim()).slice(0,2000)});
   setDone(true);onReported?.();
   setMessage(t('신고가 접수되었습니다. 관리자가 확인한 뒤 처리합니다.','Report received. An administrator will review it.'));
  }catch{setMessage(t('신고를 보내지 못했습니다. 다시 시도해 주세요.','Could not send the report. Please try again.'));}
  finally{setBusy(false);}
 }
 return <details className="result-report"><summary>{t('결과 신고','Report this result')}</summary>
  <p>{t('부적절하거나 잘못된 AI 결과를 알려주세요. 자동 환급이 아닌 관리자 검토 요청입니다.','Tell us about inappropriate or incorrect AI results. This requests human review, not an automatic refund.')}</p>
  <fieldset disabled={busy||done}><legend>{t('신고 사유','Reason')}</legend>
   {reasons.map(r=><label key={r.id}><input type="radio" name={'report-'+jobId} value={r.id} checked={reason===r.id} onChange={()=>setReason(r.id)}/>{t(r.ko,r.en)}</label>)}
  </fieldset>
  <label>{t('자세한 내용(선택)','Details (optional)')}<textarea value={detail} maxLength={1900} disabled={busy||done} onChange={e=>setDetail(e.target.value)}/></label>
  <button type="button" disabled={busy||done} onClick={()=>void submit()}>{done?t('신고 접수됨','Report received'):t('신고하기','Submit report')}</button>
  {message&&<p role="status">{message}</p>}
 </details>;
}
