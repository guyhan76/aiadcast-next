import type {Category, DetailPage} from './schema.ts';
import {draftFromInput, newPageId} from './draft.ts';
import {productLine} from './product-campaign.ts';
import {beautyLines} from './beauty-direction.ts';
import type {PlanInput} from './ai-plan.ts';

// 간단 입력(사진·상품명·상세설명·추가요청)을 상세페이지 엔진 입력으로 바꾼다.
// 판매자가 적은 문장만 옮기고, 없는 값은 만들지 않는다.

export type QuickInput = {name: string; description: string; request: string; category?: Category; photos: {src: string; capture?: boolean}[]};

// Prefer a concrete product noun in the name. Weight and size are never categories.
export const categoryNames: Record<Category, string> = {
  tech: '전자제품', sports: '스포츠', beauty: '뷰티', food: '식품', fashion: '패션', living: '생활·기타',
};
const nouns: [Category, RegExp][] = [
  ['living', /사료|반려동물|소파|베개|방석|텀블러|책상|책장|의자|매트리스|침대|가구|커튼/],
  ['sports', /러닝\s*화|런닝\s*화|마라톤화|레이싱화|운동화|등산화|축구화|러닝머신|자전거|라켓|골프채|요가매트|보메로|러닝\s*슈즈|running\s+shoes?/i],
  ['tech', /모니터|이어폰|헤드폰|노트북|키보드|마우스|스마트폰|스피커|태블릿|충전기|보조배터리|냉장고|청소기|커피머신|텔레비전|\b(tv|monitor|headphones?)\b/i],
  ['fashion', /신발|시계|셔츠|바지|재킷|자켓|코트|원피스|니트|가방|모자|양말|스커트|패딩|목걸이|반지/],
  ['food', /아이스\s*크림|생크림|크림빵|크림치즈|크림소스|과자|케이크|요거트|원두|김치|한우|음료|간식|도시락|국수|파스타|ice cream/i],
  ['beauty', /세럼|앰플|토너|뷰티|메이크업|선스크린|선케어|립글로스|마스카라|아이크림|블러셔|헤어케어|비비크림|화장수|자외선차단|파우더팩트|cosmetics?|skincare|beauty|cleanser|sunscreen|로션|에센스|화장품|립스틱|립밤|파운데이션|클렌징|샴푸|트리트먼트|향수|마스크팩|선크림|크림|스킨케어|제니피끄|컨실러|아이섀도|립틴트|파운데이숀|쿠션팩트|압솔뤼|클라리피끄|serum|essence|foundation|toner|lotion|cream|lipstick/i],
  ['food', /커피|빵|쌀|고기|과일|사과|딸기|견과|꿀|소스|떡|피자/],
];
const hints: [Category, RegExp][] = [
  ['sports', /러닝|운동|헬스|골프|요가|캠핑|등산|축구|테니스|수영|필라테스|아웃솔|착화감/],
  ['tech', /블루투스|USB|HDMI|DQHD|충전|배터리/i],
  ['beauty', /보습|미백|주름|메이크업|피부|쿠션 팩트|히알루론산|스킨 케어|제형/],
];
export function guessCategory(text: string): Category {
  const [name, ...description] = text.split('\n');
  for (const words of [nouns, hints]) for (const part of [name, description.join(' ')]) {
    const match = words.find(([, pattern]) => pattern.test(part));
    if (match) return match[0];
  }
  return 'living';
}

// Extract a standalone product price. Never promote a shipping fee or discount to a price.
const priceLine = /^(?:(?:판매\s*가격|판매가|가격|특가|정가|할인가|구매가|상품가|제품가)(?:은|는)?\s*[:：]?\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,10})\s*원(?:이에요|입니다|이야)?[.!]?\s*$/;
const deliveryWords = /(무료\s*배송|당일\s*(?:출발|발송|배송)|로켓\s*배송|새벽\s*배송|익일\s*(?:출발|발송|배송)|오늘\s*출발)/;

/** "주요 성분: A, B" 처럼 이름표가 있는 줄은 상품 정보로, 가격 줄은 가격으로, 나머지는 특징으로 나눈다. */
export function parseQuickInput(input: QuickInput): Omit<PlanInput, 'photos'> & {photos: PlanInput['photos']} {
  const category = input.category ?? guessCategory(input.name + '\n' + input.description);
  const lines = input.description.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const points: string[] = [], facts: {label: string; value: string}[] = [];
  let price: number | null = null;
  for (const line of lines) {
    const label = /^([^:：]{1,12})\s*[:：]\s*(.+)$/.exec(line);
    const money = priceLine.exec(line);
    if (money && Number.isSafeInteger(Number(money[1].replace(/,/g, ''))) && price === null && line.length <= 30) {
      price = Number(money[1].replace(/,/g, ''));
      continue;
    }
    if (label && !/https?$/i.test(label[1])) { facts.push({label: label[1].trim(), value: label[2].trim()}); continue; }
    const pair = category !== 'beauty' && productLine(line);
    if (pair) facts.push(pair);
    else points.push(line);
  }
  if (category === 'beauty') {
    for (const pair of beautyLines(input.description)) {
      if (!facts.some(f => f.label === pair.label && f.value === pair.value)) facts.push(pair);
    }
  }
  const all = `${input.description}\n${input.request}`;
  const shipping = all.split(/[\n.!]/).filter(s => deliveryWords.test(s) || /제주|도서\s*산간|배송비/.test(s));
  // A condition must stay attached to the offer. Never turn "무료배송 제외" into a promise.
  const delivery = shipping.some(s => /제외|금지|없|아님|아니|지\s*마|불가|유료|이상|초과|한정|조건|경우|제주|도서|산간|일부|회원|지역|구매\s*시|주문\s*시|배송비|외\s|추가\s*(?:요금|비용)|\?|미정|불명/.test(s))
    ? null : [...new Set([...all.matchAll(new RegExp(deliveryWords, 'g'))].map(m => m[1].replace(/\s+/g, '')))].join(' · ') || null;
  const event = /(크리스마스|연말|설날|추석|블랙\s*프라이데이|발렌타인|화이트데이|어버이날|오픈\s*기념|신년)/.exec(input.request)?.[1] ?? null;
  return {
    name: input.name.trim(),
    category,
    points: points.slice(0, 6),
    sourceDescription: input.description.trim(),
    sellerRequest: input.request.trim(),
    event,
    photos: input.photos.map(p => ({src: p.src, role: 'original' as const, ...(p.capture ? {text: true} : {})})),
    facts,
    price,
    delivery: delivery?.replace(/(당일|익일|오늘|로켓|새벽)(출발|발송|배송)/g, '$1 $2') ?? null,
    badge: delivery?.replace(/(당일|익일|오늘|로켓|새벽)(출발|발송|배송)/g, '$1 $2') ?? null,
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
