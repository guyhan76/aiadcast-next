import type {Category, DetailPage} from './schema.ts';
import {draftFromInput, newPageId} from './draft.ts';
import type {PlanInput} from './ai-plan.ts';

// 간단 입력(사진·상품명·상세설명·추가요청)을 상세페이지 엔진 입력으로 바꾼다.
// 판매자가 적은 문장만 옮기고, 없는 값은 만들지 않는다.

export type QuickInput = {name: string; description: string; request: string; photos: {src: string; capture?: boolean}[]};

const categoryWords: [Category, RegExp][] = [
  ['beauty', /세럼|크림|앰플|토너|로션|에센스|피부|화장|립|쿠션|파운데이션|선크림|클렌징|샴푸|트리트먼트|향수|마스크팩|보습|미백|주름/],
  ['tech', /모니터|이어폰|헤드폰|충전|노트북|키보드|마우스|스마트|블루투스|USB|HDMI|배터리|스피커|태블릿|\d+\s*Hz|\d+\s*인치|mAh/i],
  ['food', /맛|원산지|국내산|커피|원두|빵|과자|쌀|김치|고기|한우|과일|사과|딸기|음료|차 |견과|꿀|소스|간식|도시락|떡|\d+\s*kg|\d+\s*g\b/],
  ['sports', /러닝|운동|헬스|골프|요가|캠핑|등산|자전거|축구|테니스|수영|필라테스/],
  ['fashion', /신발|운동화|티셔츠|셔츠|바지|청바지|자켓|재킷|코트|원피스|니트|가방|모자|양말|스커트|사이즈/],
];

export function guessCategory(text: string): Category {
  for (const [category, words] of categoryWords) if (words.test(text)) return category;
  return 'living';
}

const priceLine = /(?:가격|판매가|정가)?[^0-9]{0,12}([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,8})\s*원/;
const deliveryWords = /(무료\s*배송|당일\s*(?:출발|발송|배송)|로켓\s*배송|새벽\s*배송|익일\s*(?:출발|발송|배송)|오늘\s*출발)/;

/** "주요 성분: A, B" 처럼 이름표가 있는 줄은 상품 정보로, 가격 줄은 가격으로, 나머지는 특징으로 나눈다. */
export function parseQuickInput(input: QuickInput): Omit<PlanInput, 'photos'> & {photos: PlanInput['photos']} {
  const lines = input.description.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const points: string[] = [], facts: {label: string; value: string}[] = [];
  let price: number | null = null;
  for (const line of lines) {
    const label = /^([^:：]{1,12})\s*[:：]\s*(.+)$/.exec(line);
    const money = priceLine.exec(line);
    if (money && /가격|판매가|정가|원이에요|원입니다|원$/.test(line) && price === null && line.length <= 30) {
      price = Number(money[1].replace(/,/g, ''));
      continue;
    }
    if (label && !/https?$/i.test(label[1])) { facts.push({label: label[1].trim(), value: label[2].trim()}); continue; }
    points.push(line);
  }
  const all = `${input.description}\n${input.request}`;
  const delivery = deliveryWords.exec(all)?.[1]?.replace(/\s+/g, '') ?? null;
  const event = /(크리스마스|연말|설날|추석|블랙\s*프라이데이|발렌타인|화이트데이|어버이날|오픈\s*기념|신년)/.exec(input.request)?.[1] ?? null;
  return {
    name: input.name.trim(),
    category: guessCategory(`${input.name}\n${input.description}`),
    points: points.slice(0, 6),
    event,
    photos: input.photos.map(p => ({src: p.src, role: 'original' as const, ...(p.capture ? {text: true} : {})})),
    facts,
    price,
    delivery: delivery?.replace(/(당일|익일|오늘|로켓|새벽)(출발|발송|배송)/, '$1 $2') ?? null,
    badge: delivery?.replace(/(당일|익일|오늘|로켓|새벽)(출발|발송|배송)/, '$1 $2') ?? null,
  };
}

/** AI 없이 만드는 초안. 같은 엔진·테마를 쓰고, 사진 수에 맞춰 구역을 줄인다. */
export function quickDraft(input: QuickInput, projectId = newPageId()): DetailPage {
  const p = parseQuickInput(input);
  return draftFromInput({
    name: p.name, category: p.category, points: p.points, photos: p.photos,
    facts: p.facts, price: p.price, delivery: p.delivery, badge: p.badge, event: p.event,
  }, projectId);
}
