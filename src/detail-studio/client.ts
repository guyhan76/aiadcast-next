import {apiRequest, ApiRequestFailure} from '../generation-client';
import {storageNamespace} from '../beta-session';
import type {PosterBlock} from '../motion-poster';
import type {PosterEdits} from '../poster-edits';

// 상세페이지 스튜디오(AI 완성형) 화면과 서버 사이의 약속.
// 기획 1회(5크레딧)와 섹션 1장씩(장당 5크레딧)을 같은 상세페이지 주문 경로로 보낸다.
// 결과는 같은 요청 번호로 다시 조회할 수 있어, 앱을 닫았다 열어도 이미 결제한 결과를 받는다.

export type StudioPhoto = {id: string; src: string; note?: string};
export type StudioItem = {label: string; value: string; text: string};
export type StudioCopy = {tag: string; headline: string; sub: string; body: string; items: StudioItem[]; footnote: string; /** 예전 기획에만 있다. 상세페이지에는 버튼을 넣지 않는다. */cta?: string};
export type StudioSection = {
  kind: string; title: string; size: string; background: string; showProduct: boolean; refs: string[];
  visual: string; layout: string; copy: StudioCopy;
};
export type StudioFact = {text: string; source: 'photo' | 'seller' | 'suggested'};
export type StudioPlan = {
  version: 4; brand: string; productName: string; productIdentity: string; price: string;
  design: {concept: string; palette: string; typography: string; mood: string; system: string};
  sections: StudioSection[]; facts: StudioFact[];
};
/** base: 고치기 전 이미지, result: 고친 이미지. 지금 이미지가 둘 중 하나일 때만 쓴다. */
export type SectionSplit = {base: string; plate: string; width: number; height: number; blocks: (PosterBlock & {text: string})[]; edits?: PosterEdits; result?: string};
export type StudioShot = {
  requestId?: string; state: 'idle' | 'running' | 'done' | 'failed';
  image?: string; textCheck?: 'ok' | 'review'; problems?: string[]; error?: string;
  history?: string[]; video?: {requestId: string; state: 'running' | 'done' | 'failed'; error?: string};
  /** 직접 고칠 수 있게 글자와 배경으로 나눈 결과. 무료이고 섹션마다 한 번만 받는다. */
  split?: SectionSplit;
  /** 이 섹션으로 만든 모션 영상(MP4). 상세페이지에서 섹션 바로 아래에 들어간다. */
  motion?: Blob;
};
export type StudioProject = {
  id: string; scope: string; createdAt: string; updatedAt: string;
  input: {productName: string; nameMode: 'given' | 'ai'; description: string; price: string; style: string; sections: number};
  photos: StudioPhoto[]; planRequestId?: string; plan?: StudioPlan; shots: StudioShot[];
};
export type StudioAvailability = {available: boolean; planCredits: number | null; sectionCredits: number | null; balance: number | null; unlimited: boolean;
  /** ok: 서버가 가능하다고 답함, off: 서버가 꺼져 있다고 답함, login: 로그인 필요, unknown: 상태를 못 읽음(주문은 그대로 보내 본다) */
  /** 섹션 글자를 직접 고칠 수 있는 서버인지. */
  textEdit?: boolean;
  reason: 'ok' | 'off' | 'login' | 'unknown'};

async function readAvailability(): Promise<StudioAvailability> {
  try {
    // 스튜디오 기획·섹션은 기존 상세페이지 AI 기획과 같은 주문 경로와 가격(건당 5크레딧)을 쓴다.
    const s = await apiRequest<{detailPagePlan?: {available: boolean; credits: number | null}; motionAd?: {available: boolean}; wallet?: {credits?: {available: number}; unlimited?: boolean}}>('/api/status');
    const d = s.detailPagePlan, available = Boolean(d?.available && d.credits);
    return {available, textEdit: s.motionAd?.available === true, reason: available ? 'ok' : 'off', planCredits: d?.credits ?? null, sectionCredits: d?.credits ?? null,
      balance: s.wallet?.unlimited ? null : s.wallet?.credits?.available ?? null, unlimited: Boolean(s.wallet?.unlimited)};
  } catch (e) {
    return {available: false, reason: e instanceof ApiRequestFailure && e.code === 'AUTH_REQUIRED' ? 'login' : 'unknown',
      planCredits: null, sectionCredits: null, balance: null, unlimited: false};
  }
}
/** 상태 확인이 잠깐 실패(로그인 직후 세션 교체 등)해도 한 번 더 읽는다. 화면은 이 값으로 주문을 막지 않는다. */
export async function studioAvailability(): Promise<StudioAvailability> {
  const first = await readAvailability();
  if (first.reason !== 'unknown') return first;
  await new Promise(r => setTimeout(r, 1500));
  return readAvailability();
}

