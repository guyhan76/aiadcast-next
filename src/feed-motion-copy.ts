// 화면에 얹을 문구를 고객이 적은 내용에서만 고른다. 새 문구나 수치를 지어내지 않는다.
export const feedCtas=['auto','buy','book','more','profile','none'] as const;
export type FeedCta=typeof feedCtas[number];
export type FeedCopy={hook:string;benefits:string[];price:string;cta:string};
export const feedPriceLimit=40;
const benefitLimit=24;
const request=/(?:보여\s*줘|강조해|연출해|표현해|만들어\s*줘|해\s*주세요|넣어\s*줘|show |animate |highlight |please )/i;
const money=/(?:\d[\d,.]*\s*(?:만\s*)?원|[₩$€¥]\s*\d|\d[\d,.]*\s*%\s*(?:할인|세일|off))/i;
const labels:Record<Exclude<FeedCta,'auto'|'none'>,[string,string]>={
 buy:['지금 구매하기','Shop now'],book:['예약·문의하기','Book now'],more:['자세히 보기','Learn more'],profile:['프로필 링크에서 확인','Link in bio']};
export function ctaLabel(cta:FeedCta,service:boolean,language:'ko'|'en'='ko'){
 if(cta==='none')return '';
 return labels[cta==='auto'?(service?'book':'buy'):cta][language==='ko'?0:1];
}
export function feedCopy(input:{title:string;details:string;price?:string;cta?:FeedCta;service?:boolean;language?:'ko'|'en'}):FeedCopy{
 const lines=input.details.split(/\n+/).map(s=>s.replace(/^[\s\-•·*✓✔]+/,'').trim()).filter(s=>s&&!request.test(s));
 const typed=(input.price??'').trim();
 // 가격 조건(수량, 기간)이 잘리지 않도록 줄 전체를 쓴다.
 const found=typed||lines.find(s=>money.test(s)&&s.length<=feedPriceLimit)||'';
 const hook=input.title.trim();
 const benefits=lines.filter(s=>!money.test(s)&&s.length<=benefitLimit&&s!==hook).slice(0,3);
 return {hook,benefits,price:found,cta:ctaLabel(input.cta??'auto',input.service===true,input.language)};
}
/** 가격 줄에서 가장 크게 보일 금액과 나머지 조건을 나눈다. 순서는 바꾸지 않는다. */
export function splitPrice(price:string){
 const all=[...price.matchAll(new RegExp(money.source,'gi'))];
 const m=all.at(-1);
 if(!m)return {before:'',main:price,after:''};
 return {before:price.slice(0,m.index).replace(/[\s·,/|]+$/,'').trim(),main:m[0].trim(),after:price.slice(m.index!+m[0].length).trim()};
}
