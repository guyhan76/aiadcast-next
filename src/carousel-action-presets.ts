import type {Project} from './model';

export type CarouselActionKind='buy'|'inquiry'|'book'|'visit'|'save';
export type CarouselInquiryChannel='phone'|'kakao'|'dm'|'comment';
type Locale='ko'|'en';

export const carouselActionKinds:CarouselActionKind[]=['buy','inquiry','book','visit','save'];
export const carouselInquiryChannels:CarouselInquiryChannel[]=['phone','kakao','dm','comment'];

export const carouselActionLabels:Record<CarouselActionKind,[string,string]>={
  buy:['구매·주문','Buy or order'],inquiry:['문의받기','Get inquiries'],book:['예약받기','Take bookings'],
  visit:['매장 방문','Visit the store'],save:['저장해 두기','Save for later']
};
export const carouselChannelLabels:Record<CarouselInquiryChannel,[string,string]>={
  phone:['전화','Phone'],kakao:['카카오톡','KakaoTalk'],dm:['인스타 DM','Instagram DM'],comment:['댓글','Comments']
};

const actionText:Record<Exclude<CarouselActionKind,'inquiry'>,Record<Locale,string>>={
  buy:{ko:'구매 페이지에서 주문하기',en:'Order from the product page'},
  book:{ko:'원하는 날짜로 예약하기',en:'Book your preferred date'},
  visit:{ko:'매장에 들러 직접 만나보기',en:'Visit the store in person'},
  save:{ko:'저장해 두고 필요할 때 다시 보기',en:'Save this post for later'}
};
const inquiryText:Record<CarouselInquiryChannel,Record<Locale,string>>={
  phone:{ko:'전화로 편하게 문의하기',en:'Call us with your questions'},
  kakao:{ko:'카카오톡으로 편하게 문의하기',en:'Message us on KakaoTalk'},
  dm:{ko:'인스타그램 DM으로 문의하기',en:'Send us an Instagram DM'},
  comment:{ko:'궁금한 점은 댓글로 남기기',en:'Leave your questions in the comments'}
};

/** Fill the free-text closing action with a ready sentence; the customer can still edit it. */
export function carouselActionPreset(kind:CarouselActionKind,locale:Locale,channel:CarouselInquiryChannel='phone'):string{
  return kind==='inquiry'?inquiryText[channel][locale]:actionText[kind][locale];
}

/** Recognise an untouched preset so the matching chip stays selected; edited text selects nothing. */
export function carouselActionSelection(text:string|undefined,locale:Locale):{kind?:CarouselActionKind;channel?:CarouselInquiryChannel}{
  const value=(text??'').trim();
  if(!value)return {};
  for(const channel of carouselInquiryChannels)if(inquiryText[channel][locale]===value)return {kind:'inquiry',channel};
  for(const kind of ['buy','book','visit','save'] as const)if(actionText[kind][locale]===value)return {kind};
  return {};
}

const kakaoPattern=/kakao|카카오|pf\.kakao|open\.kakao/iu;

/**
 * The closing card can only show a contact route the advertiser supplied and enabled.
 * Instagram DM and comments happen on the post itself, so they never need a field.
 */
export function carouselChannelMissing(project:Project,channel:CarouselInquiryChannel):'contact'|'kakao'|null{
  const copy=project.copy[project.locale],shown=(field:'contact'|'website'|'email')=>(project.footer?.[field]??true)&&!!copy[field]?.trim();
  if(channel==='phone')return shown('contact')?null:'contact';
  if(channel==='kakao')return (['contact','website','email'] as const).some(field=>shown(field)&&kakaoPattern.test(copy[field]??''))?null:'kakao';
  return null;
}
