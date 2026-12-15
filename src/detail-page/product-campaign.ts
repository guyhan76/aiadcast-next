import {imageRecipes} from '../image-skills.ts';
import type {Category, DetailPage, Fact, SpecBlock} from './schema.ts';
import type {Direction} from './beauty-campaign.ts';

// IDs sent on the wire are restricted to roles from the local storyboard.
const hero = ['premium-product','floating-product','low-angle','studio-product'];
const detail = ['macro','closeup','fabric-texture','depth-layers'];
const use = ['contextual-use','lifestyle-product','pov','closeup'];
const clean = ['studio-product','flatlay','packshot','premium-product'];
const groups: [string[], string[]][] = [
  [['대표 장면','러닝화 화보','제품 전체','책상 위 설치 모습'],hero],
  [['모델과 상품'],['fashion-portrait','action-pose','cinematic-portrait']],
  [['러닝 장면'],['action-pose','freeze-frame','low-angle']],
  [['착화 실루엣','끈과 착용감'],['closeup','low-angle','freeze-frame']],
  [['형태와 마감','갑피 마감','중창 측면','소재와 구조','접지면','받침대와 마감','마감','제품 표시','화면과 테두리'],detail],
  [['제품 정물','포장 정면','PBP 화면 분할','측면 실루엣','구성 확인'],clean],
  [['사용 모습','사용 환경','사용 공간','실제 작업 환경','급여 공간','보관 장면','음악 감상','휴대 장면','러닝 환경'],use],
];
const catalog = new Map(imageRecipes.map(r=>[r.id,r.instruction]));
const roles = new Map(groups.flatMap(([keys,ids]) => keys.map(k=>[k, ids] as const)));
const lighting = ['studio-key-fill','dramatic-shadow','golden-hour','backlighting-glow','natural-window-light','spot-light','blue-hour','colored-gel'];
export function productMenu(role:string) {
  return {primary:(roles.get(role) ?? []).filter(k=>catalog.has(k)),accent:lighting.filter(k=>catalog.has(k))};
}
export function shotInstructions(role:string,hint?:Direction) {
  const menu=productMenu(role);
  const first=hint?.primary && menu.primary.includes(hint.primary) ? hint.primary : menu.primary[0];
  const light=hint?.accent && menu.accent.includes(hint.accent) ? hint.accent :
    first==='macro'?'studio-key-fill':first==='action-pose'?'golden-hour':'dramatic-shadow';
  return [catalog.get(first),catalog.get(light)].filter(Boolean).join(' ');
}

export function isRunningShoe(category:Category, name:string, description='') {
  return (category==='sports' || category==='fashion') &&
    /러닝\s*(?:화|슈즈)|런닝\s*화|마라톤화|보메로|running\s+shoes?|레이싱화|(?:카본|탄소\s*섬유)\s*플레이트.{0,35}(?:아웃솔|착화감|중창)/is.test(name+'\n'+description);
}

// Preserve the whole expression. Never split a range, a condition or a sentence
// into a lone number. An arbitrary sentence stays available to the copy planner.
const measure=/^\d+(?:[.,]\d+)?\s*(?:kg|g|mg|mm|cm|m|ml|L|Hz|Wh|mAh|W|인치|시간|분|매|개|겹|단|층)$/iu;
const measurementLabel=/^(?:한\s*짝\s*)?(무게|중량|드롭|높이\s*차|앞꿈치(?:\s*높이)?|뒤꿈치(?:\s*높이)?|전족부|후족부|굽\s*높이|용량|내용량|소비전력|주사율|화면\s*크기|배터리\s*용량|길이|두께|폭|가로|세로|높이|수량|구성\s*수량)$/u;
export function productLine(s:string){
  const m=/^(.{1,12}?)\s+(\d.*)$/.exec(s);
  if(m && measurementLabel.test(m[1]) && measure.test(m[2]))return {label:m[1],value:m[2]};
  const part=/^(메시 갑피|갑피|카본 플레이트|탄소 섬유 플레이트|중창|탄성 폼|쿠션 폼|밑창|고무 패치|아웃솔|안감|겉감|원터치 뚜껑|필터|원단)\s*[-–—·→]\s*(.{1,60})$/.exec(s);
  return part ? {label:part[1],value:part[2]} : undefined;
}

