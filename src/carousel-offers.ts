import type {StoryPlan} from './story-carousel.ts';

const phone = /(?:^|[^\d])(?:0\d{1,2}[- ]\d{3,4}[- ]\d{4}|1[568]\d{2}[- ]\d{4})(?!\d)/;
const price = /(?:\d[\d,.]*\s*(?:만|천)?\s*원|₩\s*\d)/;
const benefit = /무료\s*(?:상담|견적|배송|체험|설치)|(?:상담|견적|배송|체험|설치)\s*무료/;
const exclusions = /제외|제거|삭제|금지|없이|빼|빼고|생략|없는|없게|미표[기시]|미노출|가려|비공개|안\s*(?:보이|넣|나오)|숨[기겨김]|말아|마세요|않|노출하지|쓰지|넣지|만\s*(?:표시|사용|노출|적어|넣)|제한|표기\s*[x×]|(?:only|without|omit|exclude|hide|do not|don't|no)\b/i;
export const delivery = /^(?:(?:배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*)?(?:당일\s*(?:로켓\s*)?(?:배송|출고|발송)|로켓\s*(?:당일\s*)?배송|익일\s*(?:배송|출고|발송)|무료\s*배송))$/;
const planningNarration = /(?:상담\s*(?:포인트|흐름)|(?:고객에게|상황에)\s*맞춘\s*안내\s*카드|(?:혜택|서비스|특징|문구)(?:을|를)\s*(?:간단히|직관적으로|효과적으로)?\s*(?:전달한다|보여준다|강조한다))/;
// Match the author's voice describing the advertisement. A product can itself
// "show" something, so a verb on its own is not a production instruction.
export function productionNarration(text:string){
  return planningNarration.test(text) ||
    /(?:함께\s*보여(?:준다|주며)|장점의\s*이유를\s*분명히\s*한다|(?:주문|구매|예약|상담)\s*흐름을\s*이어간다|(?:장면보다\s*)?원료와\s*설계\s*설명으로\s*확인한다|(?:this (?:card|slide) (?:shows|highlights)|(?:guide|move) the (?:viewer|customer) (?:toward|through) the))/iu.test(text);
}
export const singleSalePrice=/^(?:(?:판매\s*(?:가|가격)|가격)\s*[:：]?\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)\s*원$/u;
const amountKey=(s:string)=>s.replace(/[,\s]/gu,'').match(/\d+원/u)?.[0];

// An unconditional offer can already be part of a sentence. Compare whole
// amounts without confusing a list price, shipping fee or order minimum with it.
function includesOffer(copy:string,fact:string){
  if(delivery.test(fact))return copy.includes(fact.replace(/^배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*/u,''));
  if(!singleSalePrice.test(fact))return copy.includes(fact);
  const amount=amountKey(fact);
  return copy.split('\n').some(line=>{
    if(singleSalePrice.test(line.trim()))return amountKey(line)===amount;
    if(/정상가|정가|회원가|할인가|쿠폰|배송비|이상\s*(?:구매|주문)|(?:구매|주문)\s*시/u.test(line))return false;
    return Array.from(line.normalize('NFKC').matchAll(/(?<![\d.,])\d+(?:,\d{3})*\s*원/gu))
      .some(match=>amountKey(match[0])===amount);
  });
}

// This pass runs on the AI proposal, before the advertiser can edit or approve it.
function cleanGeneratedCardBodies(plan:StoryPlan,brief:Brief):StoryPlan{
  const supplied=Object.values(brief.questions).join('\n');
  const priceLines=supplied.split(/\r?\n/u).map(line=>line.trim()).filter(line=>singleSalePrice.test(line));
  return {...plan,cards:plan.cards.map(card=>{
    const parts=(card.body??'').split(/\n|(?<=[.!?。])\s+/u).map(line=>line.trim()).filter(Boolean);
    const kept=parts.filter(line=>!productionNarration(line)||supplied.includes(line));
    // A rejected creative note may also contain the only occurrence of an
    // approved offer. Recover only a complete, unconditional supplied price.
    for(const line of priceLines){
      const key=amountKey(line);
      if(!key||!allowsAutomaticOfferCopy(supplied)||/(?:조건|경우|별도|한정|쿠폰|이상\s*(?:주문|구매)|회원가)/u.test(supplied))continue;
      const contains=(s:string)=>Array.from(s.replace(/[,\s]/gu,'').matchAll(/\d+원/gu),m=>m[0]).includes(key);
      if(parts.some(s=>!kept.includes(s)&&contains(s))&&![card.caption,...kept].some(contains)&&[...kept,line].join('\n').length<=140)kept.push(line);
    }
    const used=new Set<string>();
    const descriptions=[card.caption,...kept.filter(line=>!singleSalePrice.test(line))];
    const distinct=kept.filter(line=>{
      if(!singleSalePrice.test(line))return true;
      const key=amountKey(line)!;
      if(used.has(key)||descriptions.some(copy=>includesOffer(copy,line)))return false;
      used.add(key);
      return true;
    });
    if(distinct.length===parts.length&&distinct.every((line,i)=>line===parts[i]))return card;
    return {...card,body:distinct.join('\n')};
  })};
}
export function offerLine(line:string){
  if(!line||productionNarration(line)||line.length>48||exclusions.test(line)||/(?:주세요|해줘|넣어|기재해|표시해|보여준다|전달한다|예시|예를 들어)/.test(line))return false;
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
type Brief={product:string;advertiser?:{kind:string};objective?:string;questions:{introduction:string;emphasis:string;action:string};business:{contact:{display:boolean}};approvedCopy?:unknown;authorPrompt?:string};
export function preserveCarouselOffers(plan:StoryPlan,brief:Brief,locale:string,emptyPhoneField=false,serviceType=''):StoryPlan{
  if(plan.version!==3||brief.approvedCopy||brief.authorPrompt!==undefined)return plan;
  const {introduction,emphasis,action}=brief.questions;
  const input=[brief.product,introduction,emphasis,action].join('\n');
  if(!allowsAutomaticOfferCopy(input))return plan;
  plan=cleanGeneratedCardBodies(plan,brief);
  if(locale!=='ko')return plan;
  const cards=plan.cards.map(card=>({...card}));
  const source=introduction.split(/\r?\n/).map(line=>line.trim().replace(/\\$/,'').trim()).filter(Boolean);
  // Keep qualifications and exceptions with their original offer. Complex price lists
  // and instructions with explicit card assignments remain with the planner.
  const assignedCard=/(?:첫|마지막|중간|오프닝|엔딩|\d+)\s*(?:번째|번)?\s*(?:페이지|장|카드|번)|카드\s*\d+/u;
  const specificPlacement=customerPlacedOffer(input)||input.split(/\n|(?<=[.!?。])\s+/).some(line=>assignedCard.test(line)&&/(?:가격|금액|판매가|원|전화|상담|배송)/u.test(line));
  if(!specificPlacement&&!/(?:경우|조건|별도|쿠폰|회원가|정상가|할인가|에\s*한해|한정|제주|도서산간|이상\s*(?:구매|주문))/u.test(input)){
    const retailEmphasis=brief.advertiser?.kind==='product'?emphasis.split(/\r?\n/u).map(line=>line.trim()).filter(line=>singleSalePrice.test(line)||delivery.test(line)):[];
    const facts=[...new Set([...source,...retailEmphasis].filter(line=>offerLine(line)&&(!phone.test(line)||brief.business.contact.display||emptyPhoneField)))];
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
    // Complete an existing card assignment first. When both terms are unassigned,
    // a targeted retail offer can lead, while a demonstration can earn the price later.
    const prices=facts.filter(line=>singleSalePrice.test(line));
    const shipping=facts.filter(line=>delivery.test(line));
    if(prices.length===1&&shipping.length===1&&facts.filter(line=>price.test(line)).length===1){
      const terms=[prices[0],shipping[0]];
      const shippingCopy=terms[1].replace(/^배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*/,'');
      const mentions=(card:StoryPlan['cards'][number])=>terms.some(fact=>includesOffer([card.caption,card.body].join('\n'),fact));
      const assigned=cards.filter(mentions);
      const opener=cards[0];
      const targeted=/전용|맞춤|만을 위한|을 위한|를 위한/u.test([brief.product,opener.caption].join(' '));
      const quantity=/\d+(?:[.,]\d+)?\s*(?:kg|ml|g|리터|포대|개입|인분)/iu.test([brief.product,opener.caption,introduction].join(' '));
      const commercialFocus=/(?:가격|판매가|가성비|당일\s*(?:로켓)?배송|로켓\s*(?:당일)?배송)/u.test(emphasis);
      const storyFirst=brief.objective==='trust'||/스토리|사용기|경험담|원료\s*중심|기능\s*중심/u.test(emphasis);
      const lead=brief.advertiser?.kind==='product'&&!storyFirst&&(brief.objective==='offer'||targeted&&(quantity||commercialFocus));
      const decision=cards.at(-1)?.photoLayout&&!storyFirst&&cards.length>2?cards[cards.length-2]:cards[cards.length-1];
      const target=assigned.length===1?assigned[0]:lead?opener:decision;
      if(assigned.length<=1){
        const body=(target.body??'').split(/\n|\s+[·|]\s+/).map(line=>line.trim()).filter(Boolean);
        const prose=body.filter(line=>!(singleSalePrice.test(line)&&includesOffer(line,prices[0]))&&line!==terms[1]&&line!==shippingCopy);
        const remaining=[target.caption,...prose].join('\n');
        const additions=terms.filter(fact=>!includesOffer(remaining,fact));
        const complete=[...prose,...additions].join('\n');
        if(complete.length<=140)target.body=complete;
      }
    }
    const missing=facts.filter(fact=>!cards.some(card=>[card.caption,card.body??''].some(copy=>includesOffer(copy,fact))));
    const last=cards[cards.length-1];
    // Put a complete trailing price sentence on its own line so the existing
    // typesetter can print the exact digits without asking the model to draw them.
    for(const line of facts.filter(fact=>price.test(fact))){
      const body=last.body??'';
      const tail=body.endsWith(line+'.')?line+'.':line;
      if(body.endsWith(tail)&&body.slice(0,-tail.length).endsWith('. '))last.body=body.slice(0,-tail.length).trimEnd()+'\n'+line;
    }
    // On a source-bound product story use the final detail card for unassigned
    // purchase terms. Keep an explicit placement or an existing assignment intact.
    if(cards.at(-1)?.photoLayout&&cards.length>2&&brief.objective!=='trust'){
      const decision=cards[cards.length-2];
      const terms=missing.filter(fact=>singleSalePrice.test(fact)||delivery.test(fact));
      const body=[decision.body,...terms].filter(Boolean).join('\n');
      if(terms.length&&body.length<=140){
        decision.body=body;
        for(const term of terms)missing.splice(missing.indexOf(term),1);
      }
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

// Only complete, unconditional offer phrases are movable. Prices inside a
// sentence (e.g. an order threshold) must stay attached to their explanation.
const simpleWon=/^(?:(?:판매\s*(?:가|가격)|가격)\s*[:：]?\s*)?(?:₩\s*([\d,]+)|([\d,]+)\s*원)$/u;
function termKey(value:string){
  const text=value.normalize('NFKC').trim().replace(/[.!。]$/u,'');
  const amount=simpleWon.exec(text);
  if(amount)return (amount[1]??amount[2]).replaceAll(',','')+'원';
  if(/^(?:배송비?\s*무료|무료\s*배송)$/u.test(text))return '무료배송';
  return delivery.test(text)?text.replace(/^배송\s*(?:안내|방법|정보|예정)?\s*[:：]\s*/u,'').replace(/\s/gu,''):'';
}

// A card count ("4장으로 구성") describes the series, not an offer placement.
function customerPlacedOffer(instructions:string){
  const position=/(?:첫|마지막|끝|중간|오프닝|엔딩|모든|각|매|[두세네다섯여섯일곱여덟아홉열]+\s*번째|\d+\s*(?:번째|번)?)\s*(?:페이지|장|카드)(?!\s*(?:으로|짜리|분량|구성))|(?:카드|페이지)\s*\d+|(?:마지막|중간|끝|\d+번)에|반복|중복/u;
  return instructions.split(/\n|(?<=[.!?。])\s+|,\s+/u).some(clause=>
    /가격|금액|판매가|배송|\d\s*원/u.test(clause)&&position.test(clause)
  );
}

export function arrangeCarouselOffers(plan:StoryPlan,brief:Brief,locale:string):StoryPlan{
  const cards=plan.cards;
  if(locale!=='ko'||cards.length<2||plan.version!==3||plan.compositionPolicy==='fixed'||brief.approvedCopy||brief.authorPrompt!==undefined)return plan;
  const instructions=[brief.product,...Object.values(brief.questions)].join('\n');
  // Preserve requested placement/repetition, comparisons and qualified terms.
  const allCopy=[instructions,...cards.map(card=>[card.caption,card.body].join('\n'))].join('\n');
  if(!allowsAutomaticOfferCopy(instructions)||/(?:쿠폰|회원가|정상가|할인가|정가\s*[:：]|도서산간|제주|배송비\s*별도|(?:무료\s*배송|배송비\s*무료)\s*(?:조건|대상|제외)|원\s*이상|이상\s*(?:주문|구매)|(?:주문|구매)\s*시|조건부)/u.test(allCopy))return plan;
  if(customerPlacedOffer(instructions))return plan;
  const fields=cards.map(card=>(card.body??'').split(/\r?\n|(?<=[.!?。])\s+/u));
  const parts=(line:string)=>line.split(/\s*[·|]\s*|\s+\/\s+|(?<=원)[,\s]+(?=(?:무료|당일|익일|로켓)\s*배송)/u);
  const terms=new Map<string,string>();
  const supplied=[brief.questions.introduction,brief.questions.emphasis].join('\n').split(/\r?\n/u);
  const factualLines=supplied.filter(line=>!/(?:예시|예를\s*들어|예를\s*들면)/u.test(line));
  for(const line of [...factualLines,...cards.map(card=>card.caption),...fields.flat()])for(const part of parts(line)){
    const key=termKey(part);
    if(key&&!terms.has(key))terms.set(key,part.trim());
  }
  if(!terms.size||[...terms.keys()].filter(key=>/^\d/u.test(key)).length>1)return plan;
  const mentions=(text:string,key:string)=>{
    const compact=text.normalize('NFKC').replace(/[\s,]/gu,'').replace(/₩(\d+)/gu,'$1원').replace(/배송비?무료/gu,'무료배송');
    return /^\d/u.test(key)?Array.from(compact.matchAll(/\d+원/gu),m=>m[0]).includes(key):compact.includes(key);
  };
  const cleaned=fields.map((lines,index)=>{
    if(!lines.some(line=>parts(line).some(part=>terms.has(termKey(part)))))return cards[index].body??'';
    return lines.map(line=>{
      const fragments=parts(line);
      return fragments.some(part=>terms.has(termKey(part)))?fragments.filter(part=>!terms.has(termKey(part))).join(' · ').trim():line;
    }).filter(Boolean).join('\n');
  });
  // A model may embed a verified amount in a sentence on a proof card.
  // Move the whole thought so the supporting detail and amount stay together.
  const keys=[...terms.keys()];
  const containsOffer=(line:string)=>keys.some(key=>mentions(line,key));
  const captions=cards.map(card=>card.caption);
  const moved:string[]=[];
  const invitation=/(?:구매|주문|신청|예약|후원)(?:하기|하세요|해\s*보세요)/u;
  for(let i=1;i<cleaned.length;i++){
    const sentences=cleaned[i].split(/\n|(?<=[.!?。])\s+/u);
    if(containsOffer(captions[i])){
      const remaining=parts(captions[i]).filter(part=>!containsOffer(part)).join(' · ').trim();
      const feature=sentences.findIndex(line=>line.trim()&&line.length<=60&&!containsOffer(line));
      // Keep a clean title fragment, the actual closing action, or a feature
      // from this very card; do not fabricate a selling point to fill the title.
      const action=i===cards.length-1?captions[i].match(invitation)?.[0]:undefined;
      const replacement=remaining||action||(feature>=0?sentences[feature]:'');
      if(replacement){
        const prose=parts(captions[i]).filter(part=>containsOffer(part)&&!termKey(part)&&!invitation.test(part));
        moved.push(...prose.filter(part=>!moved.includes(part)));
        captions[i]=replacement;
        if(!remaining&&!action)sentences.splice(feature,1);
        cleaned[i]=sentences.join('\n');
      }
    }
    const offerSentences=sentences.filter(containsOffer);
    if(!offerSentences.length)continue;
    for(const sentence of offerSentences){
      // A shopping invitation belongs on the closing card. Its exact offer
      // will be reinserted on the opening card as a standalone term below.
      if(!invitation.test(sentence)&&!moved.includes(sentence))moved.push(sentence);
    }
    cleaned[i]=sentences.filter(sentence=>!offerSentences.includes(sentence)).join('\n');
  }
  cleaned[0]=[cleaned[0],...moved.filter(sentence=>!cleaned[0].includes(sentence))].filter(Boolean).join('\n');
  const anchors=captions.map((caption,i)=>caption+'\n'+cleaned[i]);
  const add=[...terms].filter(([key])=>!anchors.some(text=>mentions(text,key))).map(([,value])=>value);
  // Keep a hook about craftsmanship, fit or another benefit as the headline.
  // Unassigned commercial terms belong to the opening body for every objective.
  const offer=[...add.filter(line=>simpleWon.test(line)),...add.filter(line=>!simpleWon.test(line))].join('\n');
  const opening=[cleaned[0],offer].filter(Boolean).join('\n');
  if(opening.length<=140)cleaned[0]=opening;
  else{
    // Make room by removing whole optional generated sentences, never by
    // truncating a price, a shipping condition or an advertiser-authored line.
    const supporting=cleaned[0].split(/\n|(?<=[.!?。])\s+/u);
    while([supporting.join('\n'),offer].filter(Boolean).join('\n').length>140){
      const removable=supporting.map(line=>!instructions.includes(line)&&![...terms.keys()].some(key=>mentions(line,key))).lastIndexOf(true);
      if(removable<0)return plan;
      supporting.splice(removable,1);
    }
    cleaned[0]=[...supporting,offer].filter(Boolean).join('\n');
  }
  return {...plan,cards:cards.map((card,i)=>captions[i]===card.caption&&cleaned[i]===(card.body??'')?card:{...card,caption:captions[i],body:cleaned[i]})};
}
