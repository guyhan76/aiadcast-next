import type {Category, DetailPage} from './schema.ts';
import {beautyStyle, directions, packLabel} from './beauty-direction.ts';
import {applyDirection, hintFor, benefitLabel, benefitMotif, formulaLabel, hasActives, hasMeasures, type Direction} from './beauty-campaign.ts';
import {isRunningShoe, shotInstructions} from './product-campaign.ts';
import {sceneBriefs} from './full-make.ts';

// Local shot planning. No additional provider request and no invented specification.
export type Shot = {label: string; brief: string; format: '4:5' | '1:1'};
export const excludesPeople = (s: string) =>
  /(?:사람|인물|모델|얼굴|인체|남성|여성)(?!(?:[^,.!?\n]{0,9})(?:주름|잡티|기미|그림자|메이크업|주근깨)\s*없)[^,.!?\n]{0,9}(?:없|제외|금지|빼|지\s*마|않|말아|불필요|필요\s*없)|(?:no|without)\s+(people|models?|faces?)\b/i.test(s);
export const wantsModel = (s: string) => !excludesPeople(s) &&
  /인물|모델(?!명|번호|링)|(?:여성|남성|여자|남자).{0,15}(?:적용|등장|사진|보여|연출)|\b(?:female|male)\s+model\b/i.test(s);
export function recommendedShots(originals: number, request = '') {
  return originals < 1 ? 0 : Math.max(wantsModel(request) ? 1 : 0, 5 - originals);
}

export function supportsSplitScreen(evidence: string) {
  const lines = evidence.split(/[\n。;]/).filter(line => /\bPBP\b/i.test(line));
  return !!lines.length && !lines.some(s => /미지원|비지원|지원\s*안|미제공|불가|안\s*됨|없|제외|지원하지|미확인|확인\s*필요|아님|불명|불확실|미정|[:：]\s*(?:X|N|false)\b|[?？]|\b(?:no|not|unsupported|unknown|false|without|optional)\b/i.test(s));
}

type Plan = {productCampaign?:boolean; art?:Direction[]; name: string; category: Category; request: string; evidence: string};
type Cut = [string, string];

