import {validCarouselRect} from '../src/carousel-evidence-layout.ts';

// Use this contract only for an explicitly ordered clinical series, one actual
// reference sheet per procedure between the opening and closing cards.
export function clinicalSeriesSources(request){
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
export function clinicalArrowGuide(summary){
  return typeof summary==='string'&&summary.startsWith(arrowLabel)?summary.slice(arrowLabel.length).split('\n')[0]:undefined;
}

export function addClinicalPanelSchema(payload,ids,crop){
  if(!ids.length)return;
  const schema=payload.response_format.json_schema.schema;
  const keys=ids.map((_,i)=>'source'+(i+1));
  schema.$defs={...schema.$defs,clinicalPanel:{type:'object',additionalProperties:false,required:['pair','arrows'],properties:{
    pair:{anyOf:[{type:'null'},crop]},arrows:{type:'string',maxLength:115}
  }}};
  schema.required.push('clinicalPanels');
  schema.properties.clinicalPanels={type:'object',additionalProperties:false,required:keys,
    properties:Object.fromEntries(keys.map(key=>[key,{$ref:'#/$defs/clinicalPanel'}]))};
  payload.max_completion_tokens+=180*ids.length;
  payload.messages[0].content+='\nORDERED CLINICAL SERIES: '+ids.map((id,i)=>keys[i]+' = '+id+' = card '+(i+2)).join(', ')+
    '. Reserve first and last for the requested opening and closing. For each middle card write the matching procedure name, scene and public copy from its assigned sheet; use only its reference ID. Inspect each full sheet independently. In clinicalPanels report the original comparison rectangle including BOTH photographs, the entire Before/After captions and timing row, with a small margin on all sides. For an already isolated pair use the full image. Exclude the separate advertising model and instruction headings. If an actual pair cannot be identified use null. Never infer or swap source photos. In arrows transcribe only visible graphic geometry: number of marks, anatomical region, starting and ending landmarks, orientation, and whether it is a measurement rather than a lifting arrow. Leave empty when absent or illegible. Do not infer marks from a procedure name. The app binds these source observations to the appropriate card. Respect the requested model, age range and framing. An illustrative advertising model must be distinct from the unretouched comparison photos.';
}

// Materialize the inspected source pixels in the normal editable storyboard.
// Missing comparisons or conflicting card assignments have no safe substitute.
export function bindClinicalPanels(proposal,ids){
  if(!ids.length)return proposal;
  const panels=proposal?.clinicalPanels;
  if(!panels||Object.keys(panels).length!==ids.length||proposal.cards?.length!==ids.length+2||!Array.isArray(proposal.referenceRoles)||
     proposal.referenceRoles.some(ref=>!ref||typeof ref.summary!=='string'))return null;
  const cards=[...proposal.cards],roles=new Map(proposal.referenceRoles.map(ref=>[ref?.referenceId,ref]));
  for(const [i,id] of ids.entries()){
    const panel=panels['source'+(i+1)],card=cards[i+1],ref=roles.get(id);
    if(!panel||!validCarouselRect(panel.pair)||typeof panel.arrows!=='string'||panel.arrows.length>115||
       !['mixed','before-after'].includes(ref?.role)||!Array.isArray(card?.referenceIds)||
       card.referenceIds.some(selected=>selected!==id)||!Array.isArray(card.protectedRegions)||
       card.protectedRegions.some(region=>region?.referenceId!==id))return null;
    const mark=panel.arrows.trim().replace(/\s+/gu,' ');
    const summary=(arrowLabel+mark+'\n'+(ref.summary??'')).slice(0,180).trimEnd();
    roles.set(id,{...ref,summary});
    cards[i+1]={...card,referenceIds:[id],protectedRegions:[
      ...card.protectedRegions.filter(region=>region.kind!=='before-after'),
      {referenceId:id,kind:'before-after',crop:panel.pair}
    ]};
  }
  const {clinicalPanels,...plan}=proposal;
  return {...plan,cards,referenceRoles:proposal.referenceRoles.map(ref=>roles.get(ref.referenceId))};
}
