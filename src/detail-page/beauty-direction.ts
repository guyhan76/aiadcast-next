import type {Block, DetailPage, Fact, SpecBlock} from './schema.ts';

// Motifs only. A reference campaign must never supply a different SKU's facts.
export const directions = {
  midnight: {name:'미드나이트 블루', light:'깊은 잉크 네이비, 실버 반사와 차가운 청색 후광', texture:'빛이 맺히는 매끈한 곡면과 한 점의 푸른 반사광', close:'파란빛이 투과하는 광학 유리와 원형 파문'},
  iris: {name:'라일락', light:'옅은 라일락과 자줏빛 굴절, 진주빛 확산광', texture:'부드러운 곡선과 윤기 있는 실크의 굴곡', close:'라일락빛 곡면과 빛의 결을 검보라 배경에 확대'},
  amber: {name:'블랙 골드', light:'검은 배경 위에 샴페인 골드 역광과 가느다란 금빛 윤곽', texture:'따뜻한 호박색 빛을 통과하는 미세한 반사 입자', close:'검은 공간에서 금빛 빛방울이 원본 용기를 감싸는 순간'},
  water: {name:'아이스 블루', light:'밝은 얼음빛 블루와 백색, 투명한 유리 굴절광', texture:'한 줄기 빛과 수면에 비친 잔물결', close:'맑은 수면과 젖은 유리, 빛의 프리즘을 배경으로'},
  satin: {name:'누드 새틴', light:'백색과 누드 베이지, 얇은 검은 선과 부드러운 자연광', texture:'새틴을 얇게 펼친 듯한 섬세한 표면', close:'원본의 정확한 색을 무채색 조명 아래 섬세하게 강조'},
} as const;
export type BeautyStyle = keyof typeof directions;
export function beautyStyle(name:string, request='', evidence=''):BeautyStyle {
  const palette: [BeautyStyle,RegExp][] = [
    ['iris',/라일락|라벤더|보라|퍼플|바이올렛|lilac|violet|purple/i],
    ['amber',/블랙\s*골드|골드|금빛|금색|호박색|gold|amber/i],
    ['midnight',/네이비|남색|딥\s*블루|다크\s*블루|미드나이트|navy|midnight/i],
    ['water',/아이스\s*블루|스카이\s*블루|하늘색|물빛|화이트\s*블루|ice blue/i],
    ['satin',/누드\s*베이지|누드\s*새틴|베이지\s*배경|nude satin/i],
  ];
  const asked = palette.find(([,pattern])=>pattern.test(request))?.[0];
  if (asked) return asked;
  if (/파운데이션|쿠션|컨실러|립스틱|색조|foundation|concealer|makeup/i.test(name)) return 'satin';
  if (/압솔뤼|압솔류|앱솔뤼|골드|오일|absolue|gold/i.test(name)) return 'amber';
  if (/크림|밤$|cream|balm/i.test(name)) return 'iris';
  if (/에센스|클라리피끄|토너|미스트|로션|essence|toner|lotion/i.test(name)) return 'water';
  if (/세럼|앰플|제니피끄|serum/i.test(name)) return 'midnight';
  return palette.find(([,pattern])=>pattern.test(name+' '+evidence))?.[0] ?? 'water';
}

const measure = /^[+−-]?\d{1,4}(?:[.,]\d+)?\s*(?:%|배|시간|주|일|분|초|년|위|[x×])$/i;
export const ingredient = /글루칸|펩타이드|히알루론|세라마이드|나이아신|비타민|레티놀|콜라겐|바이오틱|성분|추출물|스쿠알란|판테놀|발효물|병풀|살리실산|아데노신|마데카소사이드|히알루론산|감초|글리세린|아미노산|베타인|카페인|마이크로바이옴/i;
export const condition = /평가|비교|대상|표본|기관|시험\s*(방법|기간|일자)|기간|조건|출처|측정일|기준일|각주|기기|비교\s*대상/;
export function beautyGroup(f:Fact) {
  if (f.value && measure.test(f.value.trim()) && !condition.test(f.label) && f.label.length<=22) return 'measures';
  if (ingredient.test(f.label) && !condition.test(f.label)) return 'formula';
  return 'details';
}

// Recognise complete, unambiguous lines, never split off a threshold or a range.
export function beautyLines(description:string) {
  const pairs: {label:string;value:string}[]=[];
  for (const line of description.split(/\r?\n/)) {
    const t=line.trim();
    if (!t || t.length>110 || /[:：]|배송|가격|판매가|원[ \t]*$/.test(t)) continue;
    const pair=/^(.{1,24}?)\s+([+−-]?\d+(?:[.,]\d+)?\s*(?:%|배|시간|주|일|분|초|년|위))$/.exec(t);
    if (pair && !/최대|최소|이상|미만|초과|이하|에서|부터|[~–−\d-]$/.test(pair[1]) && measure.test(pair[2])) {
      pairs.push({label:pair[1].trim(),value:pair[2]});
      continue;
    }
    const duo=/^(.{1,24}?)\s+(?:[-–—·→])\s+(.{1,80})$/.exec(t);
    if (duo && ingredient.test(duo[1])) pairs.push({label:duo[1],value:duo[2]});
  }
  return pairs;
}

