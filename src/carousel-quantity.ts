import {isCarouselCount} from './story-carousel.ts';

const words:Record<string,number>={두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,한:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,one:1};

// Only bind a clear output quantity. Let the planner interpret source counts,
// ranges and contextual requests alongside the full brief and references.
export function carouselQuantity(note:string,description=''):number|'auto'{
 const requested=explicitCounts(note,false);
 const counts=requested.size?requested:explicitCounts(description,true);
 if(counts.size!==1)return 'auto';
 const [count]=counts;
 if(!isCarouselCount(count))throw Error('INVALID_IMAGE_COUNT');
 return count;
}

function explicitCounts(text:string,requireCarousel:boolean){
 const pattern=/(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*장(?!째|마다|당|씩)|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[ -]+(?:slides?|cards?)\b/gi;
 const counts=new Set<number>();
 for(const match of text.normalize('NFKC').matchAll(pattern)){
  const before=match.input.slice(0,match.index),after=match.input.slice(match.index+match[0].length);
  if(/(?:첨부|참고|참조|원본|사진|최대|최소)\s*$|[~–—-]\s*$/u.test(before)||/^\s*(?:씩|첨부|중|이상|이하|정도|내외|참고|이내|에서|부터|말고|대신|[~–—-])/u.test(after))continue;
  if(requireCarousel){
   const prefix=/(?:캐러셀(?:을|은|의\s*장수|로)?|carousel(?:\s+of)?)\s*[:：]?\s*(?:총\s*)?$/iu.exec(before);
   const suffix=/^(?:의|짜리)?\s*(?:캐러셀|carousel\b)/iu.exec(after);
   if(!prefix&&!suffix)continue;
   const context=prefix?before.slice(0,prefix.index):before;
   const tail=suffix?after.slice(suffix[0].length):after;
   if(/(?:기존|예시|참고|첨부|샘플|sample|example|previous)\s*$/iu.test(context)||/^\s*(?:예시|참고|샘플|example|sample)/iu.test(tail))continue;
  }
  const value=(match[1]??match[2]).toLowerCase();
  counts.add(words[value]??Number(value));
 }
 return counts;
}
