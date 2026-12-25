// 원페이지 모션의 연출 13가지. 고객이 고르지 않아도 AI가 상품 정보로 하나를 정하고, 고객은 바꿀 수 있다.
// 화면과 서버가 같은 규칙을 쓴다: 고객이 주지 않은 숫자·할인·후기는 어떤 연출에서도 만들지 않는다.
export const motionDirectionIds=['explode','gather','living','zoom','wipe','number','compare','steps','concern','set','options','offer','review'] as const;
export type MotionDirectionId=typeof motionDirectionIds[number];
/** when: 고르는 기준, shot: 광고 사진에 담을 것, film: 8초 동안 움직일 것. 뒤의 둘은 AI에 주는 영어 지시다. */
export type MotionDirection={id:MotionDirectionId;ko:string;en:string;when:string;shot:string;film:string};
const d=(id:MotionDirectionId,ko:string,en:string,when:string,shot:string,film:string):MotionDirection=>({id,ko,en,when,shot,film});
export const motionDirections:readonly MotionDirection[]=[
 d('explode','속을 나눠 보여 주기','Show what is inside','physical parts or layers separate. Electronics, furniture, shoes, tools whose construction is the selling point, never food, cosmetics or services',
  'the real product with its listed parts neatly separated along one axis in true assembly order, evenly spaced, same angle and light, the outer shell exactly as in the reference','the parts drift gently closer together by a small distance along their axis and back to the opening arrangement, light gliding over each; no part ever goes higher or lower than it is in the opening photograph'),
 d('gather','재료를 모아 보여 주기','Bring the ingredients together','ingredients come together into the finished food or drink',
  'the finished dish or drink as the hero, its listed ingredients fresh and tidy just above and around it','broth ripples and simmers, a hand entering from the side at bowl height adds the last ingredient with a light splash, then soft low steam'),
 d('living','살아있는 장면으로 보여 주기','Make the scene come alive','steam, water, light, fabric or a hand in real use around the subject. Hot food, drinks, skincare, wearing and using, places where mood sells',
  'the most appetising or desirable moment of real use, caught mid-action','that same action continues naturally once and settles'),
 d('zoom','디테일을 크게 보여 주기','Zoom in on the details','two or three visible details are the reason to buy. Bags, clothes, jewellery, finishes and materials',
  'the whole product very large and close, raking light that reveals material and hardware','the camera pushes in to the most beautiful detail and glides along it while a soft band of light travels across the texture, then eases back to the opening view; nobody touches the product'),
 d('wipe','전후를 비교해 보여 주기','Show before and after','a dirty or worn state is turned into the finished state. Cleaning, car wash, repair, construction. Never medical, beauty, diet or skin results',
  'one locked view of the real subject, clearly part neglected and part finished, the tool or hand exactly at the border','the tool keeps moving along the border until the visible neglected area is finished and clean, then leaves the frame'),
 d('number','숫자를 크게 보여 주기','Make the numbers big','the customer gave measured figures that are the reason to buy',
  'the product doing the thing its strongest supplied figure describes, on or beside a person when people use it on themselves, the effect large in frame, with room for that figure as giant type','the effect behind the figure keeps going at full strength for the whole clip: long hair streams in the airflow, water jets, fabric flaps, the person reacts and enjoys it'),
 d('compare','종류를 나란히 비교하기','Compare the types','two to four types of the same thing and how to choose between them',
  'one clear example of each listed type side by side, same scale and angle, differences obvious','a person keeps using what the items are for beside them: a hand holds the serving already taken out, lifts the glass of water, turns toward one item and then the next; the packages themselves never slide, turn, open or separate'),
 d('steps','순서대로 안내하기','Walk through the steps','the customer described an order of use or service: consult, visit, finish',
  'the decisive moment of the service or use, warm and trustworthy, one person or pair of hands at work','the hands carry out that one step to completion'),
 d('concern','고민에 답하기','Answer a worry','advice, education, legal, medical or other professional services: one worry and the honest answer',
  'a truthful everyday moment in which the worry is felt, or the calm consulting table where it is answered, never a treatment result','a small human gesture that turns from worry to relief: papers set down, a nod, a cup placed on the table'),
 d('set','구성품을 펼쳐 보여 주기','Lay out the set','a gift set, bundle or kit where the contents are the value',
  'the box and all listed contents arranged neatly with exactly the stated quantities','a person enjoys the set through the whole clip: slips under the cover, hugs or leans into it, spreads or pours from an item already open, soft materials moving with the body, while boxes and hard items keep their place'),
 d('options','색상·옵션을 바꿔 보여 주기','Switch colours and options','the customer listed two or more colours or models',
  'one product per listed colour or model, evenly spaced, same size and angle','the camera glides close along the row from item to item while light passes over each finish, then eases back to the opening view; the items themselves stay perfectly still and nobody touches them'),
 d('offer','혜택과 마감을 크게 보여 주기','Lead with the offer','a real discount, free gift or closing date supplied by the customer is the main news; an ordinary price is not enough',
  'the product large and in real use on a bold simple set in one strong colour (a pan has food cooking in it, a cup is filled), with room for the offer as giant type','the product stays in place while it is truly used for the whole clip: food sizzles, bubbles and browns in the pan with rising steam and a hand stirs or turns it, a drink fizzes, fabric moves on a wearer'),
 d('review','실제 후기로 보여 주기','Lead with real reviews','the customer supplied the actual words of a review',
  'the honest moment of use the review describes','the people keep living the moment the review describes, moving, talking, laughing and looking at each other or the product; the product keeps its form'),
];
export const motionDirection=(id:unknown)=>motionDirections.find(m=>m.id===id);

