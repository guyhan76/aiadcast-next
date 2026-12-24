// 원페이지 모션의 연출 13가지. 고객이 고르지 않아도 AI가 상품 정보로 하나를 정하고, 고객은 바꿀 수 있다.
// 화면과 서버가 같은 규칙을 쓴다: 고객이 주지 않은 숫자·할인·후기는 어떤 연출에서도 만들지 않는다.
export const motionDirectionIds=['explode','gather','living','zoom','wipe','number','compare','steps','concern','set','options','offer','review'] as const;
export type MotionDirectionId=typeof motionDirectionIds[number];
/** 앱이 그리는 방식. living 만 AI 영상을 쓴다. */
export type MotionScene='layers'|'camera'|'wipe'|'cards'|'video';
export type MotionDirection={id:MotionDirectionId;scene:MotionScene;ko:string;en:string;when:string};
const d=(id:MotionDirectionId,scene:MotionScene,ko:string,en:string,when:string):MotionDirection=>({id,scene,ko,en,when});
export const motionDirections:readonly MotionDirection[]=[
 d('explode','layers','속을 나눠 보여 주기','Show what is inside','physical parts or layers separate. Electronics, furniture, shoes, tools whose construction is the selling point, never food, cosmetics or services'),
 d('gather','layers','재료를 모아 보여 주기','Bring the ingredients together','ingredients fall together into the finished food or drink'),
 d('living','video','살아있는 장면으로 보여 주기','Make the scene come alive','steam, water, light or breeze moves around the subject. Hot food, drinks, skincare, places where mood sells'),
 d('zoom','camera','디테일을 크게 보여 주기','Zoom in on the details','the camera moves to two or three visible details. Bags, clothes, jewellery, finishes and materials'),
 d('wipe','wipe','전후를 비교해 보여 주기','Show before and after','a dirty or worn state is wiped into the finished state. Cleaning, car wash, repair, construction. Never medical, beauty, diet or skin results'),
 d('number','cards','숫자를 크게 보여 주기','Make the numbers big','the customer gave measured figures that are the reason to buy'),
 d('compare','camera','종류를 나란히 비교하기','Compare the types','two to four types of the same thing and how to choose between them'),
 d('steps','cards','순서대로 안내하기','Walk through the steps','the customer described an order of use or service: consult, visit, finish'),
 d('concern','cards','고민에 답하기','Answer a worry','advice, education, legal, medical or other professional services: one worry and the honest answer'),
 d('set','camera','구성품을 펼쳐 보여 주기','Lay out the set','a gift set, bundle or kit where the contents are the value'),
 d('options','camera','색상·옵션을 바꿔 보여 주기','Switch colours and options','the customer listed two or more colours or models'),
 d('offer','cards','혜택과 마감을 크게 보여 주기','Lead with the offer','a real discount, price or closing date supplied by the customer is the main news'),
 d('review','cards','실제 후기로 보여 주기','Lead with real reviews','the customer supplied the actual words of a review'),
];
export const motionDirection=(id:unknown)=>motionDirections.find(m=>m.id===id);

export type MotionFacts={name:string;points:string;offer:string;mood:string};
export type MotionPoint={label:string;value:string;text:string};
export type MotionPart={name:string;text:string;given:boolean};
export type MotionAsk={kind:'none'|'price'|'parts'|'numbers'|'deadline'|'review'|'other';question:string};
export type MotionTheme={dark:boolean;accent:string};
export const motionCtas=['buy','book','more'] as const;
export type MotionProposal={
 version:1;direction:MotionDirectionId;reason:string;second?:MotionDirectionId;
 title:[string,string];points:MotionPoint[];parts:MotionPart[];scenes:[string,string,string];
 ask:MotionAsk;cta:typeof motionCtas[number];theme:MotionTheme;still:string;planned:'ai'|'local';
};
export const motionLimits={name:80,points:2000,offer:80,mood:600,photos:4,title:16,label:14,value:12,text:24,parts:5,pointCount:4} as const;