function picks(p: Plan): Cut[] {
  const e = p.evidence;
  if (p.productCampaign && isRunningShoe(p.category,p.name,e)) {
    const only=excludesPeople(p.request)||/제품\s*만|상품\s*만|제품\s*단독|손.{0,6}(?:없이|제외|금지)/.test(p.request);
    return [
      ['러닝화 화보','신발 전체를 화면 너비의 약 85%로, 아스팔트 위 대각선 구도. 원본 강조색의 빛 궤적과 짙은 배경. 발끝과 뒤축을 자르지 않는다. 사람·손 금지.'],
      only ? ['러닝 환경','새벽 트랙의 곡선과 긴 그림자. 출발선 위에 제품만 놓는다.'] :
        ['러닝 장면','도심의 아침빛에 같은 신발을 착용한 성인 러너의 전신을 측면에서 포착. 자연스러운 양발과 관절, 배경만 흐르게.'],
      ['소재와 구조','확인된 소재와 중창의 경계에 사선광을 비춘 매크로. 사진에 보이는 외부만 묘사한다. 내부·분해 구조를 만들지 않는다. 사람·손 금지.'],
      only ? ['측면 실루엣','중립 배경에서 신발 전체의 곡선과 접지선을 강조한 낮은 측면 구도.'] :
        ['착화 실루엣','한 발이 지면을 미는 순간을 발목 아래에서 크게 포착. 해부학과 접지 그림자가 자연스럽게.'],
      ['접지면','바닥이 보이는 원본이 있으면 그 고무 패턴을 그대로 확대. 없으면 측면에서 지면에 닿는 가장자리만. 사람·손 금지.'],
      only ? ['갑피 마감','위에서 내려다본 원본의 갑피와 끈 직조만 보이게.'] :
        ['끈과 착용감','같은 신발을 착용한 발등 위에서 촬영. 원본에 끈이 보이면 끈을 조이는 손, 아니면 발등 소재에 초점.'],
    ];
  }
  if (/모니터|monitor/i.test(p.name)) return [
    ['책상 위 설치 모습', '정면의 작업 책상에 모니터 한 대. 가로 폭과 받침대를 프레임 안에 전부 담아 설치 공간감을 보여준다'],
    supportsSplitScreen(e)
      ? ['PBP 화면 분할', '모니터 외곽은 그대로 두고 화면 안에서만 문서와 차트를 좌우 두 창으로 구분한다. 장식 텍스트는 없다']
      : ['화면과 테두리', '정면에서 화면과 베젤이 한눈에 보이는 구성. 원본의 화면비를 유지한다'],
    ['받침대와 마감', '제공된 각도에서 확인되는 받침과 표면만 자세히. 없는 단자, 버튼, 뒷면은 추정하지 않는다'],
    ['실제 작업 환경', '작업 공간을 넓게 보이는 환경 컷. 모니터가 책상 위에 놓이는 모습을 보여 준다'],
  ];
  if (/러닝화|런닝화|보메로|신발|운동화|running shoes?/i.test(p.name)) return [
    ['러닝 장면', '트랙 출발선의 낮은 시점, 원본에서 보이는 신발 측면이 주인공. 좌우 로고를 뒤집지 않는다'],
    ['갑피 마감', '원본에서 보이는 갑피 소재와 끈의 마감. 단면을 그리거나 구조를 추가하지 않는다'],
    ['중창 측면', '제공한 각도의 중창 옆선과 두께. 내부 구조와 밑창 바닥면을 추정하지 않는다'],
    ['착화 실루엣', '원래 각도에서 바라본 착화 장면, 바닥면과 그림자가 자연스럽게 맞닿는 구도'],
  ];
  if (/사료|반려동물/.test(p.name)) return [
    ['포장 정면','사료 포장 전체를 정면에서'], ['제품 표시','포장에 있는 기존 로고와 인쇄 디테일'],
    ['급여 공간','반려동물 식기 곁에 놓인 제품 포장. 내용물은 추정하지 않는다'], ['보관 장면','실내 보관 장소의 밀봉된 제품'],
  ];
  if (/이어폰|헤드폰/.test(p.name)) return [
    ['제품 전체','원본과 같은 각도로 제품을 선명하게'], ['마감','착용면 중 사진에 보이는 부분만 확대'],
    ['음악 감상','일상에서 음악을 듣는 장면'], ['휴대 장면','외출 전 휴대하는 모습. 부속품을 추가하지 않는다'],
  ];
  return sceneBriefs(p.category, '').map((brief, i) => [
    ['대표 장면', '형태와 마감', '사용 모습', '사용 환경'][i], brief,
  ]);
}

