import {apiRequest, ApiRequestFailure} from '../generation-client';
import type {Category, DetailPage, ImageRole} from './schema.ts';

// AI 기획(5크레딧) 클라이언트: 서버가 크레딧을 예약하고, 검수를 통과한 결과를 전달할 때만 차감을 확정한다.
// 실패하면 서버가 예약을 돌려준다. 같은 requestId 로 다시 보내면 다시 차감하지 않고 같은 결과를 돌려준다.

export type PlanAvailability = {unlimited?: boolean; available: boolean; credits: number | null; balance: number | null};
export type PlanInput = {
  sourceDescription?: string; sellerRequest?: string; storyboard?: boolean;
  name: string; category: Category; points: string[]; event: string | null;
  photos: {src: string; role: ImageRole; alt?: string; text?: boolean}[];
  facts: {label: string; value: string | null}[];
  price: number | null; delivery: string | null; badge: string | null;
  /** 판매자가 광고 표현 알림을 보고 그대로 진행을 골랐다. */
  adConsent?: boolean;
  /** 점검 단계에서 서버가 미리 읽은 참고 이미지 내용(다시 읽지 않는다). */
  reference?: unknown;
  checkOnly?: boolean;
};
export type AdClaimNotice = {where: string; phrase: string; why: string; plain?: string; tip?: string};
export type AdCheck = {claims: AdClaimNotice[]; reference: unknown};
type PlanStatus = {requestId: string; state: 'running' | 'completed' | 'failed'; page?: DetailPage; error?: string; check?: AdCheck; credits: number; charged: boolean; wallet?: {credits?: {available: number; reserved: number}}};

export async function planAvailability(): Promise<PlanAvailability> {
  try {
    const s = await apiRequest<{detailPagePlan?: {available: boolean; credits: number | null}; wallet?: {credits?: {available: number}; unlimited?: boolean}}>('/api/status');
    const p = s.detailPagePlan;
    return {unlimited: Boolean(s.wallet?.unlimited), available: Boolean(p?.available && p.credits), credits: p?.credits ?? null, balance: s.wallet?.unlimited ? null : s.wallet?.credits?.available ?? null};
  } catch { return {available: false, credits: null, balance: null}; }
}

