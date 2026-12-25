import {useEffect,useState} from 'react';
import {PrecisionEditAction} from './PrecisionEditAction';
import {keepEdit,listEdits,type KeptEdit} from './precision-kept';
import {watchPrecisionEditor} from './precision-return';
import {storageNamespace} from './beta-session';
import {useUiLanguage} from './ui-language';
import './precision-edits.css';

/** 사진을 골라 정밀 편집을 시작하고, 하던 편집은 사진을 다시 고르지 않고 이어서 연다. */
export function PrecisionEdits(){
 const {t}=useUiLanguage(),[edits,setEdits]=useState<KeptEdit[]>([]);
 useEffect(()=>{
  let live=true;const scope=storageNamespace();
  const load=()=>void listEdits(scope).then(rows=>{if(live&&scope===storageNamespace())setEdits(rows);}).catch(()=>{});
  load();
  const stop=watchPrecisionEditor(open=>{if(!open)load();});
  return()=>{live=false;stop();};
 },[]);
 // 고른 사진을 따로 남긴다. 남기지 못해도 편집은 그대로 열린다.
 const picked=(e:React.FormEvent)=>{const file=(e.target as HTMLInputElement).files?.[0];if(file)void keepEdit(file).catch(()=>{});};
 return <>
  <div className="project-import" data-precision-picker="" onChangeCapture={picked}><PrecisionEditAction label={t('사진·백업 불러와 정밀 편집','Open a photo or backup to edit')}/></div>
  {edits.length>0&&<ul className="precision-edits" data-precision-kept="" aria-label={t('하던 정밀 편집','Precision edits in progress')}>{edits.map(e=><li key={e.id}>
   <img src={e.image.data} alt=""/>
   <div><strong>{e.name.replace(/\.[^./]+$/,'')}</strong><small>{e.ordered?t('정밀 편집한 사진이에요. 결과를 열어 저장하세요.','You edited this photo. Open the result to save it.'):t('편집하던 사진이에요.','The photo you were editing.')}</small></div>
   <PrecisionEditAction label={e.ordered?t('결과 보기','View result'):t('이어서 편집','Continue editing')} getInput={()=>({asset:e.image,name:e.name})}/>
  </li>)}</ul>}
 </>;
}
