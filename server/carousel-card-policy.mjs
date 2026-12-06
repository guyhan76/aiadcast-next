import {productionNarration} from '../src/carousel-offers.ts';
// A finished service advertisement can describe a visual style without serving
// as the background plate for every new card. Keep documentary inputs intact.
const poster = /(?:광고|홍보)\s*(?:용\s*)?(?:포스터|전단|배너|시안|이미지)|(?:완성된|완성형)\s*(?:광고|포스터)|(?:advertising|promotional|finished|completed)\s+(?:ad(?:vertisement)?|poster|flyer|banner)|\bad\s+(?:poster|flyer|creative)\b/i;
const identity = /실제\s*(?:직원|담당자|현장|시설|매장|상품|제품)|원본\s*(?:인물|로고)|actual\s+(?:staff|premises|product)|documentary/i;
export function cardReferenceIds(request,card,roles){
  if(request.subjectType==='physical-product'&&Array.isArray(card.referenceIds)&&!card.protectedRegions?.length){
    // A single uploaded product is an identity reference across scenes. Do not
    // pick a variant for a multi-product campaign or promote a style photograph.
    const subjects=[request.source,...request.references??[]].filter(ref=>ref&&(ref.purpose??'subject')==='subject');
    // Carry complementary views of the selected variant into a worn/in-use shot.
    // Older plans have no grouping, and uncertain identities stay separate.
    if(card.modelPolicy==='new'||card.modelPolicy==='preserve'){
      const byId=new Map(roles?.map(role=>[role.referenceId,role]));
      const views=subjects.map(ref=>byId.get(ref.sha256)).filter(role=>role?.role==='subject');
      const selected=views.filter(role=>card.referenceIds.includes(role.referenceId));
      const anchors=selected.length?selected:views;
      const group=anchors[0]?.productGroup;
      if(Number.isInteger(group)&&anchors.every(role=>role.productGroup===group)){
        return [...new Set([...card.referenceIds,...views.filter(role=>role.productGroup===group).map(role=>role.referenceId)])];
      }
    }
    if(subjects.length===1&&roles?.some(ref=>ref.referenceId===subjects[0].sha256&&['subject','mixed'].includes(ref.role))&&
       !card.referenceIds.includes(subjects[0].sha256)){
      return [subjects[0].sha256,...card.referenceIds];
    }
  }
  if(request.subjectType!=='service'||!card.referenceIds?.length)return card.referenceIds;
  const protectedIds=new Set(card.protectedRegions?.map(region=>region.referenceId));
  return card.referenceIds.filter(id=>{
    const ref=roles?.find(role=>role.referenceId===id);
    if(!ref||protectedIds.has(id)||!['style','subject'].includes(ref.role))return true;
    return !poster.test(ref.summary)||identity.test(ref.summary)||card.modelPolicy==='preserve';
  });
}
export function visualContinuity(text){
  const copyDirection=/공개\s*카피|(?:문구|가격|전화번호|이메일|홈페이지|연락처|혜택|서비스\s*목록).{0,65}(?:반영|포함|표시|기재|반복|배치)|(?:public|visible|approved)\s+copy|(?:print|display|repeat|include).{0,45}(?:price|contact|headline|service list)|\d[\d,.]*\s*(?:만|천)?\s*원|(?:\d{2,4}[- ]?){2}\d{4}|@|https?:\/\//i;
  return String(text??'').split(/(?<=[.!?。])\s+|[\n;]/).filter(sentence=>!copyDirection.test(sentence)).join(' ').trim();
}
export function cardSubjectName(request,slot){
  const title=request.productName?.trim();
  if(request.subjectType!=='service'||!title||slot.caption?.includes(title))return request.productName;
  // Service briefs often use an offer as the campaign name. It isn't an
  // additional headline on each card. Ordinary organization names stay intact.
  if(title===request.copy?.title||/(?:무료|상담|견적|할인|부터|free |from |% off)/i.test(title)){
    return request.productProfile?.industryDetail||request.productProfile?.category||'service';
  }
  return title;
}
// Compare independent OCR readings to the customer's submitted fields and the
// copy assigned to this card. Do not accept a contact supplied by a poster.
function contacts(text){
  const s=String(text??'').normalize('NFKC').toLowerCase().replace(/\s*([@.])\s*/g,'$1');
  const found=new Set();
  for(const match of s.matchAll(/(?<!\d)(?:0\d{1,2}[\s-]?\d{3,4}[\s-]?\d{4}|1[568]\d{2}[\s-]?\d{4})(?!\d)/g))found.add(match[0].replace(/\D/g,''));
  for(const match of s.matchAll(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/g))found.add(match[0]);
  for(const match of s.replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/g,' ').matchAll(/\b(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]*\.)+(?:com|co\.kr|kr|net|org|io|biz|ai))\b/g))found.add(match[1]);
  return found;
}
const compact=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\s,·:：]/g,'');
export function unexpectedCardCopy(request,reading){
  const slot=request.batchDirection;
  const approved=[slot.caption,slot.body].join('\n');
  if(productionNarration(reading)&&!productionNarration(approved))return 'production';
  const readAmounts=(value)=>Array.from(String(value??'').normalize('NFKC').replace(/(\d)\s*[,，]\s*(?=\d)/gu,'$1').matchAll(/\d+(?:\.\d+)?\s*(?:만|천)?\s*원/gu),m=>m[0].replace(/\s/gu,''));
  const approvedAmounts=readAmounts(approved),visibleAmounts=readAmounts(reading);
  for(const amount of new Set(approvedAmounts)){
    if(visibleAmounts.filter(item=>item===amount).length>approvedAmounts.filter(item=>item===amount).length)return 'price';
  }
  if(slot.storyVersion===3&&request.subjectType==='physical-product'&&!slot.protectedRegions?.length){
    const supplied=readAmounts(request.productProfile?.material);
    if(visibleAmounts.some(amount=>supplied.includes(amount)&&!approvedAmounts.includes(amount)))return 'price';
    const deliveries=value=>Array.from(String(value??'').matchAll(/무료\s*배송|배송비?\s*무료/gu));
    const visible=deliveries(reading).length,assigned=deliveries(approved).length;
    if(visible>assigned&&(assigned||deliveries(request.productProfile?.material).length))return 'delivery';
  }
  // With real photos, legitimate source lettering can include its own contact or list.
  if(request.subjectType!=='service'||slot.referenceIds?.length||slot.protectedRegions?.length)return '';
  const source=[request.productProfile?.material,request.creativeDirection?.additionalInstructions,request.creativeDirection?.carouselIntent?.action,request.copy?.title,request.copy?.description,request.copy?.contact,request.copy?.email,request.copy?.website].join('\n');
  const allowed=contacts(approved),provided=contacts(source);
  if(slot.position===slot.count){
    for(const value of contacts([request.copy?.contact,request.copy?.email,request.copy?.website].join('\n')))allowed.add(value);
  }
  for(const value of contacts(reading))if(!provided.has(value)||!allowed.has(value))return 'contact';
  const actual=compact(reading),copy=compact(approved),title=compact(request.productName);
  if(request.subjectType==='service'&&cardSubjectName(request,slot)!==request.productName&&title.length>=5&&actual.includes(title)&&!copy.includes(title))return 'headline';
  // Only enforce numerical offer assignment against the customer's own facts.
  const amounts=text=>new Set(Array.from(compact(text).matchAll(/\d+(?:\.\d+)?(?:만|천)?원/g),m=>m[0]));
  const suppliedAmounts=amounts(request.productProfile?.material),assignedAmounts=amounts(approved);
  for(const amount of amounts(reading))if(suppliedAmounts.has(amount)&&!assignedAmounts.has(amount))return 'price';
  if(request.subjectType==='service'){
    const items=String(request.productProfile?.material??'').split(/[\n,·]/)
      .map(line=>line.trim()).filter(line=>/^[가-힣A-Za-z ]{2,20}$/.test(line)&&!/(?:무료|상담|문의|할인|혜택)/.test(line));
    const unassigned=new Set(items.map(compact).filter(item=>actual.includes(item)&&!copy.includes(item)));
    if(unassigned.size>=2)return 'list';
  }
  return '';
}

export function shoeReferenceFace(summary){
  return /^\[(medial|lateral|top|sole|undetermined)\]/i.exec(String(summary??'').trim())?.[1].toLowerCase();
}
