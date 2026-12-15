import type {Block, BlockType} from './schema.ts';

// 설득 흐름: 후킹 → 장점 소개 → 문제 해결 → 구매 행동 (대표 지시 2026-12-11).
// 블록마다 단계가 정해져 있고, 단계마다 스킬(aiadcast-detail-page) 규칙과 모션 프리셋이 붙는다.
// 기획 AI는 이 순서대로 구역을 채우고, 검수는 순서와 단계 누락을 확인한다.

export type Stage = 'hook' | 'benefit' | 'solve' | 'action';

export const stageOrder: Stage[] = ['hook', 'benefit', 'solve', 'action'];

export const stageOf: Record<BlockType, Stage> = {
  hero: 'hook',
  glance: 'benefit', stats: 'benefit', features: 'benefit',
  empathy: 'solve', feature: 'solve', demo: 'solve', scenes: 'solve', angles: 'solve', gallery: 'solve', swatches: 'solve', spec: 'solve', reviews: 'solve',
  buy: 'action', outro: 'action',
};

export type StageGuide = {
  label: string;
  /** 구매자가 이 단계에서 얻어야 하는 답 */
  question: string;
  blocks: BlockType[];
  /** 스킬 규칙 중 이 단계에서 특히 지킬 것 */
  skill: string[];
  /** 모션 프리셋 (한 화면에 움직이는 요소 하나, 정지 화면으로도 뜻이 통해야 함) */
  motion: string[];
};

export const stageGuide: Record<Stage, StageGuide> = {
  hook: {
    label: '후킹', question: '이게 뭐고, 왜 지금 봐야 하지?',
    blocks: ['hero'],
    skill: ['3초 안에 상품과 가장 큰 구매 이유 1개', '업종별 후킹 공식 (테크=숫자·기술+생활 변화, 뷰티=고민→변화, 스포츠·패션=상황+착용감, 식품=맛·식감+원산지, 리빙=공간 변화)', '제목 3줄 이하·한 줄 10자 안팎, 핵심 구절 하나만 강조 띠', '배지 3개 이하'],
    motion: ['장면 사진 천천히 확대(줌)', '날씨·분위기 효과(빗줄기 등)', '스튜디오 사진 빛 반사'],
  },
  benefit: {
    label: '장점 소개', question: '다른 것보다 뭐가 좋지?',
    blocks: ['glance', 'stats', 'features'],
    skill: ['핵심 장점 3개 (아이콘 + 짧은 문장)', '숫자는 확인된 사양만', '한 화면 정보 3개 이하'],
    motion: ['숫자·장점이 차례로 떠오름 (0.5초씩)'],
  },
  solve: {
    label: '문제 해결', question: '내 불편이 정말 해결되나? 믿어도 되나?',
    blocks: ['empathy', 'feature', 'demo', 'scenes', 'angles', 'gallery', 'swatches', 'spec', 'reviews'],
    skill: ['불편 장면 → 해결 문장', '기능은 원본 사진 위 콜아웃으로 근거 제시', '사용 장면, 디테일, 상품 정보 표', '후기는 실제 주문 후기만'],
    motion: ['불편 목록이 차례로 나타나고 해결 문장이 강조됨', '콜아웃 선 그리기', '사용 장면 전환', '각도 전환'],
  },
  action: {
    label: '구매 행동', question: '얼마고, 언제 오고, 지금 사야 하나?',
    blocks: ['buy', 'outro'],
    skill: ['가격·배송·혜택 한 화면', '강조색은 가격 배지와 버튼에만', '마무리 문장은 후킹과 호응'],
    motion: ['가격이 떠오르고 배송 배지가 한 번 강조됨', '웹 링크에서는 하단 구매 버튼이 따라옴 (이미지 내보내기에는 없음)'],
  },
};

/** 단계 순서 확인: 후킹으로 시작, 네 단계가 모두 있고, 뒤 단계가 앞 단계보다 먼저 나오지 않는지 */
export function flowIssues(blocks: Block[], beautyCampaign = false): {level: 'error' | 'warn'; code: string; message: string}[] {
  const out: {level: 'error' | 'warn'; code: string; message: string}[] = [];
  // 뷰티 화보는 첫 고민과 제품의 이익을 한 장면에서 보여 주고, 그 뒤에 근거와 사용법을 배치한다.
  const opensWithBenefit = beautyCampaign && blocks.some(b => b.type === 'empathy');
  const stages: Stage[] = blocks.map(b => {
    if (beautyCampaign && (b.type === 'empathy' ||
      (b.type === 'spec' && (b.id==='product-highlights' || b.presentation === 'measures' || b.presentation === 'notes')))) return 'benefit';
    if (opensWithBenefit && b.type === 'features') return 'solve';
    return stageOf[b.type];
  });
  for (const s of stageOrder) if (!stages.includes(s)) out.push({level: s === 'hook' || s === 'action' ? 'error' : 'warn', code: 'flow.missing', message: `${stageGuide[s].label} 단계 구역이 없습니다.`});
  let max = 0;
  stages.forEach((s, i) => {
    const k = stageOrder.indexOf(s);
    if (k < max) out.push({level: 'warn', code: 'flow.order', message: `${i + 1}번째 구역(${blocks[i].type})이 ${stageGuide[stageOrder[max]].label} 뒤에 나옵니다. 권장 순서: 후킹 → 장점 → 문제 해결 → 구매.`});
    max = Math.max(max, k);
  });
  return out;
}
