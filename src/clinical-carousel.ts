import type {StoryPlan} from './story-carousel.ts';

// Use this contract only for an explicitly ordered clinical series, one actual
// reference sheet per procedure between the opening and closing cards.
type ClinicalRequest={planVersion?:number;count?:number|'auto';brief:string;references?:readonly {id:string;purpose:string}[]};

export function clinicalSeriesSources(request:ClinicalRequest):string[]{
  const refs=request.references;
  if(request.planVersion!==3||!Array.isArray(refs)||refs.length<2||
     request.count!==refs.length+2||refs.some(ref=>ref.purpose!=='subject'))return [];
  let brief;
  try{brief=JSON.parse(request.brief);}catch{return [];}
  if(brief?.advertiser?.kind!=='service')return [];
  const notes=[brief.questions?.introduction,brief.questions?.emphasis,brief.authorPrompt].filter(value=>typeof value==='string').join('\n');
  const context=[brief.product,brief.advertiser.industry?.detail,brief.advertiser.industry?.label,notes].join('\n');
  if(!/시술|성형|리프팅|수술|피부과|clinic|procedure|surgery|treatment/iu.test(context)||
    !/전\s*(?:[·ㆍ/]|과|와)?\s*후\s*(?:비교|사진|이미지|컷)|비포.{0,8}애프터|before.{0,12}after/iu.test(notes))return [];
  if(/(?:전후\s*(?:비교\s*)?(?:사진|이미지)|before.{0,8}after(?:\s+photos?)?)\s*(?:을|를|은|는)?\s*(?:제외|없이|빼|사용하지|넣지)|(?:omit|exclude|without|no)\s+(?:the\s+)?before.{0,8}after/iu.test(notes))return [];
  const ordered=/(?:첨부|파일|사진|이미지|자료|시술|번호|0?1\s*[~–—-]\s*0?\d+)[^\n.!?]{0,35}(?:순서대로|번호순|순서로)|(?:upload|attachment|file|image|numbered|procedure)\s+order|in\s+(?:the\s+)?order\s+(?:provided|uploaded|attached|listed)/iu.test(notes);
  return ordered?refs.map(ref=>ref.id):[];
}

const arrowLabel='[clinical arrows] ';
export function clinicalArrowGuide(summary:unknown):string|undefined{
  if(typeof summary!=='string'||!summary.startsWith(arrowLabel))return;
  const guide=summary.slice(arrowLabel.length).split('\n')[0].trim();
  return guide==='none'?'':guide;
}

export function validClinicalSeries(plan:StoryPlan,ids:readonly string[]){
  if(!ids.length)return true;
  if(plan.cards.length!==ids.length+2)return false;
  return ids.every((id,i)=>{
    const card=plan.cards[i+1],roles=plan.referenceRoles;
    const ref=roles?.find(entry=>entry.referenceId===id);
    const pair=card.protectedRegions?.filter(region=>region.kind==='before-after');
    return (ref?.role==='mixed'||ref?.role==='before-after')&&clinicalArrowGuide(ref.summary)!==undefined&&
      card.referenceIds?.length===1&&card.referenceIds[0]===id&&pair?.length===1&&pair[0].referenceId===id;
  });
}
