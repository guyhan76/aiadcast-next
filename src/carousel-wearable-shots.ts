import type {StoryCard,StoryPlan} from './story-carousel.ts';

type WearableBrief={product:string;advertiser:{kind:string;industry:{detail:string}};questions:{introduction:string;emphasis:string;action:string}};

const footwear=/러닝화|런닝화|운동화|트레일화|running shoes?|trail shoes?|sneakers?/i;
const running=/달리|달려|달린|뛰는|뛴|러닝|런닝|조깅|질주|\brunn(?:ing|er)\b|\bjog(?:ging|ger)\b/i;
const sequence=/보행\s*분석|자세\s*(?:분석|교정|비교)|동작\s*(?:분석|순서|단계)|연속\s*동작|룩북|lookbook|gait analysis|stride sequence/i;
const placement=/(?:매\s*장|(?:장|카드|컷|이미지|사진)마다|(?:\d+|두|세|네|다섯)\s*(?:장|컷|카드)\s*(?:모두|전부)|모두\s*(?:인물|모델|착용)|모든\s*(?:장|컷|카드|이미지|사진)|각(?:각의)?\s*(?:장|컷|카드|이미지|사진)(?:마다|\s*마다|에)?|(?:첫|마지막|\d+\s*번?째?)\s*(?:장|컷|카드)|every\s+(?:card|shot|image)|each\s+(?:card|shot|image)|last card|first card|card \d+)/i;
const person=/러너|남자|남성|여자|여성|인물|사람|모델|전신|착용\s*(?:컷|샷)|달리|달려|뛰는|runner|athlete|person|model|wearer|full.body/i;
const setting=/비\s*오는|빗속|빗방울|젖은\s*(?:노면|도로|길)|눈\s*(?:오는|내리는)|눈길|맑은|화창한|도심|강변|한강|공원|트랙|봄|여름|가을|겨울|\b(?:rainy|wet|snowy|sunny|spring|summer|autumn|winter|city|riverside|park|track)\b/gi;

function productShot(card:StoryCard,closing:boolean,locale:string):StoryCard{
  const separator=card.scene.indexOf(' — ');
  const prefix=separator>0&&separator<=90?card.scene.slice(0,separator):'';
  const atmosphere=prefix&&!person.test(prefix)?prefix:[...new Set(card.scene.match(setting)??[])].join(' · ');
  const focus=locale==='ko'
    ? closing?'첨부 사진과 같은 각도에서 러닝화 한 짝 전체를 보여주는 제품 컷.':'참조 사진에서 확인되는 갑피와 중창이 만나는 부분의 제품 클로즈업.'
    : closing?'One complete unworn shoe from the documented reference angle.':'Close-up of the documented upper and midsole junction of the unworn shoe.';
  const scene=[atmosphere,focus].filter(Boolean).join(' — ');
  const primarySkill=closing?'minimal-poster':'macro';
  return {...card,scene,motion:'',modelPolicy:'none',composition:closing?'closing':'detail',primarySkill,accentSkills:[]};
}

// Apply only to an unapproved automatic board in which every shot uses a runner.
// Do not change public copy, approved boards, documentary evidence or a requested sequence.
export function balanceRunningShots(plan:StoryPlan,brief:WearableBrief,locale:string):StoryPlan {
  if(plan.version!==3||plan.compositionPolicy!=='varied'||brief.advertiser.kind!=='product'||plan.cards.length<3)return plan;
  const input=[brief.product,brief.advertiser.industry.detail,brief.questions.introduction,brief.questions.emphasis,brief.questions.action].join('\n');
  if(!footwear.test(input)||!running.test(input)||sequence.test(input))return plan;
  if(!plan.referenceRoles?.some(ref=>ref.role==='subject')||plan.referenceRoles.some(ref=>!['subject','style'].includes(ref.role))||
     plan.cards.some(card=>card.protectedRegions?.length||card.modelPolicy==='none'||!person.test(card.scene)))return plan;
  if(input.split(/[.!?。\n]/).some(sentence=>placement.test(sentence)&&person.test(sentence)))return plan;
  const benefit=plan.cards.findIndex((card,i)=>i>0&&i<plan.cards.length-1&&['benefit','evidence','explain'].includes(card.purpose??''));
  const detail=benefit>=0?benefit:plan.cards.length-2;
  return {...plan,cards:plan.cards.map((card,i)=>{
    if(i===plan.cards.length-1)return productShot(card,true,locale);
    if(plan.cards.length>=4&&i===detail)return productShot(card,false,locale);
    return card;
  })};
}