export type MotionFacts={name:string;points:string;offer:string;mood:string};
export type MotionPoint={label:string;value:string;text:string};
export type MotionPart={name:string;text:string;given:boolean};
export type MotionAsk={kind:'none'|'price'|'parts'|'numbers'|'deadline'|'review'|'other';question:string};
export const motionCtas=['buy','book','more'] as const;
/** 광고 사진과 글자 디자인의 설계도. AI에 다시 주는 영어 지시라 화면에는 나오지 않는다. */
export type MotionArt={idea:string;scene:string;layout:string;type:string;palette:string;film:string};
export type MotionProposal={
 version:2;direction:MotionDirectionId;reason:string;second?:MotionDirectionId;
 title:[string,string];/** 다른 각도의 제목. 고객이 눌러서 바꾼다. */hooks:[string,string][];eyebrow:string;sub:string;badge:string;points:MotionPoint[];parts:MotionPart[];scenes:[string,string,string];
 ask:MotionAsk;cta:typeof motionCtas[number];art:MotionArt;planned:'ai'|'local';
 /** 예전에 저장한 제안에는 없다. */camera?:FilmCamera;people?:typeof filmPeople[number];moves?:FilmPlan['moves'];/** 고객이 적은 말과 다르게 하는 점. */note?:string;
};
export const motionLimits={eyebrow:20,sub:32,badge:12,hooks:3,art:700,fix:300,wish:200,name:80,points:2000,offer:80,mood:600,photos:4,title:16,label:14,value:12,text:24,parts:5,pointCount:4} as const;

