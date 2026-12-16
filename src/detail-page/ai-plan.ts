import {localStyles} from './reference-style.ts';
import {apiRequest, apiUrl, ApiRequestFailure} from '../generation-client';
import {detailIntent} from './intent.ts';
import type {Category, DetailPage, ImageRole} from './schema.ts';

// AI 기획(5크레딧) 클라이언트: 서버가 크레딧을 예약하고, 검수를 통과한 결과를 전달할 때만 차감을 확정한다.
// 실패하면 서버가 예약을 돌려준다. 같은 requestId 로 다시 보내면 다시 차감하지 않고 같은 결과를 돌려준다.

export type PlanAvailability = {campaignVersion?:number; unlimited?: boolean; available: boolean; credits: number | null; balance: number | null};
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
  productCampaign?: boolean;
  beautyCampaign?: boolean;
  roles?: string[];
  campaign?: import('./campaign.ts').CampaignRequest;
};
export type AdClaimNotice = {where: string; phrase: string; why: string; plain?: string; tip?: string};
export type AdCheck = {claims: AdClaimNotice[]; reference: unknown; directionIssue?:string};
type PlanStatus = {requestId: string; state: 'running' | 'completed' | 'failed'; page?: DetailPage; error?: string; check?: AdCheck; credits: number; charged: boolean; wallet?: {credits?: {available: number; reserved: number}}};

async function campaignSupport(): Promise<number|undefined> {
  try {
    const r=await fetch(apiUrl('/api/version'),{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)});
    if (r.ok && r.headers.get('X-Aiadcast-Detail-Campaign')==='3') return 3;
  } catch { /* Earlier servers use the original planning flow. */ }
}
export async function planAvailability(): Promise<PlanAvailability> {
  try {
    const s = await apiRequest<{detailPagePlan?: {campaignVersion?:number; available: boolean; credits: number | null}; wallet?: {credits?: {available: number}; unlimited?: boolean}}>('/api/status');
    const p = s.detailPagePlan;
    const campaignVersion=p?.campaignVersion ?? (p?.available ? await campaignSupport() : undefined);
    return {campaignVersion, unlimited: Boolean(s.wallet?.unlimited), available: Boolean(p?.available && p.credits), credits: p?.credits ?? null, balance: s.wallet?.unlimited ? null : s.wallet?.credits?.available ?? null};
  } catch { return {available: false, credits: null, balance: null}; }
}