export const formulaLabel = '성분 화보';
export const packLabel = '제품과 핵심 수치';
export function beautyFacts(page:DetailPage, block:SpecBlock) {
  return page.product.facts.filter(f=>f.showInSpec!==false && f.value &&
    (!block.presentation || block.keys?.includes(f.key)));
}

/** Run once, never re-plan when opening a saved edit. The server and recovering client
 * use the same transformation. No extra generation or fabricated proof graphics. */
export function composeBeauty(page:DetailPage, request=''):DetailPage {
  if (page.campaign||page.product.category!=='beauty'||page.beautyStyle) return page;
  const style=beautyStyle(page.product.name,request,page.sourceDescription);
  const facts=[...page.product.facts];
  const labels=new Set(facts.map(f=>f.label.replace(/\s/g,'')));
  for(const f of beautyLines(page.sourceDescription??'')){
    const key=f.label.replace(/\s/g,'');
    if(labels.has(key)||facts.length>=40)continue;
    labels.add(key);
    let index=facts.length;
    while(facts.some(item=>item.key==='line-'+index))index++;
    facts.push({...f,key:'line-'+index,source:'상품 설명'});
  }
  const active=facts.filter(f=>f.value && f.showInSpec!==false);
  const groups=(name:string)=>active.filter(f=>beautyGroup(f)===name).map(f=>f.key);
  const measures=groups('measures'), formula=groups('formula'), details=groups('details');
  const blocks:Block[]=[];
  const chapter=(presentation:NonNullable<SpecBlock['presentation']>,keys:string[],title:string,id:string,image?:string):SpecBlock=>({
    id,type:'spec',presentation,keys,title:[title],...(image?{image}:{})
  });
  const hero=page.blocks.find(b=>b.type==='hero');
  const pack=page.images.find(p=>!p.text && p.role==='scene'&&p.alt===packLabel && p.id!==hero?.image);
  const original=page.images.find(p=>!p.text && p.role!=='scene');

  // Keep the existing spec ID for restore, editing and original-only projects.
  const still=page.beautyCampaign ? page.images.find(p=>!p.text && p.role==='scene' && p.alt===formulaLabel && p.id!==hero?.image) : undefined;
  const displayFormula=formula.length>1 || (!!page.beautyCampaign && formula.length===1);
  const split=measures.length>0 || displayFormula;
  const visibleDetails=split && !displayFormula && formula.length===1?[...formula,...details]:details;
  for(const b of page.blocks){
    if(split && b.type==='spec')continue;
    if(measures.length && b.type==='stats')continue;
    if (b.type==='buy' && page.beautyCampaign && !/(?:CTA|구매\s*유도|구매\s*버튼).{0,8}(?:없이|제외|금지|빼)/i.test(request)) {
      blocks.push({...b,actionText:page.product.offer.price!=null?'지금 구매하기':'제품 선택하기'});
    } else blocks.push(b);
  }
  const insertBeforeBuy=(b:Block)=>{
    const at=blocks.findIndex(v=>v.type==='buy'||v.type==='outro');
    blocks.splice(at<0?blocks.length:at,0,b);
  };
  if(measures.length){
    const slot=blocks.findIndex(b=>b.type==='features'||b.type==='scenes'||b.type==='gallery'||b.type==='spec'||b.type==='buy');
    const skin=active.filter(f=>measures.includes(f.key)&&/피부|보습|진정|주름|탄력|광채|장벽/.test(f.label));
    const title=skin.length>=2?'숫자로 보는 피부 변화':measures.length===1?'제품의 핵심 수치':'숫자로 보는 제품 특징';
    const placed=chapter('measures',measures,title,'beauty-results',pack?.id??original?.id);
    blocks.splice(slot<1?1:slot,0,placed);
  }
  if(displayFormula){
    const at=blocks.findIndex(b=>b.type==='scenes'||b.type==='gallery'||b.type==='buy');
    blocks.splice(at<0?blocks.length:at,0,chapter('formula',formula,page.beautyCampaign?'핵심 성분':'주요 성분과 역할',visibleDetails.length?'beauty-formula':'spec',still?.id));
  }
  if(split && visibleDetails.length){
    const notes=measures.length?active.filter(f=>visibleDetails.includes(f.key)&&condition.test(f.label)).map(f=>f.key):[];
    if(notes.length){
      const at=blocks.findIndex(b=>b.id==='beauty-results');
      blocks.splice(at+1,0,chapter('notes',notes,'측정 및 비교 기준','beauty-notes'));
    }
    const rest=visibleDetails.filter(k=>!notes.includes(k));
    if(rest.length)insertBeforeBuy(chapter('details',rest,'제품 정보','spec'));
  }
  if(!split && active.length && !blocks.some(b=>b.type==='spec'))insertBeforeBuy(chapter('details',active.map(f=>f.key),'제품 정보','spec'));
  return {...page,beautyStyle:style,product:{...page.product,facts},blocks};
}
