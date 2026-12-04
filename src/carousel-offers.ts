import type {StoryPlan} from './story-carousel.ts';

const phone = /(?:^|[^\d])(?:0\d{1,2}[- ]\d{3,4}[- ]\d{4}|1[568]\d{2}[- ]\d{4})(?!\d)/;
const price = /(?:\d[\d,.]*\s*(?:만|천)?\s*원|₩\s*\d)/;
const benefit = /무료\s*(?:상담|견적|배송|체험|설치)|(?:상담|견적|배송|체험|설치)\s*무료/;
const exclusions = /제외|제거|삭제|금지|없이|빼|빼고|생략|없는|없게|미표[기시]|미노출|가려|비공개|안\s*(?:보이|넣|나오)|숨[기겨김]|말아|마세요|않|노출하지|쓰지|넣지|만\s*(?:표시|사용|노출|적어|넣)|제한|표기\s*[x×]|(?:only|without|omit|exclude|hide|do not|don't|no)\b/i;
const delivery = /^(?:(?:배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*)?(?:당일\s*(?:로켓\s*)?(?:배송|출고|발송)|로켓\s*배송|익일\s*(?:배송|출고|발송)|무료\s*배송))$/;
const planningNarration = /(?:상담\s*(?:포인트|흐름)|(?:고객에게|상황에)\s*맞춘\s*안내\s*카드|(?:혜택|서비스|특징|문구)(?:을|를)\s*(?:간단히|직관적으로|효과적으로)?\s*(?:전달한다|보여준다|강조한다))/;
export function offerLine(line:string){
  if(!line||line.length>48||exclusions.test(line)||/(?:주세요|해줘|넣어|기재해|표시해|보여준다|전달한다|예시|예를 들어)/.test(line))return false;
  if(phone.test(line))return /^(?:(?:상담\s*전화|예약\s*문의|상담\s*문의|전화\s*문의|문의\s*전화|고객센터|대표\s*번호|예약|문의|연락처|전화번호|전화)\s*[:：]?\s*)?(?:0\d{1,2}[- ]\d{3,4}[- ]\d{4}|1[568]\d{2}[- ]\d{4})$/.test(line);
  return price.test(line)||benefit.test(line)||delivery.test(line);
}
export function allowsAutomaticOfferCopy(text:string){
  return !text.split(/\n|(?<=[.!?。])\s+/).some(clause=>{
    if(!exclusions.test(clause))return false;
    // Descriptive negation ("장소를 가리지 않고") is not a request to hide copy.
    // Keep explicit copy exclusions and ambiguous imperative restrictions binding.
    const instruction=clause.replace(/(?:가리지|구애받지|상관하지)\s*않(?:고|는|으며|습니다)/g,'');
    if(!exclusions.test(instruction))return false;
    const offerOrCopy=/가격|판매가|금액|비용|혜택|할인|배송|전화|상담|문구|글씨|글자|텍스트|카피|자막|연락처|행동\s*유도|CTA|아무것도|글\s*없이|\b(?:price|shipping|offer|text|copy|lettering|contact)\b/i;
    const visual=/색상|색깔|라임색|배경|조명|구도|카메라|실루엣|의상|인물|손으로|\b(?:colou?r|lighting|camera|background|wardrobe)\b/i;
    return offerOrCopy.test(instruction)||!visual.test(instruction);
  });
}
type Brief={product:string;questions:{introduction:string;emphasis:string;action:string};business:{contact:{display:boolean}};approvedCopy?:unknown};
export function preserveCarouselOffers(plan:StoryPlan,brief:Brief,locale:string,emptyPhoneField=false,serviceType=''):StoryPlan{
  if(plan.version!==3||locale!=='ko'||brief.approvedCopy)return plan;
  const {introduction,emphasis,action}=brief.questions;
  const input=[brief.product,introduction,emphasis,action].join('\n');
  if(!allowsAutomaticOfferCopy(input))return plan;
  const cards=plan.cards.map(card=>({...card}));
  for(const card of cards){
    if(card.body&&planningNarration.test(card.body)&&!input.includes(card.body))card.body='';
  }
  const source=introduction.split(/\r?\n/).map(line=>line.trim().replace(/\\$/,'').trim()).filter(Boolean);
  // Keep qualifications and exceptions with their original offer. Complex price lists
  // and instructions with explicit card assignments remain with the planner.
  if(!/(?:경우|조건|별도|별도요금|에\s*한해|한정|제주|도서산간|이상\s*(?:구매|주문)|(?:첫|마지막|\d+)\s*(?:장|카드).*(?:가격|금액|전화|상담|배송)|(?:가격|금액|전화|상담|배송).*(?:첫|마지막|\d+)\s*(?:장|카드))/.test(input)){
    const facts=[...new Set(source.filter(line=>offerLine(line)&&(!phone.test(line)||brief.business.contact.display||emptyPhoneField)))];
    // A public benefit used as the campaign name and a single starting rate
    // identify an offer-led brief. Keep bespoke sequencing and qualified prices.
    const rates=facts.filter(line=>price.test(line)&&line.endsWith('부터'));
    const leadBenefit=facts.find(line=>benefit.test(line)&&line===brief.product.trim());
    if(serviceType&&cards.length>=2&&leadBenefit&&rates.length===1&&!/(?:첫\s*(?:페이지|장)|마지막\s*(?:페이지|장)|\d+\s*(?:번\s*)?(?:페이지|장|카드))[^\n]*(?:넣|배치|표시|강조)/.test(emphasis)){
      const rate=rates[0],first=cards[0],closing=cards[cards.length-1];
      for(const card of cards){
        if(card.body)card.body=card.body.split(/\n|(?<=[.!?])\s+/).filter(line=>![leadBenefit,rate].includes(line.replace(/[.!?]$/,'').trim())).join('\n');
      }
      first.caption=rate;
      first.body=leadBenefit;
      if([leadBenefit,rate].includes(closing.caption))closing.caption=serviceType+' 상담하기';
    }
    // A normal retail closing reserves the two supplied checkout terms as whole
    // lines. A separate offer-led opening or an explicit card assignment wins.
    const prices=facts.filter(line=>/^(?:판매가|판매\s*가격|가격)\s*[:：]?\s*[\d,]+\s*원$/.test(line));
    const shipping=facts.filter(line=>delivery.test(line));
    if(prices.length===1&&shipping.length===1&&facts.filter(line=>price.test(line)).length===1){
      const terms=[prices[0],shipping[0]];
      const values=[terms[0].match(/[\d,]+\s*원$/)![0],terms[1].replace(/^배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*/,'')];
      const closing=cards[cards.length-1];
      const earlier=cards.slice(0,-1).flatMap(card=>[card.caption,card.body??'']).join('\n');
      if(!values.some(value=>earlier.includes(value)||closing.caption.includes(value))){
        const remaining=(closing.body??'').split(/\n|\s+[·|]\s+/)
          .map(line=>line.trim()).filter(line=>line&&!terms.includes(line)&&!values.includes(line)).join('\n');
        const reserved=terms.join('\n');
        closing.body=remaining&&remaining.length+1+reserved.length<=140?remaining+'\n'+reserved:reserved;
      }
    }
    const missing=facts.filter(fact=>!cards.some(card=>[card.caption,card.body??''].some(copy=>copy.includes(fact))));
    const last=cards[cards.length-1];
    // Put a complete trailing price sentence on its own line so the existing
    // typesetter can print the exact digits without asking the model to draw them.
    for(const line of facts.filter(fact=>price.test(fact))){
      const body=last.body??'';
      const tail=body.endsWith(line+'.')?line+'.':line;
      if(body.endsWith(tail)&&body.slice(0,-tail.length).endsWith('. '))last.body=body.slice(0,-tail.length).trimEnd()+'\n'+line;
    }
    const combined=[last.body,...missing].filter(Boolean).join('\n');
    if(combined.length<=140)last.body=combined;
    else if(missing.length&&missing.join('\n').length<=140&&!source.some(line=>last.body?.includes(line)))last.body=missing.join('\n');
    // If a named service is pictured but its name is missing from public copy,
    // label that card. This also works for other families of named services.
    if(serviceType.length>=2){
      const labels=source.filter(line=>line!==serviceType&&line.endsWith(serviceType)&&line.length<=18&&!/\s/.test(line));
      for(const label of new Set(labels)){
        if(cards.some(card=>[card.caption,card.body].some(copy=>copy?.includes(label))))continue;
        const card=cards.find(card=>card.scene?.includes(label));
        if(card&&[label,card.body].filter(Boolean).join('\n').length<=140)card.body=[label,card.body].filter(Boolean).join('\n');
      }
    }
  }
  return {...plan,cards};
}