/** 서버로 보내는 사진은 768px JPEG 로 줄인다(글자 있는 사진은 글자를 읽을 수 있게 1280px). 완성된 페이지에는 원래 사진을 다시 넣는다. */
async function planPhoto(src: string, max = 768): Promise<string> {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

const clip = (s: string, n: number) => Array.from(s.trim()).slice(0, n).join('');

export async function buildPlanRequest(requestId: string, input: PlanInput) {
  const photos = input.photos.slice(0, 16);
  const small: string[] = [];
  for (const p of photos) small.push(await planPhoto(p.src, p.text ? 1280 : 768));
  const points = input.points.map(x => clip(x, 180)).filter(Boolean).slice(0, 6);
  return {
    requestId, productName: clip(input.name, 160), // Older planners reject unknown categories before reserving credits. In particular
    // they must never interpret a new check-only request as a billable plan.
    category: input.storyboard ? `detail2/${input.category}` : input.category,
    ...(input.sourceDescription ? {sourceDescription: input.sourceDescription} : {}),
    ...(input.sellerRequest ? {sellerRequest: input.sellerRequest} : {}),
    ...(points.length ? {description: points} : {}),
    photos: photos.map((p, i) => ({id: `p${i + 1}`, src: small[i], role: p.role, ...(p.text ? {text: true} : {}), ...(p.alt?.trim() ? {alt: clip(p.alt, 160)} : {})})),
    facts: input.facts.filter(f => f.label.trim()).slice(0, 40).map((f, i) => ({key: `f${i + 1}`, label: clip(f.label, 80), value: f.value?.trim() ? clip(f.value, input.storyboard ? 1500 : 240) : null})),
    offer: {price: input.price, delivery: input.delivery ? clip(input.delivery, 180) : null, badge: input.badge ? clip(input.badge, 80) : null},
    ...(input.event?.trim() ? {event: clip(input.event, 60)} : {}),
    ...(input.adConsent ? {adConsent: true} : {}),
    ...(input.checkOnly ? {checkOnly: true} : {}),
    ...(input.reference ? {reference: input.reference} : {}),
  };
}

export const planErrorText = (code: string) => ({
  REFERENCE_UNREADABLE: '참고 사진을 읽지 못했어요. 더 선명한 사진으로 바꿔 주세요.',
  NO_TEST_CREDITS: '크레딧이 부족합니다. 크레딧을 충전한 뒤 다시 시도해 주세요.',
  DETAIL_PAGE_UNAVAILABLE: '지금은 AI 기획을 쓸 수 없습니다. 무료 초안으로 시작해 주세요.',
  DETAIL_PAGE_PRICE_CHANGED: 'AI 기획 가격이 바뀌었습니다. 화면을 새로고침해 주세요.',
  INVALID_DETAIL_PAGE_REQUEST: '서버 버전 또는 입력이 맞지 않아 중단했어요. 앱과 웹을 업데이트하고 입력을 확인해 주세요.',
  GENERATION_ALREADY_RUNNING: '다른 이미지 작업이 진행 중입니다. 끝난 뒤 다시 시도해 주세요.',
  BUDGET_EXCEEDED: '이번 달 사용 한도에 닿았습니다. 관리자에게 문의해 주세요.',
  DETAIL_PAGE_REVIEW_FAILED: '기획 결과가 품질 점검을 통과하지 못했습니다. 크레딧은 차감되지 않았습니다.',
  AD_CLAIMS_NEED_CONSENT: '광고법에 걸릴 수 있는 표현이 있습니다. 확인한 뒤 다시 눌러 주세요. 크레딧은 차감되지 않았습니다.',
  PLAN_TIMEOUT: '기획이 오래 걸리고 있습니다. 잠시 뒤 다시 누르면 같은 요청의 결과를 이어서 확인합니다.',
} as Record<string, string>)[code] ?? '결과를 확인하지 못했어요. 같은 화면에서 다시 눌러 주세요.';

export class PlanFailure extends Error {}
export class PlanRejected extends PlanFailure {}

async function poll(body: Awaited<ReturnType<typeof buildPlanRequest>>, credits: number, signal: AbortSignal, onTick?: (s: number) => void): Promise<PlanStatus> {
  try {
    signal.throwIfAborted();
    let s = await apiRequest<PlanStatus>('/api/detail-pages/plans', {request: body, expectedCredits: credits});
    const start = Date.now();
    while (s.state === 'running') {
      if (Date.now() - start > 5 * 60_000) throw new PlanFailure('PLAN_TIMEOUT');
      await new Promise(r => setTimeout(r, 2500));
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      onTick?.(Math.round((Date.now() - start) / 1000));
      s = await apiRequest<PlanStatus>(`/api/detail-pages/plans/${body.requestId}`);
    }
    signal.throwIfAborted();
    return s;
  } catch (e) {
    if (e instanceof ApiRequestFailure) throw new PlanFailure(e.code);
    throw e;
  }
}

/** 기획 요청 후 결과가 나올 때까지 확인한다. 같은 requestId 는 여러 번 보내도 한 번만 차감된다. */
export async function runPlan(body: Awaited<ReturnType<typeof buildPlanRequest>>, credits: number, signal: AbortSignal, onTick?: (s: number) => void): Promise<{page: DetailPage; charged: boolean}> {
  const s = await poll(body, credits, signal, onTick);
  if (s.state !== 'completed' || !s.page) throw new PlanRejected(s.error ?? 'DETAIL_PAGE_PLAN_FAILED');
  return {page: s.page, charged: s.charged};
}

/** 광고 표현 점검(차감 없음): 참고 이미지 속 글자까지 읽어 광고법에 걸릴 수 있는 표현과 읽은 내용을 돌려준다. */
export async function runCheck(body: Awaited<ReturnType<typeof buildPlanRequest>>, credits: number, signal: AbortSignal, onTick?: (s: number) => void): Promise<AdCheck> {
  const s = await poll(body, credits, signal, onTick);
  if (s.error !== 'AD_CHECK_DONE' || !s.check) throw new PlanFailure(s.error ?? 'DETAIL_PAGE_PLAN_FAILED');
  if (s.charged !== false) throw new PlanFailure('CHECK_NOT_CONFIRMED');
  return s.check;
}

/** 서버 결과의 축소 사진을 원래 사진으로 바꾸고, 구매 링크처럼 서버로 보내지 않은 값을 채운다. */
export function restorePage(page: DetailPage, photos: PlanInput['photos'], url: string | null): DetailPage {
  const full = new Map(photos.map((p, i) => [`p${i + 1}`, p.src]));
  return {...page, images: page.images.map(im => ({...im, src: full.get(im.id) ?? im.src})), product: {...page.product, offer: {...page.product.offer, url: url ?? page.product.offer.url ?? null}}};
}
