import {useEffect,useState} from 'react';
import {providerFailureMessage} from './provider-failure-message';
import {apiRequest} from './generation-client';
import {useUiLanguage} from './ui-language';

type Issue={position:number;reason:'unreadable'|'contact'|'headline'|'production'|'price'|'delivery'|'list'};
type Summary={id:string;jobs:{state:string;errorCode?:string|null}[];review?:{copyIssues?:Issue[]}|null};
export function CarouselCopyReview({batchId}:{batchId:string}){
  const {t,language}=useUiLanguage();
  const [holds,setHolds]=useState<{position:number;code:string}[]>([]);
  const [issues,setIssues]=useState<Issue[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function check(){
      try{
        const data=await apiRequest<Summary>('/api/ad-batches/'+batchId,undefined,controller.signal);
        if(controller.signal.aborted||data.id!==batchId)return;
        setIssues(data.review?.copyIssues??[]);
        setHolds(data.jobs.flatMap((job,index)=>job.errorCode?.startsWith('MOTION_')?[{position:index+1,code:job.errorCode}]:[]));
        if(data.jobs.length&&data.jobs.every(job=>job.state!=='running'))return;
      }catch{if(controller.signal.aborted)return;}
      timer=setTimeout(()=>void check(),12000);
    }
    void check();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[batchId]);
  if(!issues.length&&!holds.length)return null;
  const labels={production:t('제작 지시 문구','production notes'),contact:t('연락처','contact details'),price:t('가격','price'),delivery:t('배송 문구','delivery terms'),headline:t('제목','headline'),list:t('서비스 목록','service list'),unreadable:t('문구 판독','text recognition')};
  return <>{holds.map(hold=><p key={hold.position} role="status" className="carousel-plan-hint">{t(hold.position+'번','Card '+hold.position)} · {providerFailureMessage(hold.code,language)}</p>)}{issues.length>0&&<p role="status" className="carousel-plan-hint">{t('저장 전에 확인해주세요.','Check before saving.')} {issues.map(issue=>t(issue.position+'번 · '+labels[issue.reason],'Card '+issue.position+' · '+labels[issue.reason])).join(', ')}</p>}</>;
}