/** 서버로 보내는 사진은 768px JPEG 로 줄인다(글자 있는 사진은 일반 1280px, 세로로 긴 자료는 3072px). 완성된 페이지에는 원래 사진을 다시 넣는다. */
export async function planPhoto(src: string, max = 768): Promise<string> {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
  if (max===1280 && img.naturalHeight > img.naturalWidth*3) max=3072;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

const clip = (s: string, n: number) => Array.from(s.trim()).slice(0, n).join('');

export async function buildPlanRequest(requestId: string, input: PlanInput, prepared = new Map<string,string>()) {
  // Exclude shopping screens by default, except for explicit same-item transcription. Keep the
  // original indices so a photo after a document still selects the right file.
  const intent=detailIntent(input.name,input.sourceDescription,input.sellerRequest);
  const readSpecs=input.campaign?.readSpecs && input.campaign.publication && input.campaign.studio && intent.suggestName;
  const excludeDocs=input.checkOnly && intent.referenceOnly && !readSpecs;
  const styles=excludeDocs && input.campaign?.studio && intent.suggestName
    ? await localStyles(input.photos.filter(p=>p.text).map(p=>p.src)) : [];
  const photos = input.photos.slice(0,16).map((p,i)=>({...p,id:'p'+(i+1)})).filter(p=>!excludeDocs || !p.text);
  const small: string[] = [];
  for (const p of photos) {
    // Only the current submission shares scaled originals between preflight and planning.
    const key = (p.text ? 'text:' : 'photo:') + p.src;
    const value = prepared.get(key) ?? await planPhoto(p.src, p.text ? 1280 : 768);
    if (input.checkOnly) prepared.set(key, value);
    small.push(value);
  }
  const points = input.points.map(x => clip(x, 180)).filter(Boolean).slice(0, 6);
  return {
    requestId, productName: clip(input.name, 160), // Older planners reject unknown categories before reserving credits. In particular
    // they must never interpret a new check-only request as a billable plan.
    ...(input.campaign ? {campaign:styles.length?{...input.campaign,styles}:input.campaign} : {}),
    category: input.campaign ? 'detail3/'+input.category : input.storyboard ? `detail2/${input.category}` : input.category,
    ...(input.sourceDescription ? {sourceDescription: input.sourceDescription} : {}),
    ...(input.sellerRequest ? {sellerRequest: input.sellerRequest} : {}),
    ...(points.length ? {description: points} : {}),
    photos: photos.map((p, i) => ({id: p.id, src: small[i], role: p.role, ...(p.text ? {text: true} : {}), ...(p.alt?.trim() ? {alt: clip(p.alt, 160)} : {})})),
    facts: input.facts.filter(f => f.label.trim()).slice(0, 40).map((f, i) => ({key: `f${i + 1}`, label: clip(f.label, 80), value: f.value?.trim() ? clip(f.value, input.storyboard ? 1500 : 240) : null})),
    offer: {price: input.price, delivery: input.delivery ? clip(input.delivery, 180) : null, badge: input.badge ? clip(input.badge, 80) : null},
    ...(input.event?.trim() ? {event: clip(input.event, 60)} : {}),
    ...(input.adConsent ? {adConsent: true} : {}),
    ...(input.productCampaign ? {productCampaign:true} : {}),
    ...(input.beautyCampaign ? {beautyCampaign:true} : {}),
    ...(input.checkOnly && input.roles ? {roles:input.roles} : {}),
    ...(input.checkOnly ? {checkOnly: true} : {}),
    ...(input.reference ? {reference: input.reference} : {}),
  };
}

export const planErrorText = (code: string) => ({
  REFERENCE_UNREADABLE: '참고 자료 분석이 끝나지 않았어요. 같은 사진으로 다시 시도해 주세요.',
  DETAIL_DIRECTION_FAILED: '사진과 입력은 그대로 두었어요. AI 기획 검수를 통과하지 못해 제작을 멈췄어요.',
  DETAIL_SOURCE_MISMATCH: 'AI가 장면에 맞는 상품 사진을 정확히 찾지 못했어요. 사진과 입력은 유지했고 기획 비용은 차감하지 않았어요.',
  DETAIL_NAME_REJECTED: 'AI가 지은 이름에 문제가 있어요. 상품명을 직접 입력해 진행할 수 있어요. 기획 비용은 차감하지 않았어요.',
  DETAIL_REPEATED_PLAN: 'AI가 비슷한 장면을 반복해 제작을 멈췄어요. 사진과 입력은 유지했고 기획 비용은 차감하지 않았어요.',
  DETAIL_PLAN_WORDING: 'AI가 작성한 기획 문구가 기준에 맞지 않았어요. 사진과 입력은 유지했고 기획 비용은 차감하지 않았어요.',
  DETAIL_PLAN_LAYOUT: 'AI가 장면 구성을 완성하지 못했어요. 사진과 입력은 유지했고 기획 비용은 차감하지 않았어요.',
  DETAIL_PRODUCT_PHOTO_REQUIRED: '첨부한 사진이 모두 참고 자료로 분류됐어요. 상품이 보이는 사진을 한 장 추가해 주세요.',
  NO_TEST_CREDITS: '크레딧이 부족합니다. 크레딧을 충전한 뒤 다시 시도해 주세요.',
  DETAIL_PAGE_UNAVAILABLE: 'AI 기획에 연결할 수 없어요. 잠시 후 다시 연결해 주세요.',
  DETAIL_PAGE_PRICE_CHANGED: 'AI 기획 가격이 바뀌었습니다. 화면을 새로고침해 주세요.',
  INVALID_DETAIL_PAGE_REQUEST: '서버 버전 또는 입력이 맞지 않아 중단했어요. 앱과 웹을 업데이트하고 입력을 확인해 주세요.',
  GENERATION_ALREADY_RUNNING: '다른 이미지 작업이 진행 중입니다. 끝난 뒤 다시 시도해 주세요.',
  BUDGET_EXCEEDED: '이번 달 사용 한도에 닿았습니다. 관리자에게 문의해 주세요.',
  DETAIL_PAGE_REVIEW_FAILED: '문구와 구성을 완성하지 못했어요. 기획 비용은 차감되지 않았어요.',
  AD_CLAIMS_NEED_CONSENT: '광고법에 걸릴 수 있는 표현이 있습니다. 확인한 뒤 다시 눌러 주세요. 크레딧은 차감되지 않았습니다.',
  AUTH_REQUIRED: '같은 계정으로 다시 로그인해 제작 결과를 열어 주세요.',
  SESSION_CHANGED: '계정이 바뀌었어요. 제작할 때 사용한 계정으로 다시 열어 주세요.',
  NOT_FOUND: '이 계정에서 요청을 찾지 못했어요. 제작한 계정인지 확인해 주세요.',
  DETAIL_PAGE_PLAN_FAILED: 'AI 기획을 완료하지 못했어요. 기획 크레딧은 차감되지 않았습니다.',
  CREDIT_RESERVATION_FAILED: '기획 접수가 안 됐어요. 이용권과 진행 중인 작업을 확인해 주세요.',
  LOCAL_SAVE_FAILED: '복구 정보를 이 기기에 저장할 수 없어 접수하지 않았어요. 저장 공간을 확인해 주세요.',
  PLAN_TIMEOUT: '기획이 오래 걸리고 있습니다. 잠시 뒤 다시 누르면 같은 요청의 결과를 이어서 확인합니다.',
} as Record<string, string>)[code] ?? '연결을 확인한 뒤 제작 결과를 다시 확인해 주세요.' + (/^[A-Z_]{3,42}$/.test(code) ? ' (' + code + ')' : '');

export class PlanFailure extends Error {}
export class PlanRejected extends PlanFailure {}

type PlanRequest = Awaited<ReturnType<typeof buildPlanRequest>>;
const endpoint = '/api/detail-pages/plans';

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((done, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); done(); }, ms);
    signal.addEventListener('abort', abort, {once:true});
  });
}

