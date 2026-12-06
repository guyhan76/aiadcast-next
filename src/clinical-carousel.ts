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

// Only send recognized procedure terms, never a patient's name or the filename.
const knownProcedures=['미니리프팅','투웨이리프팅','미니윤곽술','퀵거상','안면거상','인중축소술'];
export function procedureLabels(assets:readonly {name?:string;sha256:string}[]){
  return Object.fromEntries(assets.flatMap(asset=>{
    const name=(asset.name??'').normalize('NFKC').replace(/[\s_-]/gu,'');
    const matches=knownProcedures.filter(term=>name.includes(term));
    return matches.length===1?[[asset.sha256,matches[0]]]:[];
  }));
}

export function automaticClinicalSeries(request:ClinicalRequest){
  if(request.planVersion!==3)return;
  let brief;
  try{brief=JSON.parse(request.brief);}catch{return;}
  if(brief?.advertiser?.kind!=='service'||brief.authorPrompt!==undefined||brief.approvedCopy)return;
  const notes=[brief.product,...Object.values(brief.questions??{})].filter(v=>typeof v==='string').join('\n');
  if(!/시술|성형|리프팅|피부과|procedure|plastic surgery|clinic/iu.test(notes+' '+brief.advertiser.industry?.detail))return;
  // A custom sequence, selected subset or omitted comparison is the advertiser's choice.
  if(/제외|말고|생략|빼고|넣지|사용하지|표시하지|(?:전후|비교|표지|마무리|마지막|CTA)[^\n.!?]{0,15}(?:없이|금지)|묶어|묶어서|한\s*장에|골라|선택해서|일부만|만\s*(?:소개|설명|사용|다뤄|다루|보여|넣)|(?:omit|exclude|without|only use|group together|per card|no cover|no CTA)/iu.test(notes))return;
  const sources=(request.references??[]).filter(ref=>ref.purpose==='subject').map(ref=>ref.id);
  if(sources.length<2||sources.length>8||request.count!=='auto'&&request.count!==sources.length+2)return;
  const labels=new Map<string,string>();
  for(const id of sources){
    const label=brief.sourceProcedureLabels?.[id];
    if(knownProcedures.includes(label))labels.set(id,label);
  }
  const namedSeries=labels.size===sources.length&&new Set(labels.values()).size===sources.length&&
    /전\s*(?:[·ㆍ/]|과|와)?\s*후\s*(?:비교|사진|이미지|컷)|비포.{0,8}애프터|before.{0,12}after/iu.test(notes);
  return {sources,labels,namedSeries};
}

export function validAutomaticClinicalSeries(plan:StoryPlan,series:ReturnType<typeof automaticClinicalSeries>,locale:string){
  if(!series)return true;
  const roles=new Map(plan.referenceRoles?.map(ref=>[ref.referenceId,ref]));
  const procedures=series.sources.map(id=>{
    const ref=roles.get(id);
    if(!ref||!['mixed','before-after'].includes(ref.role))return '';
    return ref.summary.split('\n').find(line=>line.startsWith('[procedure] '))?.slice(12).trim()??'';
  });
  // Without confirmed, distinct procedure sheets the regular flexible storyboard applies.
  if(!series.namedSeries&&(new Set(series.labels.values()).size<series.labels.size||
    !procedures.every(Boolean)||new Set(procedures).size!==procedures.length))return true;
  if([plan.cards[0],plan.cards.at(-1)].some(card=>card?.protectedRegions?.some(region=>region.kind==='before-after')))return false;
  const middle=plan.cards.slice(1,-1);
  const ids=middle.map(card=>card.protectedRegions?.find(region=>region.kind==='before-after')?.referenceId??'');
  if(ids.length!==series.sources.length||new Set(ids).size!==ids.length||!ids.every(id=>series.sources.includes(id))||
    !validClinicalSeries(plan,ids))return false;
  // An explicitly named sheet must not illustrate a different procedure.
  return locale!=='ko'||middle.every((card,i)=>{
    const name=series.labels.get(ids[i])||procedures[series.sources.indexOf(ids[i])];
    const compact=(value:string)=>value.normalize('NFKC').replace(/\s+/gu,'');
    const label=compact(name),headline=compact(card.caption);
    const titleTerms=[...new Set([...series.labels.values(),...procedures].filter(Boolean).map(compact))].filter(term=>headline.includes(term));
    return (!titleTerms.length||titleTerms.includes(label))&&compact([card.caption,card.body,card.scene].join(' ')).includes(label);
  });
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