/** 카메라가 움직이는 방식과 화면에 나오는 사람. 고객이 적은 말을 AI가 이 틀로 옮긴다. */
export const filmCameras=['closer','turn','glide','hold'] as const;
export type FilmCamera=typeof filmCameras[number];
export const filmPeople=['none','hand','person'] as const;
/** 장면마다 손님 사진으로 보여 주는 간단한 움직임. AI를 부르지 않는다. */
export const previewMoves=['whole','closer','turn','glide','light','action'] as const;
export type FilmPlan={scenes:[string,string,string];moves:[PreviewMove,PreviewMove,PreviewMove];camera:FilmCamera;people:typeof filmPeople[number];note:string;/** 이미 만든 이미지로는 할 수 없어 이미지부터 다시 만들어야 한다. */remake:boolean;idea:string;film:string};
export type PreviewMove=typeof previewMoves[number];
export function readFilmPlan(raw:unknown):FilmPlan|undefined{
 const r=raw as Record<string,any>|undefined,scenes=[0,1,2].map(i=>cut(r?.scenes?.[i],30)),moves=[0,1,2].map(i=>r?.moves?.[i]),film=cut(r?.film,motionLimits.art);
 if(!r||scenes.some(s=>!s)||moves.some(m=>!previewMoves.includes(m))||!filmCameras.includes(r.camera)||!filmPeople.includes(r.people)||!film)return undefined;
 return {scenes:scenes as FilmPlan['scenes'],moves:moves as FilmPlan['moves'],camera:r.camera,people:r.people,note:cut(r.note,90),remake:r.remake===true,idea:cut(r.idea,motionLimits.art),film};
}
const nobody=/(?:손|사람|모델|인물)[^.,\n]{0,8}(?:빼|없|치워|치우|말고|지워|지우|제거|안\s*나|나오지)|\b(?:no|without|remove(?: the)?)\s+(?:hands?|people|person|fingers?|models?)\b/i;
/** 손이나 사람을 빼 달라고 적었으면 AI가 놓쳐도 지킨다. */
export const asksNobody=(wish:string)=>nobody.test(wish);
/** 고객이 적은 말로 다시 짠 장면을 제안에 넣는다. 문구와 디자인은 그대로 둔다. */
export function withFilmPlan(p:MotionProposal,plan:FilmPlan):MotionProposal{
 // 부품을 띄우거나 재료를 모으거나 전후를 바꾸는 지시는 새 장면과 맞지 않는다.
 const direction=p.direction==='explode'||p.direction==='gather'||p.direction==='wipe'&&plan.camera!=='hold'?'zoom':p.direction;
 return {...p,direction,scenes:plan.scenes,moves:plan.moves,camera:plan.camera,people:plan.people,note:plan.note,art:{...p.art,idea:plan.idea||p.art.idea,film:plan.film}};
}

const all=(f:MotionFacts)=>[f.name,f.points,f.offer].join('\n');
const restricted=/병원|의원|치과|피부과|성형|시술|한의원|다이어트|체중\s*감량|주름|여드름|탈모|화장품|세럼|앰플|크림|건강기능|영양제|clinic|dermat|surgery|weight\s*loss|skincare|serum/i;
const offerWords=/할인|세일|특가|쿠폰|증정|사은품|1\s*\+\s*1|무료|까지|마감|\d\s*(?:만\s*)?원|%|sale|\boff\b|free|coupon|[$₩]\s*\d/i;
const reviewWords=/후기|리뷰|평점|고객님?\s*말씀|review|[“"「].{6,}[”"」]/i;
const foodWords=/식품|음식|국밥|탕|찌개|고기|갈비|과일|커피|원두|빵|떡|김치|반찬|음료|주스|요리|밀키트|food|drink|coffee|fruit|meat|soup/i;
/** 자료가 없거나 법으로 조심해야 하는 연출은 AI가 골라도 쓰지 않는다. */
export function directionAllowed(id:MotionDirectionId,f:MotionFacts){
 const text=all(f);
 if(id==='wipe')return !restricted.test(text);
 if(id==='number')return /\d/.test(f.points+' '+f.name);
 if(id==='offer')return offerWords.test(f.offer+'\n'+f.points);
 if(id==='review')return reviewWords.test(f.points);
 if(id==='explode')return !foodWords.test(f.name)&&!restricted.test(text);
 return true;
}
/** 고객이 적은 내용에 어울리는 연출. 나머지는 화면에서 한 번 더 눌러야 보인다. */
export function directionFits(id:MotionDirectionId,f:MotionFacts){
 const text=all(f);
 if(!directionAllowed(id,f))return false;
 if(id==='gather')return foodWords.test(text)||/원료|재료|성분|함유|추출|ingredient/i.test(text);
 if(id==='wipe')return /청소|세차|세탁|세척|수리|시공|인테리어|도배|복원|광택|전후|clean|wash|repair|restor/i.test(text);
 if(id==='set')return /세트|구성품|선물|묶음|패키지|\bset\b|bundle|gift|\bkit\b/i.test(text);
 if(id==='options')return /색상|컬러|옵션|\d\s*(?:색|종)|colou?r|option/i.test(text);
 if(id==='compare')return /종류|비교|차이|타입|\d\s*종|type|versus|\bvs\b/i.test(text);
 if(id==='steps')return /순서|단계|방법|예약|방문|상담|신청|step|book|visit/i.test(text);
 if(id==='concern')return /상담|교육|학원|강의|법률|세무|병원|의원|컨설팅|고민|보험|consult|class|clinic|legal/i.test(text);
 return true;
}
const digits=(s:string)=>(s.match(/\d+(?:[.,]\d+)*/g)??[]).map(n=>n.replace(/,/g,''));
/** 문구 속 숫자가 모두 고객이 적은 내용에 있는지. 없는 숫자는 광고에 넣지 않는다. */
export function supportedNumbers(copy:string,f:MotionFacts){
 const given=new Set(digits(all(f)));
 return digits(copy).every(n=>given.has(n));
}
// 근거가 있어야 쓸 수 있는 말. 고객이 적지 않았으면 광고 문구에서 뺀다.
const claims=['가벼','가볍','경량','튼튼','내구','묵직','흔들리','흔들림','방수','생활방수','무료','당일','국내산','한우','수제','정품','천연','유기농','친환경','무첨가','특허','인증','최고','최저','최초','1위','유일','완벽','보장','평생','신상','한정','품절','마감','할인','특가','세일','증정','공짜','순살','통기','항균','저자극','미백','주름','lightweight','waterproof','free','handmade','organic','best','guarantee','limited','sale','discount'];
/** 고객이 적지 않은 성능·혜택을 덧붙였는지 본다. */
export function supportedClaims(copy:string,f:MotionFacts){
 const given=squash(all(f)),said=squash(copy);
 return claims.every(w=>!said.includes(w)||given.includes(w)||w==='가벼'&&given.includes('가볍')||w==='가볍'&&(given.includes('가벼')||given.includes('경량')));
}
const backed=(copy:string,f:MotionFacts)=>supportedNumbers(copy,f)&&supportedClaims(copy,f);
const squash=(s:string)=>s.toLowerCase().replace(/[\s·\-_/]/g,'');
export const givenPart=(name:string,f:MotionFacts)=>name.length>1&&squash(all(f)).includes(squash(name));