export const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
export const newRequestId = (prefix: 'dsp' | 'dss') => prefix + hex(16);
export const newProjectId = () => 'studio-' + hex(8);

// ───────────── 사진 준비 ─────────────
function load(src: string) {
  return new Promise<HTMLImageElement>((ok, fail) => { const img = new Image(); img.onload = () => ok(img); img.onerror = fail; img.src = src; });
}
function jpeg(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, max: number) {
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}
/** 일반 사진은 긴 변 1536px로 줄인다. 세로로 아주 긴 캡처(상세페이지 화면)는 여러 장으로 나눈다. */
export async function preparePhoto(file: Blob): Promise<string[]> {
  const url = URL.createObjectURL(file);
  try {
    const img = await load(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    if (h <= w * 2.2) return [jpeg(img, 0, 0, w, h, 1536)];
    const step = Math.round(w * 1.6), out: string[] = [];
    for (let top = 0; top < h && out.length < 8; top += step) {
      const sh = Math.min(step, h - top);
      if (sh < w * 0.3) break;
      out.push(jpeg(img, 0, top, w, sh, 1280));
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

// ───────────── 주문과 결과 확인 ─────────────
type Status<T> = {requestId: string; state: 'running' | 'completed' | 'failed'; page?: T; error?: string};
/** final: 서버가 주문을 받지 않았거나 실패로 끝냈다. 아니면 결과를 모르는 상태라 같은 번호로 다시 확인해야 한다. */
export class StudioError extends Error { constructor(public code: string, public final = false) { super(code); } }

export async function waitFor<T>(requestId: string, signal: AbortSignal, limitMs: number, onTick?: (s: number) => void): Promise<T> {
  const start = Date.now();
  for (;;) {
    signal.throwIfAborted();
    let status: Status<T>;
    try { status = await apiRequest<Status<T>>('/api/detail-pages/plans/' + encodeURIComponent(requestId), undefined, signal); }
    catch (e) {
      if (e instanceof ApiRequestFailure && e.status !== 404 && e.status < 500) throw new StudioError(e.code);
      // 주문이 서버에 닿지 않았으면(계속 404) 8분을 기다리지 않고 바로 알려 준다.
      if (e instanceof ApiRequestFailure && e.status === 404 && Date.now() - start > 45_000) throw new StudioError('ORDER_NOT_RECEIVED', true);
      if (Date.now() - start > limitMs) throw new StudioError('STUDIO_TIMEOUT');
      await new Promise(r => setTimeout(r, 4000)); continue;
    }
    if (status.state === 'completed' && status.page) return status.page;
    if (status.state === 'failed') throw new StudioError(status.error ?? 'STUDIO_FAILED', true);
    if (Date.now() - start > limitMs) throw new StudioError('STUDIO_TIMEOUT');
    onTick?.(Math.round((Date.now() - start) / 1000));
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, 3000);
      const stop = () => { clearTimeout(t); reject(signal.reason); };
      signal.addEventListener('abort', stop, {once: true});
    });
  }
}

export async function order<T>(request: {requestId: string; mode: 'studio-plan' | 'studio-section' | 'motion-still'; [key: string]: unknown}, expectedCredits: number, signal: AbortSignal, limitMs: number, onTick?: (s: number) => void) {
  try { await apiRequest('/api/detail-pages/plans', {request, expectedCredits}, signal); }
  catch (e) {
    // 응답을 못 받았으면 같은 번호로 결과를 확인한다(중복 결제 없음).
    if (e instanceof ApiRequestFailure && e.status === 413) throw new StudioError('PHOTOS_TOO_LARGE', true);
    if (e instanceof ApiRequestFailure && e.status !== 404 && (e.status < 500 || e.code === 'DETAIL_PAGE_UNAVAILABLE')) throw new StudioError(e.code, e.status !== 401);
  }
  return waitFor<T>(request.requestId, signal, limitMs, onTick);
}

export function planRequest(project: StudioProject, requestId: string) {
  return {mode: 'studio-plan' as const, requestId, productName: project.input.productName, nameMode: project.input.nameMode, description: project.input.description,
    price: project.input.price, style: project.input.style, sections: project.input.sections, photos: project.photos};
}
export function orderPlan(project: StudioProject, requestId: string, credits: number, signal: AbortSignal, onTick?: (s: number) => void) {
  return order<StudioPlan>(planRequest(project, requestId), credits, signal, 8 * 60_000, onTick);
}
/** 기획 결과는 다시 받을 수 있다(이미 결제한 주문). */
export function recoverPlan(requestId: string, signal: AbortSignal) { return waitFor<StudioPlan>(requestId, signal, 8 * 60_000); }

export function designText(plan: StudioPlan) {
  const d = plan.design;
  return [d.concept, 'Palette: ' + d.palette, 'Typography: ' + d.typography, 'Mood: ' + d.mood, d.system].join('\n');
}
export function sectionRequest(project: StudioProject, index: number, requestId: string, fix = '') {
  const plan = project.plan!;
  const s = plan.sections[index];
  const byId = new Map(project.photos.map(p => [p.id, p]));
  return {
    mode: 'studio-section' as const, requestId, index, total: plan.sections.length,
    product: ((plan.brand ? plan.brand + ' ' : '') + plan.productName + '. ' + plan.productIdentity).slice(0, 400),
    design: designText(plan).slice(0, 2500),
    previous: plan.sections[index - 1]?.title ?? '', next: plan.sections[index + 1]?.title ?? '',
    refs: s.showProduct ? s.refs.map(id => byId.get(id)).filter(Boolean).slice(0, 4) : [],
    section: s, fix,
  };
}
export type PaintedSection = {image: string; width: number; height: number; textCheck: 'ok' | 'review'; problems: string[]};
export function orderSection(project: StudioProject, index: number, requestId: string, credits: number, signal: AbortSignal, fix = '') {
  return order<PaintedSection>(sectionRequest(project, index, requestId, fix), credits, signal, 8 * 60_000);
}
export function recoverSection(requestId: string, signal: AbortSignal) { return waitFor<PaintedSection>(requestId, signal, 8 * 60_000); }

export const studioErrorText = (code: string) => ({
  NO_TEST_CREDITS: '크레딧이 부족해요. 충전한 뒤 다시 시도해 주세요.',
  INSUFFICIENT_CREDITS: '크레딧이 부족해요. 충전한 뒤 다시 시도해 주세요.',
  DETAIL_PAGE_PRICE_CHANGED: '가격이 바뀌었어요. 화면을 새로고침해 주세요.',
  DETAIL_PAGE_UNAVAILABLE: '서버에서 상세페이지 제작이 꺼져 있어요. 운영 서버의 OpenAI 키와 생성 허용 설정을 확인해야 해요.',
  AUTH_REQUIRED: '로그인이 풀렸어요. 다시 로그인한 뒤 눌러 주세요.',
  PHOTOS_TOO_LARGE: '사진 용량이 너무 커요. 사진 수를 줄이거나 긴 캡처를 빼고 다시 눌러 주세요.',
  ORDER_NOT_RECEIVED: '주문이 서버에 닿지 않았어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 차감되지 않았어요.',
  CREDIT_RESERVATION_FAILED: '크레딧을 잡아 두지 못했어요. 잠시 뒤 다시 눌러 주세요. 차감되지 않았어요.',
  INVALID_DETAIL_PAGE_REQUEST: '입력을 확인해 주세요. 사진은 1~12장, 상품명이 필요해요.',
  PROVIDER_QUOTA_EXHAUSTED: 'AI 서비스 사용량이 다 차서 지금은 만들 수 없어요. 크레딧은 차감되지 않았어요. 잠시 후 다시 시도해 주세요.',
  PROVIDER_TEMPORARY_RATE_LIMIT: 'AI 요청이 몰려 잠시 중단됐어요. 조금 뒤 다시 눌러 주세요.',
  PROVIDER_SAFETY_REJECTED: 'AI가 이 장면을 그리지 않았어요. 문구나 요청을 바꿔 다시 만들어 주세요.',
  STUDIO_TIMEOUT: '오래 걸리고 있어요. 잠시 뒤 다시 누르면 같은 주문의 결과를 이어서 확인해요.',
  BUDGET_EXCEEDED: '이번 달 사용 한도에 닿았어요.',
} as Record<string, string>)[code] ?? '만들지 못했어요. 다시 눌러 주세요. 실패한 주문은 차감되지 않아요.';
/** 사용자에게 보이는 오류 문장 + 원인 확인용 코드 */
export const studioErrorLine = (code: string) => studioErrorText(code) + ' (코드: ' + code + ')';

// ───────────── 이 기기 보관(IndexedDB) ─────────────
const DB = 'aiadcast-detail-studio', STORE = 'projects';
let connection: Promise<IDBDatabase> | undefined;
function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, {keyPath: ['scope', 'id']}).createIndex('scope', 'scope');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { connection = undefined; reject(r.error); };
  });
  return connection;
}
export async function saveProject(p: StudioProject) {
  void forgetSummary(p);
  const db = await database();
  await new Promise<void>((ok, fail) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({...p, updatedAt: new Date().toISOString()});
    tx.oncomplete = () => ok(); tx.onerror = () => fail(tx.error);
  });
  // 저장하는 동안 목록이 옛 내용으로 요약을 다시 만들었을 수 있어 한 번 더 지운다.
  await forgetSummary(p);
  window.dispatchEvent(new Event('aiadcast-detail-saved'));
}
export async function readProject(scope: string, id: string): Promise<StudioProject | undefined> {
  const db = await database();
  return new Promise((ok, fail) => {
    const r = db.transaction(STORE).objectStore(STORE).get([scope, id]);
    r.onsuccess = () => ok(r.result as StudioProject | undefined);
    r.onerror = () => fail(r.error);
  });
}
export async function deleteProject(p: {scope: string; id: string}) {
  const db = await database();
  await new Promise<void>((ok, fail) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete([p.scope, p.id]);
    tx.oncomplete = () => ok(); tx.onerror = () => fail(tx.error);
  });
  await forgetSummary(p);
}

