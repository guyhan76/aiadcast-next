import {useEffect,useState} from 'react';
import {apiRequest} from './generation-client';
import {useUiLanguage} from './ui-language';

type Issue={position:number;reason:'unreadable'|'contact'|'headline'|'price'|'list'};
type Summary={id:string;jobs:{state:string}[];review?:{copyIssues?:Issue[]}|null};
export function CarouselCopyReview({batchId}:{batchId:string}){
  const {t}=useUiLanguage();
  const [issues,setIssues]=useState<Issue[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function check(){
      try{
        const data=await apiRequest<Summary>('/api/ad-batches/'+batchId,undefined,controller.signal);
        if(controller.signal.aborted||data.id!==batchId)return;
        setIssues(data.review?.copyIssues??[]);
        if(data.jobs.length&&data.jobs.every(job=>job.state!=='running'))return;
      }catch{if(controller.signal.aborted)return;}
      timer=setTimeout(()=>void check(),12000);
    }
    void check();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[batchId]);
  if(!issues.length)return null;
  const labels={contact:t('연락처','contact details'),price:t('가격','price'),headline:t('제목','headline'),list:t('서비스 목록','service list'),unreadable:t('문구 판독','text recognition')};
  return <p role="status" className="carousel-plan-hint">{t('저장 전에 확인해주세요.','Check before saving.')} {issues.map(issue=>t(issue.position+'번 · '+labels[issue.reason],'Card '+issue.position+' · '+labels[issue.reason])).join(', ')}</p>;
}
