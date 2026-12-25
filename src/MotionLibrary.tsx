import {useEffect,useState} from 'react';
import {ChevronRight,Clapperboard,Trash2} from 'lucide-react';
import {storageNamespace} from './beta-session';
import {adoptMotions,deleteMotion,listMotions,motionHash,type MotionCard} from './motion-library';
import {ServerResults} from './ServerResults';
import {forgetServerResult} from './server-results';
import {KEPT_RESULT_DAYS} from './kept-days.mjs';
import {useUiLanguage} from './ui-language';

/** 만든 모션 광고 목록. 누르면 만들던 화면(글자 고치기·저장·공유)이 그대로 열린다. */
export function MotionLibrary({onLoaded}:{onLoaded:(cards:MotionCard[])=>void}){
 const {language,t}=useUiLanguage(),[scope]=useState(storageNamespace),[cards,setCards]=useState<MotionCard[]>(),[failed,setFailed]=useState(false);
 useEffect(()=>{
  let live=true;
  void adoptMotions(scope).catch(()=>{}).then(()=>listMotions(scope)).then(rows=>{if(live&&storageNamespace()===scope){setCards(rows);onLoaded(rows);}}).catch(()=>{if(live)setFailed(true);});
  return()=>{live=false;};
 },[scope,onLoaded]);
 async function remove(card:MotionCard){
  if(storageNamespace()!==scope||!window.confirm(t('이 모션 광고를 지울까요? 지우면 되돌릴 수 없어요.','Delete this motion ad? This cannot be undone.')))return;
  try{await deleteMotion(card);void forgetServerResult(card.id);const rows=await listMotions(scope);setCards(rows);onLoaded(rows);setFailed(false);}catch{setFailed(true);}
 }
 const label={working:t('제작 중 · 눌러서 이어 하기','In progress · tap to continue'),image:t('이미지 완성','Image ready'),video:t('영상 완성','Video ready')};
 return <>
  {failed&&<p role="alert">{t('이 휴대폰에 보관한 모션 광고를 읽지 못했어요.','Could not read motion ads kept on this device.')}</p>}
  {!!cards?.length&&<><ul className="motion-cards" aria-label={t('내 모션 광고','My motion ads')}>{cards.map(card=><li key={card.id}>
   <a href={motionHash(card)}>{card.thumb?<img src={card.thumb} alt=""/>:<span className="motion-card-blank"><Clapperboard size={24} aria-hidden="true"/></span>}
    <span><strong>{card.name||t('이름 없는 광고','Untitled ad')}</strong><em>{label[card.state]}</em><small>{new Date(card.updatedAt).toLocaleString(language==='ko'?'ko-KR':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small></span><ChevronRight size={20} aria-hidden="true"/></a>
   <button type="button" aria-label={t((card.name||'광고')+' 지우기','Delete '+(card.name||'ad'))} onClick={()=>void remove(card)}><Trash2 size={18}/></button>
  </li>)}</ul>
  <p className="motion-kept-note">{t('열어서 휴대폰에 저장해 두세요. 앱을 지우면 이 목록은 사라지고, 서버에는 완성본을 '+KEPT_RESULT_DAYS+'일만 보관해요.','Open and save the ads you need. This list goes away with the app, and the server keeps finished ads for '+KEPT_RESULT_DAYS+' days only.')}</p></>}
  {cards&&<ServerResults kind="motion" onDevice={cards.map(c=>c.id)}/>}
 </>;
}
