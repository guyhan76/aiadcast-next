import type {Category} from './schema.ts';
import {effectInfo, heroEffectIds, type ActionFx, type HeroMotion} from './effects.ts';

// 분위기 효과 자동 선택. 모두 코드(CSS)로 그리는 효과라 생성 비용(크레딧)이 들지 않는다.
// - 첫 화면(후킹): 상품명·설명·정보의 키워드 점수 → 업종 기본값 순으로 고른다. 상품명은 3배 가중.
// - 구매 유도(행동): 행사·시즌 키워드가 있을 때만 하나 고른다. 없으면 효과를 넣지 않는다.
// 판매자는 언제든 다른 효과나 '없음'으로 바꿀 수 있다(effectOptions 순서대로 보여 준다).
// 산만함 방지: 한 페이지에 분위기 효과는 최대 2개(첫 화면 1 + 구매 유도 1), 규칙은 rules.ts 에서 검사한다.

export type {HeroMotion, ActionFx} from './effects.ts';

export const heroMotionLabel: Record<HeroMotion, string> = {
  ...Object.fromEntries(Object.entries(effectInfo).map(([k, v]) => [k, v.label])),
  zoom: '천천히 확대', sheen: '빛 반사', none: '없음',
} as Record<HeroMotion, string>;

type Rule<T> = {re: RegExp; fx: T};

// 위에 있을수록 구체적인 키워드. 점수가 같으면 위쪽이 이긴다.
const heroRules: Rule<HeroMotion>[] = [
  {re: /비\s?오|빗|우천|장마|레인|rain|방수|발수|GORE-?TEX|고어텍스/gi, fx: 'rain'},
  {re: /눈\s?오|겨울|패딩|다운|보온|방한|스노우|snow/gi, fx: 'snow'},
  {re: /탄산|스파클링|사이다|콜라|하이볼|맥주|에이드|소다|토닉/gi, fx: 'bubbles'},
  {re: /따뜻|뜨거|김이|국물|찌개|탕|커피|차\b|티백|구이|찜|라면|스팀|핫\b/gi, fx: 'steam'},
  {re: /아이스|얼음|빙수|냉감|쿨링|시원|차가운|냉동|ice/gi, fx: 'frost'},
  {re: /물방울|싱싱|신선|과일|채소|산지|수확|착즙|생수|세척/gi, fx: 'droplets'},
  {re: /수분|보습|촉촉|하이드|아쿠아|워터|세럼|토너|앰플|에센스/gi, fx: 'ripple'},
  {re: /크림|밤\b|버터|텍스처|제형|발림|쫀쫀|꾸덕/gi, fx: 'glow'},
  {re: /꽃|플로럴|로즈|장미|벚꽃|라벤더|자스민|블라썸/gi, fx: 'petals'},
  {re: /광채|윤기|빛나|글로우|glow|주얼리|쥬얼리|반지|목걸이|귀걸이|향수|펄/gi, fx: 'sparkle'},
  {re: /가을|낙엽|단풍/gi, fx: 'leaves'},
  {re: /러닝|런닝|마라톤|스피드|속도|고속|레이싱|자전거|사이클|질주/gi, fx: 'speed'},
  {re: /바람막이|윈드|바람|경량|통기|통풍|메쉬/gi, fx: 'wind'},
  {re: /안개|미스트|새벽|등산|트레킹|캠핑|아웃도어/gi, fx: 'fog'},
  {re: /햇살|햇빛|자연광|자외선|UV|선크림|선케어|선스틱|여름|썸머/gi, fx: 'sunbeam'},
  {re: /캔들|향초|무드등|디퓨저|아로마|수면/gi, fx: 'motes'},
  {re: /게이밍|RGB|네온|LED|라이팅|e스포츠/gi, fx: 'neon'},
  {re: /카메라|렌즈|선글라스|광학|프로젝터|블랙박스|망원/gi, fx: 'flare'},
  {re: /센서|스캔|측정|정밀|인식|보안|청소기|라이다/gi, fx: 'scan'},
  {re: /\bAI\b|스마트|데이터|와이파이|Wi-?Fi|무선|블루투스|IoT|앱\s?연동|클라우드|충전/gi, fx: 'dataflow'},
  {re: /선물|기프트|프리미엄|럭셔리|한정판|홀리데이/gi, fx: 'bokeh'},
];

const categoryDefault: Record<Category, HeroMotion> = {
  tech: 'sweep', beauty: 'sparkle', sports: 'speed', fashion: 'zoom', food: 'droplets', living: 'sweep',
};

const actionRules: Rule<ActionFx>[] = [
  {re: /크리스마스|성탄|X-?mas|메리|산타|연말/gi, fx: 'lights'},
  {re: /발렌타인|밸런타인|화이트데이|커플|연인|기념일|프러포즈|사랑/gi, fx: 'hearts'},
  {re: /새해|신년|설날|설\s?선물|런칭|론칭|출시\s?기념|그랜드\s?오픈/gi, fx: 'fireworks'},
  {re: /세일|특가|할인|이벤트|오픈|축하|생일|파티|블랙\s?프라이데이|기획전|타임딜/gi, fx: 'confetti'},
  {re: /벚꽃|봄\s?시즌|봄맞이/gi, fx: 'petals'},
  {re: /첫눈|겨울\s?시즌|윈터/gi, fx: 'snow'},
];

function score<T>(rules: Rule<T>[], name: string, text: string): Map<T, number> {
  const out = new Map<T, number>();
  for (const r of rules) {
    const hits = (name.match(r.re)?.length ?? 0) * 3 + (text.match(r.re)?.length ?? 0);
    if (hits) out.set(r.fx, (out.get(r.fx) ?? 0) + hits);
  }
  return out;
}

const best = <T,>(m: Map<T, number>): T | null => {
  let top: T | null = null, n = 0;
  for (const [k, v] of m) if (v > n) { top = k; n = v; }
  return top;
};

/** 장면형(scene) 첫 화면이면 키워드 점수 → 업종 기본값, 스튜디오형이면 빛 반사.
 *  text 만 주면 상품명 없이 설명 전체로 점수를 낸다. */
export function pickHeroMotion(variant: 'scene' | 'studio', category: Category, text: string, name = ''): HeroMotion {
  if (variant === 'studio') return 'sheen';
  return best(score(heroRules, name, text)) ?? categoryDefault[category] ?? 'zoom';
}

/** 구매 유도 구역 효과. 행사·시즌 단서가 없으면 null(효과 없음). */
export function pickActionFx(text: string, name = ''): ActionFx | null {
  return best(score(actionRules, name, text));
}

/** 판매자 선택 화면용: 추천 순서대로 정렬한 첫 화면 효과 목록 (점수 → 업종 기본 → 나머지) */
export function effectOptions(category: Category, text: string, name = ''): HeroMotion[] {
  const s = score(heroRules, name, text);
  const ranked = [...s.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return [...new Set<HeroMotion>([...ranked, categoryDefault[category], ...heroEffectIds])].filter(k => k !== 'sheen');
}