function beautyShots(p:Plan,count:number):Shot[] {
  const style=beautyStyle(p.name,p.request,p.evidence);
  const d=directions[style], model=wantsModel(p.request);
  const noHands=excludesPeople(p.request)||/손.{0,9}(?:없이|빼|제외|금지|말아)/.test(p.request);
  const facts=p.evidence.split('\n').filter(t=>t && !/가격|판매가|배송|원$/.test(t));
  const detail=facts.find(t=>/텍스처|제형|고밀도|수분|입자|캡슐|펄|보습|발림|광채|커버|마무리|발색/.test(t));
  const proof=hasMeasures(p.evidence);
  const active=facts.filter(hasActives).join(' · ');
  const modelLine=p.request.split(/[\n;。]|(?<=[.!?])\s+/).find(wantsModel)?.slice(0,150);
  const casting=[modelLine, /(?:\d+\s*(?:대|세|살)|중년|청년|시니어)/.test(modelLine??'')?'':'30대 초반', /한국|동양|서양|미국|유럽|외국|일본|아시아|국적|인종|흑인|백인|동남아/.test(p.request)?'':'한국인'].filter(Boolean).join(' ');
  const concern:Cut=[benefitLabel,benefitMotif(p.name+' '+p.evidence)+'. 광고용 비유를 화면 전체에 연출. 임상 사진·피부 단면·도식·전후 비교 금지.'];
  const texture:Cut=['제형과 질감',d.texture+'. '+(detail?'제공된 제형 단서에 맞는 매크로. 내용물의 물성과 빛이 주인공.':'내용물 추정 없이 용기의 표면과 반사만 확대.')];
  const formula:Cut=[formulaLabel,'제공 성분의 특징을 서로 다른 질감과 빛으로 구성한 한 장의 성분 정물. 실험 결과나 분자 구조를 그리지 않는다.'];
  const shot:Cut[]=[
    model?['모델과 상품',casting+' 성인 한 명. 부드러운 미소와 맑은 윤광, 눈가와 입가에 거친 음영 없이 확산광. 얼굴은 오른쪽, 왼쪽 아래에 정면 라벨이 선명한 본품.']:
      ['대표 제품 화보','본품 하나가 중심. 용기 전체와 반사면, 뒤쪽 후광으로 실루엣 강조.'],
    proof?[packLabel,'수치용 정면 정물. 본품 높이 76%, 중앙 폭 34% 이내. 좌우 각각 31%는 단순한 여백. 숫자 금지.']:concern,
    texture,
    noHands||/제품만|상품만|제품\s*단독/.test(p.request)?['빛과 소재',d.close+'. 낮은 시점으로 용기의 옆선과 배경이 이어지는 장면.']:
      ['사용 장면',d.close+(model?'. 첫 모델과 일관된 피부 톤. ':'. 얼굴을 보이지 않고 손과 제품만. ')+(detail?'제품 사용 부위와 손끝을 가까이, 입력한 사용감에 맞는 한 순간.':'손끝으로 본품을 들어 보이는 클로즈업.')],
  ];
  if(active) shot.push(formula);
  if(proof) shot.push(concern);
  if(shot.length<6) shot.push(['마무리 화보','본품이 실루엣을 드러내는 대각선 구도, 얕은 반사면 위에 용기 전체와 로고를 선명하게.']);
  if(shot.length<6) shot.push(['패키지와 마감','원본의 라벨과 모서리 마감을 극적으로 보여주는 사선 측광.']);
  return shot.slice(0,count).map(([label,brief],i)=>{
    const human=i===0&&model||label==='사용 장면';
    const info=label===formulaLabel?active:label===benefitLabel?facts[0]:i===2||i===3?detail:'';
    const wishes=p.request.split(/[\n;。]|(?<=[.!?])\s+/).filter(t=>human ? (i!==0 || !model || t!==modelLine) : !wantsModel(t)).join(' ');
    const hint=hintFor(p.art,label,i);
    const text=[d.light+'.',human?'제품 사용 전후 비교 금지.':'사람·손·얼굴 금지.',
      '라벨·형태 보존. 새 글자·부속품 금지.',applyDirection(label,hint,style),brief,
      hint?.visual?'구도와 반사광 묘사 '+hint.visual:'',
      info?'상품 단서 '+info.slice(0,85):'',wishes?'판매자 요청 '+wishes:''].filter(Boolean).join(' ');
    return {label,brief:text.slice(0,540),format:human||i===0?'4:5':'1:1'};
  });
}