const money=/\d[\d,.]*\s*(?:만\s*)?원|[₩$€]\s*\d[\d,.]*/g;
/** 판매 가격만 고른다. 깎아 주는 금액, 배송비, 조건 금액을 가격처럼 크게 보여 주면 손님을 속이는 광고가 된다. */
export function sellingPrice(f:MotionFacts){
 const found=[f.offer,f.points].flatMap(text=>text.split(/\n+/)).flatMap(line=>[...line.matchAll(money)].map(m=>({value:m[0].trim(),before:line.slice(0,m.index).trimEnd(),after:line.slice(m.index!+m[0].length)})));
 const real=found.filter(m=>!/^\s*(?:을|를|씩|어치)?\s*(?:즉시|추가|더)?\s*(?:할인(?!가|된\s*가격)|적립|쿠폰|환급|캐시백|이상|이하|상당|지원|절약|빼|깎|저렴|싸|덜|부터\s*무료|off\b|discount|cash\s*back|or\s+more)/i.test(m.after)&&
  !(/(?:할인|적립금?|쿠폰|배송비|배송료|택배비|캐시백|보증금|시중가|타사|경쟁사|discount|coupon|shipping|save|off)\s*(?:금액)?\s*[:：]?$/i.test(m.before)&&!/%\s*(?:즉시|특별|추가|한정)?\s*(?:할인|off|discount)\s*[:：]?$/i.test(m.before)));
 const sale=real.filter(m=>/(?:할인가|행사가|판매가|특가|이벤트가|지금|sale|now)\s*[:：]?$/i.test(m.before)),listed=/(?:정가|원가|소비자가|기존가?|was|list\s*price)\s*[:：]?$/i;
 return (sale[0]??real.find(m=>!listed.test(m.before))??real[0])?.value??'';
}
/** 가격 자리에 넣을 말. 기간·할인율·수량이 같은 줄에 짧게 있으면 가격과 함께 보여 준다. */
export function priceLine(f:MotionFacts){
 const value=sellingPrice(f);if(!value)return '';
 const line=[f.offer,f.points].flatMap(t=>t.split(/\n+/)).find(s=>s.includes(value))!.replace(/^[\s\-•·*✓✔]+/,'').replace(/^(?:판매\s*)?가격\s*[:：]?\s*/,'').trim();
 return line.length<=24?line:value;
}
/** 가격 없이 할인만 적었을 때 가격 자리에 넣을 말. 금액만 떼지 않고 무엇이 할인인지까지 그대로 보여 준다. */
export const dealLine=(f:MotionFacts)=>[f.offer,f.points].flatMap(t=>t.split(/\n+/)).map(s=>s.replace(/^[\s\-•·*✓✔]+/,'').trim()).find(s=>/\d/.test(s)&&/할인|적립|쿠폰|증정|무료|\boff\b|discount/i.test(s)&&s.length<=16)??'';

