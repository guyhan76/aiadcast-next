import {useId,useState} from 'react';
import {carouselTextLimits,type CarouselTextField} from './carousel-input';
import {useUiLanguage} from './ui-language';

export function CarouselTextInput({field,label,id,rows,value,placeholder,onChange}:{
  field:CarouselTextField;label:string;id?:string;rows:number;value:string;placeholder:string;onChange:(text:string)=>void;
}){
  const {t}=useUiLanguage(),inputId=useId(),errorId=inputId+'-limit';
  const [excess,setExcess]=useState<string|null>(null);
  const limit=carouselTextLimits[field],shown=excess??value;
  function message(length:number){
    return t(`최대 ${limit.toLocaleString('ko-KR')}자까지 입력할 수 있어요. ${(length-limit).toLocaleString('ko-KR')}자를 줄여주세요.`,
      `Maximum ${limit.toLocaleString('en-US')} characters. Remove ${(length-limit).toLocaleString('en-US')} characters.`);
  }
  return <div className="field">
    <label htmlFor={id??inputId}>{label}</label>
    <textarea id={id??inputId} className={field==='description'?'campaign-description':'campaign-request'} rows={rows}
      value={shown} placeholder={placeholder} aria-invalid={excess!==null||undefined} aria-errormessage={excess!==null?errorId:undefined}
      onChange={event=>{
        const input=event.currentTarget,text=input.value,over=text.length>limit;
        input.setCustomValidity(over?message(text.length):'');
        // Keep the entire paste or IME edit available for correction. Invalid values
        // stay outside the validated project and native form submission is blocked.
        setExcess(over?text:null);
        if(!over)onChange(text);
      }}/>
    {excess!==null&&<small id={errorId} className="campaign-length-error" role="alert">{message(shown.length)}</small>}
  </div>;
}