async function poll(id: string, signal: AbortSignal, onTick?: (s: number) => void,
  initial?: {request: PlanRequest; expectedCredits: number}): Promise<PlanStatus> {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(id)) throw new PlanFailure('NOT_FOUND');
  const start = Date.now();
  let first = true, misses = 0, repeatFailed = false;
  // POST once. A dropped POST response, 503, or temporary read error must not
  // buy another plan. Use the authenticated GET until a terminal response.
  for (;;) {
    signal.throwIfAborted();
    if (Date.now() - start > 7 * 60_000) throw new PlanFailure('PLAN_TIMEOUT');
    onTick?.(Math.round((Date.now() - start) / 1000));
    const submit = first ? initial : undefined;
    first = false;
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    signal.addEventListener('abort', abort, {once:true});
    const timer = setTimeout(abort, submit ? 90_000 : 28_000);
    let s: PlanStatus | undefined;
    try {
      s = await apiRequest<PlanStatus>(submit ? endpoint : endpoint + '/' + id, submit, ctl.signal);
    } catch (e) {
      signal.throwIfAborted();
      const code = e instanceof Error ? e.message : '';
      if (['AUTH_REQUIRED','SESSION_CHANGED'].includes(code)) throw new PlanFailure(code);
      if (e instanceof ApiRequestFailure && e.status < 500 && ![404,408,425,429].includes(e.status)) {
        if (submit && ['INVALID_DETAIL_PAGE_REQUEST','AD_CLAIMS_NEED_CONSENT','DETAIL_PAGE_PRICE_CHANGED',
                       'NO_TEST_CREDITS','CREDIT_RESERVATION_FAILED'].includes(code)) throw new PlanRejected(code);
        throw new PlanFailure(code);
      }
      if (submit && code === 'DETAIL_PAGE_UNAVAILABLE') throw new PlanRejected(code);
      if (!submit && e instanceof ApiRequestFailure && e.status === 404 && misses >= 2)
        throw new PlanFailure('NOT_FOUND');
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
    signal.throwIfAborted();
    if (s?.requestId && s.requestId !== id) throw new PlanFailure('RESULT_ID_MISMATCH');
    if (s?.state === 'completed' && s.requestId === id && s.page?.product?.offer &&
        Array.isArray(s.page.images) && Array.isArray(s.page.blocks) && s.page.blocks.length) return s;
    if (s?.state === 'failed') {
      // Two reads in the status endpoint can straddle the delivery transaction.
      if (!repeatFailed && s.error === 'DETAIL_PAGE_PLAN_FAILED') {
        repeatFailed = true;
        await wait(950, signal);
        continue;
      }
      return s;
    }
    if (s?.state === 'running') {
      misses = 0;
      await wait(2750, signal);
    } else {
      if (++misses > 6) throw new PlanFailure('PLAN_CONNECTION_LOST');
      await wait(Math.min(900 * 2 ** (misses-1), 10000), signal);
    }
  }
}
function result(s: PlanStatus) {
  if (s.state !== 'completed' || !s.page) throw new PlanRejected(s.error ?? 'DETAIL_PAGE_PLAN_FAILED');
  return {page: s.page, charged: s.charged};
}
export async function runPlan(body: PlanRequest, credits: number, signal: AbortSignal, onTick?: (s: number) => void) {
  return result(await poll(body.requestId, signal, onTick, {request:body,expectedCredits:credits}));
}
export async function resumePlan(id: string, signal: AbortSignal, onTick?: (s: number) => void) {
  return result(await poll(id, signal, onTick));
}

