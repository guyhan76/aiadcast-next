import {useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useUiLanguage} from './ui-language';
import {campaignFieldExamples} from './campaign-field-examples';

const fields=[
  ['nameHint','input[id$="-name"]'],
  ['factsHint','textarea.campaign-description'],
  ['requestHint','textarea.campaign-request'],
] as const;
type HintTarget={key:typeof fields[number][0];label:HTMLLabelElement;id:string};

export function CampaignFieldHints({service}:{service:boolean}){
  const {language}=useUiLanguage();
  const copy=campaignFieldExamples[language][service?'service':'product'];
  const anchor=useRef<HTMLSpanElement>(null);
  const prefix=useId();
  const [targets,setTargets]=useState<HintTarget[]>([]);

  // Both creation forms own their inputs. Attach supplementary descriptions at
  // the shared guide slot without remounting a field or changing a draft value.
  useLayoutEffect(()=>{
    const section=anchor.current?.closest('section');
    const mounted:HintTarget[]=[];
    const cleanup:(()=>void)[]=[];
    for(const [key,selector] of fields){
      const input=section?.querySelector<HTMLInputElement|HTMLTextAreaElement>(selector);
      const label=input?.closest('label');
      if(!input||!label)continue;
      const id=prefix+'-'+key;
      const previous=input.getAttribute('aria-describedby');
      input.setAttribute('aria-describedby',[previous,id].filter(Boolean).join(' '));
      cleanup.push(()=>{
        const remaining=(input.getAttribute('aria-describedby')??'').split(/\s+/).filter(item=>item&&item!==id);
        if(remaining.length)input.setAttribute('aria-describedby',remaining.join(' '));
        else input.removeAttribute('aria-describedby');
      });
      mounted.push({key,label,id});
    }
    setTargets(mounted);
    return ()=>cleanup.forEach(remove=>remove());
  },[prefix]);
  return <><span ref={anchor} hidden/>{targets.map(({key,label,id})=>createPortal(
    <span className="campaign-field-hint" id={id} aria-hidden="true">{copy[key]}</span>,label,key
  ))}</>;
}