/** 가격은 가격 자리에만 크게 넣는다. */
const priced=(s:string)=>/\d\s*(?:만\s*)?원|[$₩]\s*\d/.test(s)?'':s;
const cut=(v:unknown,max:number)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max):'';
/** AI 답을 앱이 쓸 수 있는 모양으로 정리한다. 규칙에 어긋나면 undefined. */
export function readProposal(raw:unknown,f:MotionFacts):MotionProposal|undefined{
 const r=raw as Record<string,any>|undefined;
 const direction=motionDirection(r?.direction)?.id;
 if(!r||!direction||!directionAllowed(direction,f))return undefined;
 const title=[cut(r.title?.[0],24),cut(r.title?.[1],24)] as [string,string];
 const hooks=(Array.isArray(r.hooks)?r.hooks:[]).map((h:any)=>[cut(h?.[0],24),cut(h?.[1],24)] as [string,string]).filter(h=>h[0]&&h[1]&&backed(h.join(' '),f));
 // 대표 제목에 근거 없는 말이 있으면 다른 제목으로 바꾼다.
 if(!title[0]||!backed(title.join(' '),f)){const other=hooks.shift();if(!other)return undefined;title.splice(0,2,...other);}
 // 가격은 큰 가격판이 따로 말한다. 가격 없는 제목이 있으면 그것을 쓴다.
 if(!priced(title.join(' '))){const at=hooks.findIndex(h=>priced(h.join(' ')));if(at>=0){const [other]=hooks.splice(at,1);hooks.push([...title]);title.splice(0,2,...other);}}
 const line=(v:unknown,max:number)=>{const s=cut(v,max);return backed(s,f)?s:'';};
 const points=(Array.isArray(r.points)?r.points:[]).map((p:any)=>({label:cut(p?.label,18),value:cut(p?.value,14),text:cut(p?.text,30)}))
  .filter((p:MotionPoint)=>p.label&&!/가격|price/i.test(p.label)&&supportedNumbers([p.label,p.value].join(' '),f)&&supportedClaims(p.label,f)).map((p:MotionPoint)=>({...p,text:backed(p.text,f)?p.text:''})).slice(0,motionLimits.pointCount);
 if(points.length<2||direction==='number'&&!points.some((p:MotionPoint)=>/\d/.test(p.value)))return undefined;
 const parts=(Array.isArray(r.parts)?r.parts:[]).map((p:any)=>({name:cut(p?.name,14),text:cut(p?.text,24)}))
  .filter((p:{name:string;text:string})=>p.name&&supportedNumbers(p.name+' '+p.text,f)).slice(0,motionLimits.parts)
  .map((p:{name:string;text:string})=>({...p,given:givenPart(p.name,f)}));
 // 이미 나온 말을 스티커로 한 번 더 쓰지 않는다.
 const badge=priced(line(r.badge,motionLimits.badge)),repeated=!!badge&&[...title,...points.map((p:MotionPoint)=>p.label+p.value+p.text)].some(v=>squash(v).includes(squash(badge)));
 const scenes=[0,1,2].map(i=>cut(r.scenes?.[i],26)) as [string,string,string];
 if(scenes.some(s=>!s))return undefined;
 const second=motionDirection(r.second)?.id;
 const kinds=['price','parts','numbers','deadline','review','other'];
 const question=cut(r.ask?.question,60);
 const art=Object.fromEntries((['idea','scene','layout','type','palette','film'] as const).map(k=>[k,cut(r.art?.[k],motionLimits.art)])) as MotionArt;
 return {version:2,direction,reason:cut(r.reason,90),...(second&&second!==direction&&directionAllowed(second,f)?{second}:{}),title,hooks:hooks.filter(h=>h.join()!==title.join()).slice(0,motionLimits.hooks),
  eyebrow:line(r.eyebrow,motionLimits.eyebrow),sub:priced(line(r.sub,motionLimits.sub)),badge:repeated?'':badge,points,parts,scenes,
  ask:kinds.includes(r.ask?.kind)&&question?{kind:r.ask.kind,question}:{kind:'none',question:''},
  cta:motionCtas.includes(r.cta)?r.cta:'more',art,planned:r.planned==='local'?'local':'ai',
  ...(filmCameras.includes(r.camera)?{camera:r.camera as FilmCamera}:{}),...(filmPeople.includes(r.people)?{people:asksNobody(f.mood)?'none' as const:r.people as FilmPlan['people']}:{}),
  ...(Array.isArray(r.moves)&&r.moves.length===3&&r.moves.every((m:any)=>previewMoves.includes(m))?{moves:r.moves as FilmPlan['moves']}:{}),...(cut(r.note,90)?{note:cut(r.note,90)}:{})};
}