// ───────────── 목록용 요약 ─────────────
// 상세페이지 하나에 원본 사진이 10MB 넘게 들어 있다. 목록이 이를 모두 읽으면 화면이 멈추므로,
// 이름·진행 숫자·작은 표지만 따로 보관한다. 요약은 언제든 원본에서 다시 만들 수 있다.
// (기존 DB의 버전을 올리면 옛 화면이 열린 다른 탭 때문에 열리지 않을 수 있어 별도 DB를 쓴다.)
export type StudioSummary = {scope: string; id: string; updatedAt: string; name: string; thumb?: string;
  done: number; total: number; motions: number;
  /** 결제한 주문의 결과를 아직 다 받지 못했다. */
  unfinished: boolean;
  /** 요약을 만들 때의 원본 표시. 지금 표시와 다르면 옛 요약이다. */
  revision?: string};
let summaries: Promise<IDBDatabase> | undefined;
function summaryDatabase() {
  summaries ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('aiadcast-detail-studio-summaries', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('summaries', {keyPath: ['scope', 'id']});
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); summaries = undefined; }; resolve(db); };
    r.onerror = () => { summaries = undefined; reject(r.error); };
  });
  return summaries;
}
async function summaryStore<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await summaryDatabase();
  return new Promise((ok, fail) => {
    const tx = db.transaction('summaries', mode), r = act(tx.objectStore('summaries'));
    tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
// 요약을 못 지워도 원본 저장·삭제는 실패로 만들지 않는다.
// 원본이 바뀔 때마다 표시를 새로 쓴다. 다른 탭에서 저장한 것도 바로 알 수 있게 localStorage에 둔다.
const edits = new Map<string, string>();
const revisionKey = (id: string) => 'aiadcast.detail-studio-revision.' + id;
const revision = (id: string) => {
  try { return (localStorage.getItem(revisionKey(id)) ?? '') + (edits.get(id) ?? ''); } catch { return edits.get(id) ?? ''; }
};
const isUnfinished = (p: StudioProject) => Boolean(p.planRequestId && (!p.plan || p.shots.some(s => s.state === 'running')));
const forgetSummary = (p: {scope: string; id: string}) => {
  const mark = crypto.randomUUID();
  try { localStorage.setItem(revisionKey(p.id), mark); edits.delete(p.id); } catch { edits.set(p.id, mark); }
  return summaryStore('readwrite', s => s.delete([p.scope, p.id]))
    // 하나를 못 지웠으면 옛 요약이 남지 않게 요약 전체를 비운다. 원본에서 다시 만든다.
    .catch(() => { indexedDB.deleteDatabase('aiadcast-detail-studio-summaries'); });
};

async function smallCover(src: string): Promise<string | undefined> {
  try {
    const img = await load(src), w = img.naturalWidth;
    return jpeg(img, 0, 0, w, Math.min(img.naturalHeight, Math.round(w * 1.2)), 160);
  } catch { return undefined; }
}
async function summarize(p: StudioProject): Promise<StudioSummary> {
  const {plan, shots, input} = p, cover = shots.find(s => s.image)?.image;
  return {scope: p.scope, id: p.id, updatedAt: p.updatedAt,
    name: plan ? (plan.brand && !plan.productName.includes(plan.brand) ? plan.brand + ' ' : '') + plan.productName : input.productName || '새 상세페이지',
    thumb: cover && await smallCover(cover), done: shots.filter(s => s.state === 'done').length,
    total: plan?.sections.length ?? input.sections, motions: shots.filter(s => s.motion).length,
    unfinished: isUnfinished(p)};
}
/** 결제한 주문의 결과를 아직 다 받지 못한 가장 최근 상세페이지. 요약은 후보만 고르고, 원본에서 다시 확인한다. */
export async function findUnfinished(scope: string, signal?: AbortSignal): Promise<StudioProject | undefined> {
  for (const row of await listSummaries(scope, undefined, signal)) {
    if (!row.unfinished) continue;
    const project = await readProject(scope, row.id);
    signal?.throwIfAborted();
    if (project && isUnfinished(project)) return project;
  }
}
/** 목록 요약. 요약이 없는 것만 원본을 하나씩 읽어 만들고, 준비된 만큼 onProgress로 먼저 알려 준다. */
export async function listSummaries(scope = storageNamespace(), onProgress?: (rows: StudioSummary[]) => void, signal?: AbortSignal): Promise<StudioSummary[]> {
  const db = await database();
  const keys = await new Promise<string[]>((ok, fail) => {
    const r = db.transaction(STORE).objectStore(STORE).index('scope').getAllKeys(scope);
    r.onsuccess = () => ok(r.result.map(k => (k as string[])[1]));
    r.onerror = () => fail(r.error);
  });
  const known = new Map((await summaryStore('readonly', s => s.getAll()).catch(() => []) as StudioSummary[])
    .filter(r => r.scope === scope && r.revision === revision(r.id)).map(r => [r.id, r]));
  const rows = keys.flatMap(id => known.get(id) ?? []);
  const sorted = () => [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const missing = keys.filter(id => !known.has(id));
  if (missing.length && rows.length) onProgress?.(sorted());
  for (const id of missing) {
    signal?.throwIfAborted();
    const mark = revision(id), project = await readProject(scope, id);
    signal?.throwIfAborted();
    if (!project) continue;
    const row = {...await summarize(project), revision: mark};
    signal?.throwIfAborted();
    rows.push(row);
    // 읽는 동안 새로 저장됐으면 표시가 달라져 다음 목록에서 다시 만든다.
    if (revision(id) === mark) await summaryStore('readwrite', s => s.put(row)).catch(() => undefined);
    onProgress?.(sorted());
    // 다음 원본을 읽기 전에 누르기·스크롤이 먼저 처리되게 한다.
    await new Promise(r => setTimeout(r, 0));
  }
  return sorted();
}

// ───────────── 내보내기 ─────────────
export async function stitch(images: string[], width = 860): Promise<Blob> {
  const loaded = await Promise.all(images.map(load));
  // 휴대폰(안드로이드 WebView) 그림판 한도 안에서 만든다. 기존 상세페이지 저장(LONG_MAX_HEIGHT)과 같은 기준:
  // 높이 15000px·면적 1600만 화소를 넘으면 폭을 줄여 맞춘다. 섹션 파일은 원본 크기 그대로 따로 저장된다.
  const ratio = loaded.reduce((a, img) => a + img.naturalHeight / img.naturalWidth, 0);
  width = Math.max(1, Math.min(width, Math.floor(15000 / ratio), Math.floor(Math.sqrt(16_000_000 / ratio))));
  const heights = loaded.map(img => Math.round(img.naturalHeight * width / img.naturalWidth));
  const total = heights.reduce((a, b) => a + b, 0);
  const c = document.createElement('canvas');
  c.width = width; c.height = total;
  const g = c.getContext('2d')!;
  let y = 0;
  loaded.forEach((img, i) => { g.drawImage(img, 0, y, width, heights[i]); y += heights[i]; });
  return new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(Error('EXPORT_FAILED')), 'image/jpeg', 0.9));
}
export async function dataUrlBlob(src: string) { return (await fetch(src)).blob(); }
