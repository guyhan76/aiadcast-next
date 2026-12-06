import type {StoryPlan,StoryReferenceInput} from './story-carousel.ts';
import type {FooterField,Project} from './model.ts';
import {creativeSettings,carouselText} from './creative.ts';
import {findAdField} from './ad-fields.ts';
import {industryGroupFor,industryKindFor,industryLabel} from './industry.ts';

// New planning only. Historical generation requests and their fingerprints stay
// unchanged; new explicit actions also bind the final rendering contract.
// Includes JSON escaping (up to six characters per input unit) and business fields.
export const carouselBriefLimit = 48000;
export const carouselActionLimit = 400;

export function carouselPlanningBrief(project:Project){
  const profile=project.productProfile,settings=creativeSettings(project),copy=project.copy[project.locale];
  const selected=findAdField(profile.category,profile.industryDetail),group=industryGroupFor(profile.category);
  const businessField=(field:FooterField)=>{
    const value=copy[field]?.trim()??'';
    const display=!!value&&(project.footer?.[field]??true);
    // A hidden contact is not sent to the planner where it could become public
    // caption/body/scene text. The explicit flag also forbids screenshot fallback.
    return display?{display,value}:{display};
  };
  return {
    version:1,
    ...(settings.carouselPrompt!==undefined?{authorPrompt:settings.carouselPrompt}:{}),
    product:project.productName,
    objective:settings.directionId==='brand'?'auto':settings.directionId,
    advertiser:{
      kind:industryKindFor(profile.category),
      field:{id:selected?.field.id??group.id,label:selected?.field[project.locale]??group.label},
      industry:{category:profile.category,label:selected?.item[project.locale]??industryLabel(profile.category),detail:profile.industryDetail??''}
    },
    business:{company:businessField('company'),contact:businessField('contact'),email:businessField('email'),website:businessField('website')},
    questions:{introduction:carouselText(project,'description'),emphasis:carouselText(project,'request'),action:project.carouselAction??''},
    ...(settings.copyMode==='manual'&&(copy.title.trim()||copy.description.trim())?{approvedCopy:{title:copy.title,description:copy.description}}:{})
  };
}

export {preserveCarouselOffers} from './carousel-offers.ts';

export function allowsVenueAddress(brief:{authorPrompt?:unknown;approvedCopy?:unknown;questions?:object}){
  const directions=Object.values(brief.questions??{}).filter(value=>typeof value==='string').join('\n');
  return brief.authorPrompt===undefined&&!brief.approvedCopy&&
    !/(?:주소|위치\s*정보|모든\s*문구|텍스트|글씨)(?:를|는|은|도)?\s*(?:표시하지|넣지|제외|숨김|빼|없이|금지)|(?:omit|hide|exclude|no|without)\s+(?:the\s+)?(?:street\s+address|address|text|lettering)\b/iu.test(directions);
}
const venueLine=/^\s*(?:방문\s*주소|Visit\s+address)\s*[:：]\s*/iu;

