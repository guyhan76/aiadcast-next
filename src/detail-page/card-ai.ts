import {apiRequest, ApiRequestFailure} from '../generation-client';
import {formatPrice, isListKind, type Card, type CardPage, type CardPhoto, type Mood} from './cards.ts';

// AI 문구(5크레딧, 기존 AI 기획 경로). 서버가 크레딧을 예약하고, 검수를 통과한 결과를 전달할 때만 차감한다.

export type CardCopy = {
  mood: Mood;
  cards: {kind: Card['kind']; photo: string; title: string; highlight: string; sub: string; items?: {label: string; text: string}[]}[];
  buy: {price: string; badge: string; note: string};
  /** 입력 표기 → 고친 표기 제안. 자동으로 고치지 않는다. */
  spelling?: {text: string; suggestion: string}[];
};
type Status = {requestId: string; state: 'running' | 'completed' | 'failed'; page?: CardCopy; error?: string; charged: boolean};

export class CardAiFailure extends Error {}

async function smallJpeg(src: string): Promise<string> {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
  const scale = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

export async function buildCardRequest(requestId: string, input: {name: string; description: string; request: string; photos: CardPhoto[]}) {
  const photos: {src: string}[] = [];
  for (const p of input.photos.slice(0, 10)) photos.push({src: await smallJpeg(p.src)});
  return {mode: 'cards' as const, requestId, name: input.name.trim().slice(0, 80), description: input.description.trim().slice(0, 1500), request: input.request.trim().slice(0, 600), photos};
}

export async function runCardAi(body: Awaited<ReturnType<typeof buildCardRequest>>, credits: number, signal: AbortSignal): Promise<{copy: CardCopy; charged: boolean}> {
  try {
    let s = await apiRequest<Status>('/api/detail-pages/plans', {request: body, expectedCredits: credits});
    const start = Date.now();
    while (s.state === 'running') {
      if (Date.now() - start > 4 * 60_000) throw new CardAiFailure('PLAN_TIMEOUT');
      await new Promise(r => setTimeout(r, 2000));
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      s = await apiRequest<Status>(`/api/detail-pages/plans/${body.requestId}`);
    }
    if (s.state !== 'completed' || !s.page) throw new CardAiFailure(s.error ?? 'DETAIL_PAGE_PLAN_FAILED');
    return {copy: s.page, charged: s.charged};
  } catch (e) {
    if (e instanceof ApiRequestFailure) throw new CardAiFailure(e.code);
    throw e;
  }
}

/** 서버 사진 번호(p1…)를 올린 사진으로 바꿔 카드 묶음을 만든다. */
export function applyCardCopy(base: CardPage, copy: CardCopy): CardPage {
  const byIndex = (id: string) => base.photos[Number(id.replace(/^p/, '')) - 1]?.id ?? base.photos[0]?.id;
  let n = 0;
  const cards: Card[] = copy.cards.map(c => {
    const id = c.kind === 'hero' ? 'hero' : c.kind === 'buy' ? 'buy' : `${c.kind}-${++n}`;
    const card: Card = isListKind(c.kind)
      ? {id, kind: c.kind, photo: c.photo ? byIndex(c.photo) : undefined, title: c.title, highlight: '', sub: '', items: (c.items ?? []).map(i => ({label: i.label, text: i.text}))}
      : {id, kind: c.kind, photo: byIndex(c.photo), title: c.title, highlight: c.highlight, sub: c.sub};
    return c.kind === 'buy' ? {...card, price: copy.buy.price ? formatPrice(copy.buy.price) : '', badge: copy.buy.badge, note: copy.buy.note} : card;
  });
  return {...base, mood: copy.mood, cards, spelling: copy.spelling?.length ? copy.spelling : undefined};
}

export const cardAiErrorText = (code: string) => ({
  NO_TEST_CREDITS: '크레딧이 부족해요. 충전한 뒤 다시 시도하거나, 무료로 바로 만들어 주세요.',
  DETAIL_PAGE_UNAVAILABLE: '지금은 AI 문구를 쓸 수 없어요. 무료로 바로 만들어 주세요.',
  DETAIL_PAGE_PRICE_CHANGED: 'AI 문구 가격이 바뀌었어요. 화면을 새로고침해 주세요.',
  DETAIL_PAGE_REVIEW_FAILED: 'AI 문구가 사실 확인 점검을 통과하지 못했어요. 크레딧은 차감되지 않았어요.',
  PLAN_TIMEOUT: 'AI 문구가 오래 걸리고 있어요. 잠시 뒤 다시 눌러 주세요.',
} as Record<string, string>)[code] ?? 'AI 문구를 만들지 못했어요. 크레딧은 차감되지 않았어요.';

/** 맞춤법 제안을 모든 구역 글자에 적용한다(판매자가 '고치기'를 누를 때만). */
export function applySpelling(page: CardPage, fix: {text: string; suggestion: string}): CardPage {
  const r = (s?: string) => s?.split(fix.text).join(fix.suggestion);
  return {...page, name: r(page.name)!, cards: page.cards.map(c => ({...c, title: r(c.title)!, highlight: r(c.highlight)!, sub: r(c.sub)!, note: r(c.note), badge: r(c.badge), items: c.items?.map(i => ({label: r(i.label)!, text: r(i.text)}))}))};
}
