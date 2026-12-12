export type CarouselActionKind='buy'|'inquiry'|'book'|'visit';
type Locale='ko'|'en';

export const carouselActionKinds:CarouselActionKind[]=['buy','inquiry','book','visit'];
export const carouselActionLabels:Record<CarouselActionKind,[string,string]>={
  buy:['구매','Buy'],inquiry:['문의','Inquire'],book:['예약','Book'],visit:['방문','Visit']
};
// The planner turns this into the closing card and uses whichever company contact is enabled.
const actionText:Record<CarouselActionKind,Record<Locale,string>>={
  buy:{ko:'구매 페이지에서 주문하기',en:'Order from the product page'},
  inquiry:{ko:'편하게 문의하기',en:'Get in touch with your questions'},
  book:{ko:'원하는 날짜로 예약하기',en:'Book your preferred date'},
  visit:{ko:'매장에 들러 직접 만나보기',en:'Visit the store in person'}
};

export function carouselActionPreset(kind:CarouselActionKind,locale:Locale):string{return actionText[kind][locale];}

/** An untouched preset keeps its chip selected; any other text is the customer's own sentence. */
export function carouselActionSelection(text:string|undefined,locale:Locale):CarouselActionKind|undefined{
  const value=(text??'').trim();
  return carouselActionKinds.find(kind=>actionText[kind][locale]===value);
}
