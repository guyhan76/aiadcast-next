import {useId,useLayoutEffect,useRef} from 'react';
import {useUiLanguage} from './ui-language';
import {campaignFieldExamples} from './campaign-field-examples';

const fields=[
  ['nameHint','input[id$="-name"]'],
  ['factsHint','textarea.campaign-description'],
  ['requestHint','textarea.campaign-request'],
] as const;

export function CampaignFieldHints({service}:{service:boolean}){
  const {language}=useUiLanguage();
  const copy=campaignFieldExamples[language][service?'service':'product'];
  const anchor=useRef<HTMLParagraphElement>(null);
  const prefix=useId();

  // Supplement each native label without changing the control or its draft value.
  useLayoutEffect(()=>{
    const section=anchor.current?.closest('section');
    const cleanup:(()=>void)[]=[];
    for(const [key,selector] of fields){
      const input=section?.querySelector<HTMLInputElement|HTMLTextAreaElement>(selector);
      if(!input)continue;
      const id=prefix+'-'+key;
      input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),id].filter(Boolean).join(' '));
      cleanup.push(()=>{
        const remaining=(input.getAttribute('aria-describedby')??'').split(/\s+/).filter(item=>item&&item!==id);
        if(remaining.length)input.setAttribute('aria-describedby',remaining.join(' '));
        else input.removeAttribute('aria-describedby');
      });
    }
    return ()=>cleanup.forEach(remove=>remove());
  },[prefix]);
  return <>{fields.map(([key],index)=><p key={key} ref={index===0?anchor:undefined}
    className="campaign-field-hint" data-field-hint={key} id={prefix+'-'+key}>{copy[key]}</p>)}</>;
}
