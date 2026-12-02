import {isCarouselCount} from './story-carousel.ts';

const words:Record<string,number>={두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,한:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,one:1};

// Only bind a clear output quantity. Let the planner interpret source counts,
// ranges and contextual requests alongside the full brief and references.
export function carouselQuantity(note:string):number|'auto'{
 const pattern=/(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*장(?!째|마다|당)|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[ -]+(?:slides?|cards?)\b/gi;
 const counts=new Set<number>();
 for(const match of note.normalize('NFKC').matchAll(pattern)){
  const before=match.input.slice(0,match.index),after=match.input.slice(match.index+match[0].length);
  if(/(?:첨부|참고|원본|사진)\s*$|[~–—-]\s*$/.test(before)||/^\s*(?:첨부|중|이상|이하|정도|내외|참고|이내|에서|부터|말고|대신|[~–—-])/.test(after))continue;
  const value=(match[1]??match[2]).toLowerCase();
  counts.add(words[value]??Number(value));
 }
 if(counts.size!==1)return 'auto';
 const [count]=counts;
 if(!isCarouselCount(count))throw Error('INVALID_IMAGE_COUNT');
 return count;
}