// Carry a legible venue address from a matching source into the editable closing body.
// Remove the private transcription before the plan is shown, saved or sent for rendering.
export function reviewVenueAddress(draft:StoryPlan,inputs:readonly StoryReferenceInput[],brief:ReturnType<typeof carouselPlanningBrief>):StoryPlan {
  if(!draft.referenceRoles?.some(ref=>ref.summary.split(/\r?\n/).some(line=>venueLine.test(line))))return draft;
  const addresses=new Set<string>();
  const referenceRoles=draft.referenceRoles.map(ref=>{
    const lines=ref.summary.split(/\r?\n/);
    const visible=lines.filter(line=>!venueLine.test(line));
    if(visible.length===lines.length)return ref;
    if((ref.role==='subject'||ref.role==='mixed')&&inputs.some(input=>input.id===ref.referenceId&&input.purpose==='subject')){
      for(const line of lines.filter(line=>venueLine.test(line))){
        const street=line.replace(venueLine,'').trim().replace(/[ \t]+/g,' ')
          .replace(/^대한민국\s+(?=[가-힣])/u,'')
          .replace(/^([가-힣]+(?:시|도)\s+[가-힣]+(?:구|군|시))\s+\1\s+/u,'$1 ');
        if(street&&street.length<=100&&!/[@]|https?:|www\.|(?:\+82|0\d{1,2})[- )]\d{3,4}[- ]\d{4}/iu.test(street))addresses.add(street);
      }
    }
    return {...ref,summary:visible.join('\n').trim()||'Venue reference'};
  });
  const plan={...draft,referenceRoles};
  if(!allowsVenueAddress(brief)||addresses.size!==1)return plan;
  // A typed location takes precedence over a transcription from a photo.
  if(Object.values(brief.questions??{}).some(value=>/(?:주소|address)\s*[:：]/iu.test(value)))return plan;
  const [address]=addresses;
  const last=plan.cards[plan.cards.length-1],body=last.body??'';
  const compact=(value:string)=>value.normalize('NFC').replace(/\s+/gu,'');
  if(compact(last.caption+'\n'+body).includes(compact(address)))return plan;
  const combined=[address,body].filter(Boolean).join('\n');
  return combined.length<=140?{...plan,cards:[...plan.cards.slice(0,-1),{...last,body:combined}]}:plan;
}

const roomView=/(?:객실\s*(?:내부|전경|사진)|침구|침대|\bbedroom\b|\bguest\s*room\b|\bbeds?\b)/iu;
const lodging=/호텔|숙박|숙소|펜션|한옥스테이|\b(?:hotel|lodging|guesthouse|hostel)\b/iu;

// Match newly drafted room scenes to the photographed space before the user reviews them.
export function matchRoomPhotos(plan:StoryPlan,brief:ReturnType<typeof carouselPlanningBrief>,locale:string):StoryPlan{
  if(brief.authorPrompt!==undefined||plan.compositionPolicy==='fixed'||!lodging.test([brief.product,brief.advertiser.industry.detail].join(' ')))return plan;
  const refs=plan.referenceRoles??[];
  // Use the visual part of the source description. An article about bedrooms may show a sign.
  const rooms=refs.filter(ref=>ref.role==='subject'&&roomView.test(ref.summary.split(/\n|소개\s*문단|설명\s*문단|accompanying text/iu)[0])&&
    !/간판|입구|중정|외관|평면도|signage|entrance|courtyard|exterior|floor\s*plan/iu.test(ref.summary.split('\n')[0]));
  if(!rooms.length)return plan;
  const changed=plan.cards.map(card=>{
    if(card.protectedRegions?.length||!card.referenceIds?.length)return card;
    const comparison=/(?:객실마다|객실\s*(?:비교|종류)|compare\s+(?:the\s+)?rooms|room\s+(?:options|types))/iu.test(card.caption);
    const roomScene=/객실|침구|침대|bedroom|guest\s*room/iu.test(card.scene);
    if(!roomScene)return card;
    const current=card.referenceIds;
    const roomIds=rooms.filter(ref=>current.includes(ref.referenceId)).map(ref=>ref.referenceId);
    const other=current.filter(id=>!refs.some(ref=>ref.referenceId===id&&ref.role==='subject'));
    if(comparison&&rooms.length>=2&&roomIds.length<2){
      const pair=[...new Set([...roomIds,...rooms.map(ref=>ref.referenceId)])].slice(0,2);
      const note=locale==='ko'?'선택한 객실 사진 두 장을 나란히 배치하고 각 사진의 실제 구조를 보존한다.':'Place both selected room photos side by side and preserve the actual room layouts.';
      const scene=card.scene+' '+note;
      if(scene.length>360)return card;
      return {...card,referenceIds:[...pair,...other],scene,composition:'comparison' as const};
    }
    if(!roomIds.length&&!other.length&&rooms.length===1)return {...card,referenceIds:[rooms[0].referenceId]};
    if(!roomIds.length&&!other.length&&rooms.length>1){
      const used=new Set(plan.cards.filter(item=>item!==card).flatMap(item=>item.referenceIds??[]));
      const candidate=rooms.filter(ref=>!used.has(ref.referenceId));
      if(candidate.length===1)return {...card,referenceIds:[candidate[0].referenceId]};
    }
    return card;
  });
  return changed.some((card,i)=>card!==plan.cards[i])?{...plan,cards:changed}:plan;
}