export function storyboard(p: Plan, count: number): Shot[] {
  if (p.category === 'beauty') return beautyShots(p,count);
  const clauses = p.request.split(/[\n;。]|(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const exclude = /금지|제외|말아|지\s*마|없이|빼|보이지|않|노출\s*금|절대|no\s/i;
  const onlyProduct = /제품\s*만|상품\s*만|제품\s*단독/.test(p.request);
  const model = wantsModel(p.request) && !onlyProduct;
  const noPeople = !model && (onlyProduct || excludesPeople(p.request) ||
    clauses.some(s => exclude.test(s) && /사람|인물|모델|얼굴|손|인체/.test(s)));
  const wishes = [...clauses.filter(s => exclude.test(s)), ...clauses.filter(s => !exclude.test(s))].join(' ');
  const product = p.evidence.split('\n').filter(s => s.trim() && !/배송|가격|판매가|[\d,]+\s*원/.test(s));
  const used = new Set<string>();
  return picks(p).slice(0, count).map(([label, direction], i) => {
    if (model && i === 0) {
      const casting = clauses.find(s => wantsModel(s))?.slice(0,150) ?? '';
      label = '모델과 상품';
      direction = '첫 장면. ' + casting + ' 요청한 성인 모델 한 명과 원본 상품을 한 프레임에 선명하게 담는다. ' +
        '사용 장면을 자연스럽게 연출하고 로고와 형태를 보존한다.';
    }
    if (noPeople && /모델|가족|한국인|사람|손에|손끝|착화|착용|사용하는|즐기는/.test(direction.replace('사람·손 금지.', ''))) {
      label = i < 2 ? '제품 정물' : '사용 공간';
      direction = i < 2 ? '원본 각도의 제품 전체 정물' : '실제 사용 장소에 제품만 놓은 장면';
    }
    const keywords = label.toLowerCase().split(/\s+/);
    const fact = product.find(t => keywords.some(k => k.length > 1 && t.toLowerCase().includes(k))) ?? product.find(t => !used.has(t)) ?? '';
    used.add(fact);
    if(p.productCampaign) {
      const hint=hintFor(p.art,label,i);
      const human=noPeople?'사람·손·얼굴 금지.':model&&i>0?'첫 컷 외에는 얼굴을 빼고 상품 중심.':'';
      const text=[human,'원본과 동일한 색·형태·로고 방향. 좌우 반전, 없는 단면·성능·구성품·문자 금지.',
        direction,hint?.visual,shotInstructions(label,hint),wishes && '판매자 요청 '+wishes.slice(0,130),
        fact && '상품 단서 '+fact.slice(0,75)].filter(Boolean).join(' ');
      return {label,brief:text.slice(0,540),format:i===0&&p.category!=='tech'?'4:5':'1:1'};
    }
    const prefix = [direction, model && i !== 0 ? '모델 출연은 첫 컷에만 적용. 이 컷은 제품 중심으로 구성한다.' : '', noPeople ? '사람·손·얼굴 금지.' : '', '자료에 없는 성능·단면·부속품 금지.', fact && '상품 맥락: ' + fact.slice(0,90)].filter(Boolean).join(' ');
    return {label, brief: (prefix + (wishes ? ' 판매자 요청: ' + wishes : '')).slice(0,540),
      format: i === 0 && p.category !== 'tech' ? '4:5' : '1:1'};
  });
}

// Explicit evidence matches only. Generic marketing copy never forces a remap.
const topics = [
  /PBP|화면\s*분할|분할\s*작업/i, /HDR/i, /갑피/, /중창|미드솔/, /밑창/,
  /\d+\s*개\s*(구성|세트)|세트\s*구성/, /손등|덜어\s*바/, /스탠드|받침대/,
];
export function photoMismatch(title: string, selected: string, alternatives: string[]) {
  return topics.some(re => re.test(title) && !re.test(selected) && alternatives.some(alt => re.test(alt)));
}

/** Fixed diagram, not a simulated product photo. Never derive support from a shot. */
export function withDemonstration(page: DetailPage): DetailPage {
  const evidence = [page.sourceDescription, ...page.product.facts.filter(f => f.value).map(f => f.label + ': ' + f.value)].join('\n');
  const source = page.images.find(p => p.role !== 'scene' && !p.text);
  if (!source || page.product.category !== 'tech' || !supportsSplitScreen(evidence)
     || !/모니터|디스플레이|monitor/i.test(page.product.name)
     || page.blocks.some(b => b.id === 'pbp' || b.type === 'demo')
     || /(?:pbp|분할|시연|모션).{0,14}(?:제외|금지|빼|없이|말아|않)/i.test(page.input?.request ?? '')) return page;
  const blocks = [...page.blocks];
  const at = blocks.findIndex(b => ['scenes','gallery','spec','buy'].includes(b.type));
  blocks.splice(at < 1 ? 1 : at, 0, {
    id: 'pbp', type: 'demo', illustration: 'pbp', title:['두 입력을', '[[한 화면에 나란히]]'],
    image: source.id, eyebrow:'PBP', focus:{x:50,y:50}, zoom:1.2, seconds:4,
  });
  return {...page, blocks};
}