/** 광고 표현 점검(차감 없음): 참고 이미지 속 글자까지 읽어 광고법에 걸릴 수 있는 표현과 읽은 내용을 돌려준다. */
export async function runCheck(body: Awaited<ReturnType<typeof buildPlanRequest>>, credits: number, signal: AbortSignal, onTick?: (s: number) => void): Promise<AdCheck> {
  const s = await poll(body.requestId, signal, onTick, {request:body, expectedCredits:credits});
  if(s.error==='DETAIL_DIRECTION_FAILED' && s.charged===false && s.check?.directionIssue){
    const issue=s.check.directionIssue;
    throw new PlanFailure(issue==='source'?'DETAIL_SOURCE_MISMATCH':issue==='name'?'DETAIL_NAME_REJECTED':
      issue==='repeat'?'DETAIL_REPEATED_PLAN':issue==='wording'?'DETAIL_PLAN_WORDING':'DETAIL_PLAN_LAYOUT');
  }
  if (s.error !== 'AD_CHECK_DONE' || !s.check) throw new PlanFailure(s.error ?? 'DETAIL_PAGE_PLAN_FAILED');
  if (s.charged !== false) throw new PlanFailure('CHECK_NOT_CONFIRMED');
  return s.check;
}

/** 서버 결과의 축소 사진을 원래 사진으로 바꾸고, 구매 링크처럼 서버로 보내지 않은 값을 채운다. */
export function restorePage(page: DetailPage, photos: PlanInput['photos'], url: string | null): DetailPage {
  const full = new Map(photos.map((p, i) => [`p${i + 1}`, p.src]));
  return {...page, images: page.images.map(im => ({...im, src: full.get(im.id) ?? im.src})), product: {...page.product, offer: {...page.product.offer, url: url ?? page.product.offer.url ?? null}}};
}
