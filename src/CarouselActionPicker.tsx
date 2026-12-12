import {useState} from 'react';
import {useUiLanguage} from './ui-language';
import {carouselActionKinds,carouselActionLabels,carouselActionPreset,carouselActionSelection} from './carousel-action-presets';

/** Four one-tap closing actions; the sentence field appears only when the customer wants their own words. */
export function CarouselActionPicker({id,label,value,locale,placeholder,onChange}:{id:string;label:string;value:string;locale:'ko'|'en';placeholder:string;onChange:(text:string)=>void}){
  const {t}=useUiLanguage();
  const selected=carouselActionSelection(value,locale);
  const [writing,setWriting]=useState(()=>!!value.trim()&&!selected);
  return <div className="carousel-action-picker">
    <div className="carousel-action-chips" role="group" aria-label={t('마지막 행동 빠른 선택','Quick closing actions')}>
      {carouselActionKinds.map(kind=><button type="button" key={kind} aria-pressed={selected===kind} onClick={()=>{setWriting(false);onChange(selected===kind?'':carouselActionPreset(kind,locale));}}>{t(...carouselActionLabels[kind])}</button>)}
    </div>
    {writing||(value.trim()&&!selected)
      ?<textarea id={id} aria-label={label} className="campaign-request" rows={2} maxLength={400} value={value} placeholder={placeholder} autoFocus={writing&&!value} onChange={e=>onChange(e.target.value)}/>
      :<button type="button" className="carousel-action-write" onClick={()=>{setWriting(true);if(selected)onChange('');}}>{t('직접 쓰기','Write my own')}</button>}
  </div>;
}
