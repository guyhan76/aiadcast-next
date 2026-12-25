import {useRef,useState} from 'react';
import {apiRequest} from './generation-client';
import {betaSession} from './beta-session';
import {offlineDemo} from './demo-mode';
import {useUiLanguage} from './ui-language';
import './ai-content-report.css';

const reasons=[
 ['부적절한 내용','Inappropriate content'],
 ['사칭·기만','Impersonation or deception'],
 ['혐오·폭력','Hate or violence'],
 ['기타','Other']
] as const;
type Props={area?:'상세페이지'|'캐러셀'|'광고 이미지'|'원페이지 모션';reference?:string;count?:number};

// Use the authenticated support inbox, which is also available on older app installs.
// An AI safety report never requests an order lookup, credit adjustment or refund.
export function AiContentReport(props:Props){
 const session=betaSession();
 if(!session||offlineDemo())return null;
 return <ReportForm key={[session.user.id,props.area,props.reference,props.count].join('/')} {...props}/>;
}
function ReportForm({area,reference,count}:Props){
 const {t}=useUiLanguage();
 const [reason,setReason]=useState(0),[note,setNote]=useState(''),[part,setPart]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[receipt,setReceipt]=useState('');
 const pending=useRef(false),attempt=useRef<{description:string;requestId:string}|null>(null);
 // Avoid including private URLs, image data, draft copy, names or session parameters.
 const refId=reference&&/^[a-zA-Z0-9_-]{1,128}$/.test(reference)?reference:'';
 const unit=area==='상세페이지'?['섹션','Section']:['카드','Card'];
 const needsDetail=!refId||reason===reasons.length-1;
 async function submit(){
  if(pending.current||receipt||(needsDetail&&!note.trim()))return;
  pending.current=true;setBusy(true);setError(false);
  try{
   const description=['[AI 결과 신고]',area,refId,part&&(unit[0]+' '+part),reasons[reason][0],note.trim()].filter(Boolean).join(' · ');
   if(attempt.current?.description!==description)attempt.current={description,requestId:crypto.randomUUID()};
   const result=await apiRequest<{caseId:string}>('/api/membership/records/cases',{category:'complaint',...attempt.current});
   if(typeof result?.caseId!=='string'||!result.caseId.trim())throw Error('MISSING_RECEIPT');
   setReceipt(result.caseId);
  }catch{setError(true);}
  finally{pending.current=false;setBusy(false);}
 }
 return <details className="ai-safety-report">
  <summary>{t('AI 결과 신고','Report AI content')}</summary>
  {receipt?<p role="status">{t('접수 완료 · 접수번호','Report received · Reference')} <strong>{receipt}</strong></p>:
   <div className="ai-safety-fields">
    {count&&count>1?<label>{t('신고 대상','Item')}<select value={part} disabled={busy} onChange={e=>setPart(e.target.value)}>
     <option value="">{t('전체','All')}</option>
     {Array.from({length:Math.min(count,14)},(_,i)=><option key={i} value={i+1}>{t(unit[0],unit[1])} {i+1}</option>)}
    </select></label>:null}
    <label>{t('신고 사유','Reason')}<select value={reason} disabled={busy} onChange={e=>setReason(Number(e.target.value))}>
     {reasons.map(([ko,en],i)=><option key={ko} value={i}>{t(ko,en)}</option>)}
    </select></label>
    <label>{needsDetail?t('신고할 결과와 내용','Content and description'):t('자세한 내용 (선택)','Details (optional)')}
     <textarea value={note} maxLength={500} rows={3} disabled={busy} onChange={e=>setNote(e.target.value)}
      placeholder={t('문제가 된 장면이나 문구를 적어 주세요. 개인정보는 제외해 주세요.','Describe the scene or text. Omit personal information.')}/>
    </label>
    <button type="button" disabled={busy||(needsDetail&&!note.trim())} onClick={()=>void submit()}>
     {busy?t('접수 중…','Sending…'):t('신고하기','Submit report')}</button>
    {error&&<p role="alert">{t('접수를 확인할 수 없습니다. 다시 시도해 주세요.','Report unconfirmed. Please retry.')}</p>}
   </div>}
 </details>;
}