/** 글자를 걷어 낸 광고 사진을 움직이는 지시. 영상 주문 본문의 정해진 칸(장면 셋)에 나눠 담는다. */
export const posterFilmMark='[POSTER FILM]';
/** 카메라가 움직이는 영상이라는 표시. 영상 주문을 만들 때 '카메라 고정' 지시를 빼는 데 쓴다. */
export const movingCamera='The camera moves in this film.';
export function posterFilm(direction:MotionDirectionId,film:string,blocks:{role:string;x:number;y:number;w:number;h:number}[],camera:FilmCamera='hold',people?:FilmPlan['people']):[string,string,string]{
 const zone=(top:boolean)=>{const list=blocks.filter(b=>(b.y+b.h/2<.45)===top);if(!list.length)return '';
  const p=(n:number)=>Math.round(n*100);return `${p(Math.min(...list.map(b=>b.x)))}-${p(Math.max(...list.map(b=>b.x+b.w)))}% of the width and ${p(Math.min(...list.map(b=>b.y)))}-${p(Math.max(...list.map(b=>b.y+b.h)))}% of the height`;};
 const zones=[zone(true),zone(false)].filter(Boolean).join(', and ');
 const action=film.replace(/\s+/g,' ').trim()||motionDirection(direction)!.film;
 return [posterFilmMark+' '+action.slice(0,motionLimits.art)+(people==='none'?' No hand, finger or person appears at any moment.':''),
  camera!=='hold'?movingCamera+' It follows one smooth path as described, is already moving in the first half second, clearly enough to notice on a small phone, is back at exactly the opening framing by second 7 and then rests. The product itself stands still: same shape, parts, colours and count, never folded, opened, lifted, rotated or duplicated. The view turns at most 20 degrees to either side, so no side that is hidden in the photograph is ever shown. Nothing fades in and no new object drifts into the frame. The set is one real place from edge to edge: the top and bottom never turn into blurred bands, and no second, enlarged or blurred copy of the product ever shows behind, above or below it.'
  :(direction==='wipe'?'The change must be complete on screen: the dirt or damage visibly gives way across the whole surface in one continuous sweep, by second 5 everything in view is in its clean finished state, and it stays that way to the last frame. ':'')+'Timing: the action is already under way in the first half second and keeps going without a pause through all 8 seconds, large and lively enough to notice on a small phone; nobody appears only to touch something and leave.'+(direction==='explode'?'':' The product stays exactly where it is in the photograph, same size and angle: it is never folded, opened, assembled, rotated, slid, duplicated or replaced. The number of products never changes: nothing fades in, no second copy of anything appears, and no leaves, branches or other new objects drift into the frame. The camera holds the same composition from first frame to last.'),
  zones&&camera!=='hold'?`Graphics cover ${zones}. Behind them only plain background shows: when the product looks largest it still stays clear of those areas, and nothing falls or pours in from above.`
  :zones?`Graphics will cover ${zones}. Those areas stay empty background from first frame to last: no hand, food, liquid, hair, steam cloud, splash or product edge ever enters them, and nothing falls or pours in from above.`:'Keep the calm background areas calm.'];
}
/** 주문 본문에서 위 지시만 다시 꺼낸다. 원페이지 모션이 아니면 undefined. */
export function readPosterFilm(text:string){
 const at=text.indexOf(posterFilmMark);
 return at<0?undefined:text.slice(at+posterFilmMark.length).split('\n').slice(0,3).map(s=>s.replace(/^[\d.]+–[\d.]+s · /,'').trim()).join('\n');
}