const all=(f:MotionFacts)=>[f.name,f.points,f.offer].join('\n');
const restricted=/병원|의원|치과|피부과|성형|시술|한의원|다이어트|체중\s*감량|주름|여드름|탈모|화장품|세럼|앰플|크림|건강기능|영양제|clinic|dermat|surgery|weight\s*loss|skincare|serum/i;
const offerWords=/할인|세일|특가|쿠폰|증정|증정품|사은품|1\s*\+\s*1|무료|까지|마감|\d\s*(?:만\s*)?원|%|sale|\boff\b|free|coupon|[$₩]\s*\d/i;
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
const squash=(s:string)=>s.toLowerCase().replace(/[\s·\-_/]/g,'');
export const givenPart=(name:string,f:MotionFacts)=>name.length>1&&squash(all(f)).includes(squash(name));

const cut=(v:unknown,max:number)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max):'';
/** AI 답을 앱이 쓸 수 있는 모양으로 정리한다. 규칙에 어긋나면 undefined. */
export function readProposal(raw:unknown,f:MotionFacts):MotionProposal|undefined{
 const r=raw as Record<string,any>|undefined;
 const direction=motionDirection(r?.direction)?.id;
 if(!r||!direction||!directionAllowed(direction,f))return undefined;
 const title=[cut(r.title?.[0],24),cut(r.title?.[1],24)] as [string,string];
 if(!title[0]||!supportedNumbers(title.join(' '),f))return undefined;
 const points=(Array.isArray(r.points)?r.points:[]).map((p:any)=>({label:cut(p?.label,18),value:cut(p?.value,14),text:cut(p?.text,30)}))
  .filter((p:MotionPoint)=>p.label&&supportedNumbers([p.label,p.value,p.text].join(' '),f)).slice(0,motionLimits.pointCount);
 if(points.length<2||direction==='number'&&!points.some((p:MotionPoint)=>/\d/.test(p.value)))return undefined;
 const parts=(Array.isArray(r.parts)?r.parts:[]).map((p:any)=>({name:cut(p?.name,14),text:cut(p?.text,24)}))
  .filter((p:{name:string;text:string})=>p.name&&supportedNumbers(p.name+' '+p.text,f)).slice(0,motionLimits.parts)
  .map((p:{name:string;text:string})=>({...p,given:givenPart(p.name,f)}));
 const scenes=[0,1,2].map(i=>cut(r.scenes?.[i],26)) as [string,string,string];
 if(scenes.some(s=>!s))return undefined;
 const second=motionDirection(r.second)?.id;
 const kinds=['price','parts','numbers','deadline','review','other'];
 const question=cut(r.ask?.question,60);
 const accent=/^#[0-9a-f]{6}$/i.test(r.theme?.accent)?r.theme.accent.toLowerCase():'#ffd84a';
 return {version:1,direction,reason:cut(r.reason,90),...(second&&second!==direction&&directionAllowed(second,f)?{second}:{}),title,points,parts,scenes,
  ask:kinds.includes(r.ask?.kind)&&question?{kind:r.ask.kind,question}:{kind:'none',question:''},
  cta:motionCtas.includes(r.cta)?r.cta:'more',theme:{dark:r.theme?.dark!==false,accent},still:cut(r.still,900),planned:r.planned==='local'?'local':'ai'};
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
 const meta=motionDirection(pick)!;
 const points=(lines.length?lines:[f.name]).slice(0,4).map(line=>{
  const value=/\d[\d.,:]*\s?(?:[a-zA-Z%℃°]+|[가-힣]{1,2})?/.exec(line)?.[0]?.trim()??'';
  return {label:line.slice(0,18),value:pick==='number'?value.slice(0,14):'',text:''};
 });
 if(points.length<2)points.push({label:f.offer.slice(0,18)||f.name.slice(0,18),value:'',text:''});
 const words=f.name.trim().split(/\s+/),half=Math.ceil(words.length/2);
 const title:[string,string]=f.name.length<=14||words.length<2?[f.name.slice(0,24),(lines[0]??'').slice(0,24)]:[words.slice(0,half).join(' ').slice(0,24),words.slice(half).join(' ').slice(0,24)];
 return {version:1,direction:pick,reason:'적어 주신 내용에 맞춰 골랐어요.',title,points,
  parts:meta.scene==='layers'?lines.slice(0,5).map(s=>({name:s.slice(0,14),text:'',given:true})):[],
  scenes:['상품 전체','장점 하나씩','정리와 버튼'],ask:{kind:'none',question:''},
  cta:pick==='concern'||pick==='steps'||pick==='wipe'?'book':'buy',theme:{dark:true,accent:'#ffd84a'},still:'',planned:'local'};
}