const partName=/(?:갑피|플레이트|중창|폼|밑창|아웃솔|패치|밴드|안감|겉감|뚜껑|필터|원단|모터|소재|마감|센서|핸들|커버|손잡이)$/;
export function productGroups(facts:Fact[]) {
  const rows=facts.filter(f=>f.showInSpec!==false && f.value);
  const unique=(f:Fact)=>rows.filter(g=>g.label.replace(/\s/g,'')===f.label.replace(/\s/g,'')).length===1;
  // Keep forefoot and heel together. A drop is shown only when supplied, never inferred.
  const feet=rows.filter(f=>/^(앞꿈치|뒤꿈치)(?:\s*높이)?$/.test(f.label) && /^\d+(?:\.\d+)?\s*mm$/i.test(f.value!) && unique(f));
  const heights=feet.length===2 && feet[0].label[0]!==feet[1].label[0]?feet:[];
  const numbers=rows.filter(f=>!heights.includes(f) && measurementLabel.test(f.label) && measure.test(f.value!) && f.value!.length<=10 && unique(f)).slice(0,3);
  const parts=rows.filter(f=>partName.test(f.label) && f.label.length<=14 && f.value!.length<=60 && unique(f)).slice(0,6);
  const highlights=numbers.length>=2?numbers:[];
  const components=parts.length>=2?parts:[];
  return {highlights,components,heights,other:rows.filter(f=>!highlights.includes(f)&&!components.includes(f)&&!heights.includes(f))};
}

export function productAction(category:Category, facts:Fact[], request:string, shoe:boolean) {
  if (/(?:CTA|구매\s*(?:유도|버튼)|행동\s*유도).{0,10}(?:없이|금지|제외|빼|없음|말아)/i.test(request)) return '';
  if ((shoe||category==='fashion') && facts.some(f=>f.value && /^(?:사이즈|크기|치수|신발 사이즈)$/.test(f.label))) return '내 사이즈 선택하기';
  return facts.some(f=>f.value && /^(구성|옵션|색상)$/.test(f.label))?'옵션 선택하기':'제품 선택하기';
}

// Keyed editorial sections share the original facts with the existing editor.
export function composeProduct(page:DetailPage,request:string):DetailPage {
  if(!page.productCampaign || page.blocks.some(b=>b.type==='spec' && b.keys))return page;
  const {highlights,components,heights,other}=productGroups(page.product.facts);
  const spec=(id:string,title:string,rows:Fact[]):SpecBlock=>({id,type:'spec',keys:rows.map(f=>f.key),title:[title]});
  const shoe=isRunningShoe(page.product.category,page.product.name,page.sourceDescription);
  const blocks:DetailPage['blocks']=page.blocks.filter(b=>b.type!=='spec').map(b=>b.type==='buy'?
    {...b,actionText:productAction(page.product.category,page.product.facts,request,shoe),facts:!other.length&&!highlights.length&&!components.length&&!heights.length}:b);
  if(highlights.length)blocks.splice(1,0,spec('product-highlights','핵심 사양',highlights));
  if(components.length) {
    const detail=blocks.findIndex(b=>b.type==='features' && b.items.some(it=>page.images.some(im=>im.id===it.image && im.alt==='소재와 구조')));
    const at=detail<0 ? blocks.findIndex(b=>['features','gallery','scenes','buy'].includes(b.type)) : detail+1;
    blocks.splice(at,0,spec('product-parts',shoe?'발을 받쳐 주는 구조':'소재와 구조',components));
  }
  if(heights.length)blocks.splice(blocks.findIndex(b=>b.type==='buy'),0,spec('product-heights','앞뒤 높이',heights));
  if(other.length)blocks.splice(blocks.findIndex(b=>b.type==='buy'),0,spec('spec','상품 정보',other));
  return {...page,blocks};
}
