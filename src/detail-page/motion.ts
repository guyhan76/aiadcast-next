import type {Category} from './schema.ts';

// 첫 화면 효과 프리셋. 모두 코드(CSS)로 그리는 효과라 생성 비용(크레딧)이 들지 않는다.
// 상품 특성(업종·설명 키워드)에 맞춰 자동으로 고른다. 장면형 첫 화면에는 천천히 확대(줌)가 함께 들어간다.
export type HeroMotion = 'rain' | 'snow' | 'sweep' | 'sparkle' | 'steam' | 'zoom' | 'sheen' | 'none';

export const heroMotionLabel: Record<HeroMotion, string> = {
  rain: '빗줄기', snow: '눈송이', sweep: '빛이 지나감', sparkle: '반짝임', steam: '김이 피어오름',
  zoom: '천천히 확대', sheen: '빛 반사', none: '없음',
};

const keywordRules: {re: RegExp; motion: HeroMotion}[] = [
  {re: /비\s?오|빗|우천|레인|rain|방수|발수|GORE-?TEX|고어텍스/i, motion: 'rain'},
  {re: /눈\s?오|겨울|패딩|다운|보온|방한|스노우|snow/i, motion: 'snow'},
  {re: /따뜻|뜨거|김이|국물|찌개|탕|커피|차\b|티백|구이|찜|라면|스팀/i, motion: 'steam'},
  {re: /광채|윤기|빛나|글로우|glow|주얼리|반지|목걸이|향수|쥬얼리/i, motion: 'sparkle'},
];

const categoryDefault: Record<Category, HeroMotion> = {
  tech: 'sweep', beauty: 'sparkle', sports: 'zoom', fashion: 'zoom', food: 'steam', living: 'sweep',
};

/** 장면형(scene) 첫 화면이면 키워드 → 업종 기본값 순으로, 스튜디오형이면 빛 반사 */
export function pickHeroMotion(variant: 'scene' | 'studio', category: Category, text: string): HeroMotion {
  if (variant === 'studio') return 'sheen';
  for (const r of keywordRules) if (r.re.test(text)) return r.motion;
  return categoryDefault[category] ?? 'zoom';
}