/** AI를 쓸 수 없을 때의 제안. 고객이 적은 줄만 그대로 쓴다. */
export function localProposal(f:MotionFacts,direction?:MotionDirectionId):MotionProposal{
 const lines=f.points.split(/\n+/).map(s=>s.replace(/^[\s\-•·*✓✔]+/,'').trim()).filter(Boolean);
 const text=all(f);
 const pick:MotionDirectionId=direction&&directionAllowed(direction,f)?direction
  :reviewWords.test(f.points)?'review'
  :/청소|세차|세탁|수리|시공|인테리어|도배|clean|wash|repair/i.test(text)&&directionAllowed('wipe',f)?'wipe'
  :/세트|구성품|선물|\bset\b|bundle|gift/i.test(text)?'set'
  :/\d\s*(?:색|컬러|가지\s*색)|colou?rs/i.test(text)?'options'
  :/할인|세일|특가|sale/i.test(f.offer+f.name)?'offer'
  :/상담|교육|학원|법률|세무|병원|의원|컨설팅|consult|class|clinic/i.test(text)?'concern'
  :foodWords.test(text)?'living'
  :lines.filter(s=>/\d/.test(s)).length>=2?'number':'zoom';
 const points=(lines.length?lines:[f.name]).slice(0,3).map(line=>{
  const value=/\d[\d.,:]*\s?(?:[a-zA-Z%℃°]+|[가-힣]{1,2})?/.exec(line)?.[0]?.trim()??'';
  return {label:line.slice(0,18),value:pick==='number'?value.slice(0,14):'',text:''};
 });
 if(points.length<2)points.push({label:f.offer.slice(0,18)||f.name.slice(0,18),value:'',text:''});
 const words=f.name.trim().split(/\s+/),half=Math.ceil(words.length/2);
 const title:[string,string]=f.name.length<=14||words.length<2?[f.name.slice(0,24),(lines[0]??'').slice(0,24)]:[words.slice(0,half).join(' ').slice(0,24),words.slice(half).join(' ').slice(0,24)];
 // 음식·서비스처럼 쓰는 모습이 있어야 하는 것만 카메라를 세운다. 나머지는 상품이 주인공이다.
 const acted=!['zoom','options','explode','number','offer'].includes(pick)&&!asksNobody(f.mood);
 return {version:2,direction:pick,reason:'적어 주신 내용에 맞춰 골랐어요.',title,hooks:[],eyebrow:f.name.length<=20&&title[0]!==f.name?f.name:'',sub:'',badge:'',points,
  parts:pick==='explode'||pick==='gather'?lines.slice(0,5).map(s=>({name:s.slice(0,14),text:'',given:true})):[],
  scenes:acted?['실제 쓰는 모습','가까이 보여 주기','완성된 모습']:['상품 전체가 보여요','가까이 다가가요','다시 전체가 보여요'],camera:acted?'hold':'closer',people:acted?undefined:'none',moves:acted?['whole','action','whole']:['whole','closer','whole'],ask:{kind:'none',question:''},
  cta:pick==='concern'||pick==='steps'||pick==='wipe'?'book':'buy',art:{idea:'',scene:'',layout:'',type:'',palette:'',film:''},planned:'local'};
}