/** Give a title-and-photo-only campaign a practical ending when its purpose is unambiguous. */
export function reviewIndustryClosing(plan:StoryPlan,brief:ReturnType<typeof carouselPlanningBrief>,locale:string):StoryPlan {
  const last=plan.cards.at(-1);
  if(last?.purpose!=='closing'||plan.compositionPolicy==='fixed'||brief.authorPrompt!==undefined||
    brief.approvedCopy||brief.objective!=='auto'||Object.values(brief.questions).some(value=>value.trim()))return plan;
  if(/홍보|브랜딩|인지도|소개|문구|금지|없이|제외|생략|CTA|awareness|brand story|without|omit|no text/iu.test(brief.product))return plan;
  const {field,industry}=brief.advertiser;
  let action;
  if(field.id==='travel' && industry.category==='lodging'){
    action=locale==='ko'?'머물 날짜를 확인해 보세요':'Check dates for your stay';
  }else if(field.id==='recruitment' && industry.category==='corporate'){
    action=locale==='ko'?'모집 조건을 확인해 보세요':'Check the role requirements';
  }
  if(!action)return plan;
  return {...plan,cards:[...plan.cards.slice(0,-1),{...last,purpose:'cta',caption:action}]};
}

// Private candidate headlines are consumed once, before the editable plan is shown.
export function resolveCarouselCopy(draft:StoryPlan,brief:ReturnType<typeof carouselPlanningBrief>,locale:string):StoryPlan{
  const {copyChoice,...plan}=draft;
  if(!copyChoice)return draft;
  if(brief.approvedCopy||brief.authorPrompt!==undefined)return plan;
  const cards=plan.cards.map(card=>({...card}));
  const lead=copyChoice[copyChoice.lead].trim();
  const alternate=copyChoice[copyChoice.lead==='signature'?'benefit':'signature'].trim();
  const artNote=/(?:바로|크게|한눈에)\s*보이게(?:[.!?]|$)|(?:포인트|장점|디테일)(?:을|를)\s*강조한다|\b(?:make (?:it|the product) stand out|show the product clearly)\b/iu;
  const normal=(text:string)=>text.normalize('NFC').replace(/[\s.!?,，。]+/gu,'').toLowerCase();
  const repeated=(text:string)=>cards.slice(1).some(card=>normal(card.caption)===normal(text));
  const switchLead=artNote.test(lead)||repeated(lead);
  let opening=switchLead&&!artNote.test(alternate)&&!repeated(alternate)?alternate:lead;
  // If the selected headline ends with an empty invitation, give its second
  // clause to a factual, compact feature the advertiser actually supplied.
  if(draft.photoTheme&&/(?:,|，)\s*(?:먼저|지금)\s*(?:보세요|확인하세요)[.!]?$/u.test(opening)){
    const detail=brief.questions.introduction.split(/[,.!?。]\s+|[\r\n]+/u).map(s=>s.trim().replace(/[.!?。]$/u,''))
      .find(s=>s.length<=22&&/[가-힣].*\d+(?:[.,]\d+)?\s*(?:%|mm|cm|mL|ml|kg|g)$/u.test(s));
    if(detail)opening=opening.replace(/[,，].*$/u,', '+detail);
  }
  cards[0].caption=opening;
  if(draft.photoTheme&&opening!==lead){
    const feature=opening.split(', ').at(-1);
    if(feature&&feature!==opening&&cards[0].body?.includes(', '+feature+'.')){
      cards[0].body=cards[0].body.replace(', '+feature+'.','.');
    }
  }
  const last=cards[cards.length-1];
  let goal=copyChoice.goal;
  const instructions=[brief.product,...Object.values(brief.questions)].join('\n');
  const forbid=/(?:CTA|행동\s*유도|구매\s*유도|버튼|모든\s*문구|텍스트|글씨)(?:을|를|는|은|도)?\s*(?:없이|제외|금지|생략|빼|넣지|표시하지)|(?:no|omit|without|exclude)\s+(?:any\s+)?(?:cta|call to action|text|lettering)|(?:브랜드\s*인지도|brand awareness)\s*(?:전용|만|only)/iu.test(instructions);
  const brandOnly=/브랜드\s*(?:인지도|스토리)|브랜딩|awareness|brand story/iu.test(instructions);
  const retail=brief.advertiser?.kind==='product'&&/(?:[₩$]\s*\d|\d[\d,.]*\s*원)/u.test(instructions);
  if(goal==='awareness'&&retail&&brief.objective!=='trust'&&!brandOnly&&!brief.questions.action.trim())goal='buy';
  if(forbid||goal==='awareness'){
    if(last.purpose==='cta'){
      last.purpose='closing';
      if(last.caption.trim()===copyChoice.invitation.trim()||forbid)last.caption=brief.product.trim().slice(0,60)||cards[0].caption;
    }
    return {...plan,cards};
  }
  const actions={
    buy:['구매하기','Shop this product',/구매|주문|구입|\b(?:buy|shop|order)\b/iu],
    consult:['상담 신청하기','Request a consultation',/상담|문의|견적|\b(?:consultation|enquire|inquire|quote|contact)\b/iu],
    donate:['후원하기','Donate',/후원|기부|\b(?:donate|donation|give|support)\b/iu],
    book:['예약하기','Book a visit',/예약|날짜|\b(?:book|reserve|dates)\b/iu],
    apply:['지원하기','Apply',/지원|신청|\bapply\b/iu]
  } as const;
  const invitation=copyChoice.invitation.trim();
  const action=goal==='other'?undefined:actions[goal];
  const soldOut=/(?:품절|재고\s*(?:소진|없음)|\bsold out\b|\bout of stock\b)/iu;
  const confirmStock=/(?:다시\s*(?:구매|주문)\s*가능|재입고\s*(?:완료|되었습니다)|재고\s*있음|\bback in stock\b)/iu;
  const unavailable=draft.photoTheme&&goal==='buy'&&!confirmStock.test(instructions)&&(
    soldOut.test(instructions)||draft.referenceRoles?.some(ref=>['subject','mixed'].includes(ref.role)&&soldOut.test(ref.summary)));
  const caption=unavailable?(locale==='ko'?'제품 자세히 보기':'View product details'):action&&(!action[2].test(invitation)||!/(?:하기|보기|하세요|보세요|주세요|해요|신청|예약|문의|\b(?:buy|shop|order|request|enquire|inquire|get|contact|donate|give|support|book|reserve|check|apply|choose|explore|schedule)\b)/iu.test(invitation))
    ?action[locale==='ko'?0:1]:invitation;
  if(!caption)return {...plan,cards};
  last.purpose='cta';
  last.caption=caption;
  if(draft.photoTheme&&last.body?.startsWith(brief.product)&&/^(?:[을를]\s*)?(?:지금|자세히)\s*확인(?:하세요|해\s*보세요)[.!]?$/u.test(last.body.slice(brief.product.length))){
    last.body=brief.product;
  }
  if(last.body)last.body=last.body.split('\n').filter(line=>line.trim()!==caption).join('\n');
  return {...plan,cards};
}
