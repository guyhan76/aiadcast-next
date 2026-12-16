import {campaignPrefix} from './campaign.ts';
import {apiRequest, ApiRequestFailure, verifiedArtifact, type ApiStatus, type GenerationJob} from '../generation-client';
import {buildNewGenerationRequest} from '../generation';
import {generationInputs} from '../generation-input';
import {imageFile, newProject, type Asset} from '../model';
import type {ProductCategory} from '../industry';
import type {Category} from './schema.ts';

// AI 연출 장면 이미지(장당 5크레딧): 기존 이미지 생성 경로를 그대로 쓴다.
// 상품 사진을 참고로 글자 없는 연출 사진 한 장을 만들고, 서버가 결과를 전달할 때만 크레딧을 확정한다.
// 실패·만료면 서버가 예약을 돌려준다. 같은 requestId 는 다시 보내도 한 번만 처리된다.

const industry: Record<Category, ProductCategory> = {fashion: 'fashion', beauty: 'beauty', food: 'food', living: 'home', tech: 'electronics', sports: 'sports'};

export const sceneIdeas: Record<Category, string[]> = {
  food: ['밝은 주방 식탁 위, 아침 자연광, 신선한 재료가 곁들여진 장면', '여름 야외 테이블, 시원한 물방울과 그늘진 햇빛'],
  beauty: ['욕실 선반 위 대리석, 부드러운 아침 햇살, 물방울과 수건', '화장대 위 거울 옆, 따뜻한 조명, 깔끔한 소품'],
  living: ['밝은 거실 원목 테이블 위, 창가 자연광, 식물 하나', '아늑한 저녁 거실, 따뜻한 스탠드 조명'],
  tech: ['정돈된 책상 위, 모니터 불빛과 은은한 푸른 조명', '밝은 카페 테이블, 노트북과 커피 옆'],
  fashion: ['도시 거리 산책, 오후 햇살, 자연스러운 착용 장면', '미니멀한 스튜디오, 부드러운 그림자, 고급스러운 연출'],
  sports: ['새벽 러닝 트랙, 역광 햇살, 역동적인 움직임', '실내 체육관, 강한 조명, 땀과 에너지가 느껴지는 장면'],
};

export type SceneQuote = {available: boolean; credits: number | null; balance: number | null; reason?: string};
type Quote = NonNullable<ApiStatus['generation']['creditQuote']>;
let lastQuote: Quote | undefined;

export async function sceneAvailability(): Promise<SceneQuote> {
  try {
    const s = await apiRequest<ApiStatus>('/api/status');
    lastQuote = s.generation.creditQuote;
    const admin = s.wallet.unlimited === true;
    // Production uses a zero-priced legacy ticket for admin tests. Never
    // treat a paying member's one-ticket quote as free or as a credit price.
    const exempt = admin && lastQuote?.unit === 'legacy-ticket' &&
      lastQuote.amount === 0 && lastQuote.policy === 'legacy-accept-v1';
    const credits = exempt ? 0 : lastQuote?.unit === 'credit-v2' ? lastQuote.amount : null;
    return {available: s.generation.enabled && credits !== null, credits,
      balance: admin ? null : s.wallet.credits?.available ?? null,
      reason: s.generation.reason ?? (credits === null && lastQuote ? 'LEGACY_TICKET' : undefined)};
  } catch { return {available: false, credits: null, balance: null}; }
}

async function assetFrom(dataUrl: string): Promise<Asset> {
  const blob = await (await fetch(dataUrl)).blob();
  return imageFile(new File([blob], blob.type === 'image/png' ? 'product.png' : 'product.jpg', {type: blob.type}));
}

/** 생성 요청 본문. 광고 문구·규격·연락처는 모두 비워 사진만 나오게 한다. */
export async function sceneRequest(input: {name: string; category: Category; photo: string; views?:string[]; lightingReference?:string; scene: string; referenceOnly?:boolean; format?: '4:5' | '1:1' | '16:9'}, requestId: string) {
  const p = newProject();
  const product = await assetFrom(input.photo);
  p.productName = input.name.trim().slice(0, 80);
  p.productProfile = {category: industry[input.category], specType: 'none', material: ''};
  p.product = product;
  if(input.views) {
    const other = await Promise.all(input.views.slice(0,3).map(assetFrom));
    p.references = other.filter((v,i)=>v.sha256!==product.sha256 && other.findIndex(a=>a.sha256===v.sha256)===i);
    if(input.lightingReference) {
      const style=await assetFrom(input.lightingReference);
      if(![product,...p.references].some(v=>v.sha256===style.sha256)){
        p.references.push(style);
        p.referenceRoles={[style.sha256]:'style'};
      }
    }
  }
  p.format = input.format ?? '4:5';
  const direction=input.referenceOnly
    ? '제품 외관과 비율, 색, 특징을 참고해 조명과 배경, 촬영 구도가 다른 새 화보를 촬영한다. 사진 복사, 캡처, 도면, 상표, 로고, 문구, 가격, 워터마크 금지.'
    : '원본 제품 형태·비율·라벨·로고 보존. 새 글자·가격·로고 합성 금지.';
  p.generation = {mode: 'creative', brief: input.views ? (campaignPrefix+input.scene.trim()).slice(0,600) : `상세페이지 사진. ${direction} ${input.scene.trim().slice(0,540)}`.slice(0,600)};
  p.dimensions = {...p.dimensions, visible: false};
  p.footer = {company: false, contact: false, email: false, website: false};
  p.copy = {...p.copy, ko: {title: '', description: '', company: '', contact: '', website: ''}};
  const request = buildNewGenerationRequest(p);
  if (!lastQuote) await sceneAvailability();
  return {projectId: p.id, requestId, request, creditQuote: lastQuote, ...generationInputs(p)};
}

export class SceneFailure extends Error {
  readonly replaceable:boolean;
  constructor(code:string,replaceable=false){
    super(code);
    this.replaceable=replaceable;
  }
}

export const providerLimit = (code:string) => ['PROVIDER_BALANCE_EXHAUSTED','PROVIDER_QUOTA_EXHAUSTED','PROVIDER_TEMPORARY_RATE_LIMIT','PROVIDER_429_UNCLASSIFIED'].includes(code);
export const sceneErrorText = (code: string, admin=false) => ({
  PROVIDER_BALANCE_EXHAUSTED: '공급사 잔액 소진으로 진행할 수 없습니다.',
  PROVIDER_QUOTA_EXHAUSTED: admin ? 'OpenAI API 잔액이나 사용 한도를 확인해 주세요. 복구 후 이어서 만들 수 있어요.' : 'AI 서비스 한도로 제작이 중단됐어요. 앱 크레딧을 충전할 필요는 없어요.',
  PROVIDER_TEMPORARY_RATE_LIMIT: 'AI 요청이 많아 잠시 중단됐어요. 조금 후 다시 시도해 주세요.',
  PROVIDER_429_UNCLASSIFIED: 'AI 서비스가 요청을 제한했어요. 잠시 후 다시 시도해 주세요.',
  NO_TEST_CREDITS: '크레딧이 부족합니다. 충전한 뒤 다시 시도해 주세요.',
  INSUFFICIENT_CREDITS: '크레딧이 부족합니다. 충전한 뒤 다시 시도해 주세요.',
  GENERATION_ALREADY_RUNNING: '다른 이미지 작업이 진행 중입니다. 끝난 뒤 다시 시도해 주세요.',
  CREDIT_QUOTE_CHANGED: '이미지 가격이 바뀌었습니다. 화면을 새로고침해 주세요.',
  BUDGET_NOT_AVAILABLE: '이미지 생성 한도가 부족합니다. 관리자에게 문의해 주세요.',
  DETAIL_SHOT_REJECTED: 'AI가 만든 사진이 검수를 통과하지 못했어요.',
  DETAIL_REVIEW_FAILED: 'AI가 만든 사진의 검수를 마치지 못했어요.',
  NEW_PHOTO_REQUIRED: '새 화보를 만들지 못해 기획을 중단했어요. 올린 사진은 결과에 넣지 않았어요.',
  MODEL_SCENE_FAILED: '요청한 모델 장면이 나오지 않아 기획을 멈췄어요. 다시 시도해 주세요.',
  LEGACY_TICKET: '기존 장수 이용권은 이 화면에서 연출에 쓰지 않아요.',
  BUDGET_EXCEEDED: '이번 달 사용 한도에 닿았습니다. 관리자에게 문의해 주세요.',
  SCENE_TIMEOUT: '이미지가 오래 걸리고 있습니다. 잠시 뒤 다시 누르면 같은 요청의 결과를 이어서 확인합니다.',
} as Record<string, string>)[code] ?? '장면 결과를 확인하지 못했습니다. 같은 화면에서 다시 눌러 주세요.';

/** 요청 → 결과 확인 → 검증된 이미지 반환. 결과를 받은 뒤 확정(accept)까지 마친다. */
export async function runScene(body: Awaited<ReturnType<typeof sceneRequest>>, signal: AbortSignal, onTick?: (s: number) => void): Promise<Asset> {
  try {
    type Order={job:GenerationJob & {billingStatus?:string}};
    let {job} = await apiRequest<Order>('/api/generations', body, signal);
    const start = Date.now();
    while (job.state === 'running') {
      if (Date.now() - start > (body.request.brief.startsWith(campaignPrefix) ? 9 : 6) * 60_000) throw new SceneFailure('SCENE_TIMEOUT');
      await new Promise(r => setTimeout(r, 3000));
      signal.throwIfAborted();
      onTick?.(Math.round((Date.now() - start) / 1000));
      ({job} = await apiRequest<Order>(`/api/generations/${encodeURIComponent(job.id)}`, undefined, signal));
    }
    if (!['ready', 'accepted'].includes(job.state) || !job.artifact) {
      const replaceable=job.state==='failed' && job.errorCode==='DETAIL_SHOT_REJECTED' &&
        job.billingStatus==='released' && job.creditCaptured===false && !job.artifact && !job.artifactId;
      if(job.errorCode==='DETAIL_SHOT_REJECTED' && !replaceable)throw new SceneFailure('SCENE_TIMEOUT');
      throw new SceneFailure(job.errorCode ?? 'SCENE_FAILED',replaceable);
    }
    const asset = await verifiedArtifact(job);
    if (job.state === 'ready') await apiRequest(`/api/generations/${encodeURIComponent(job.id)}/accept`, {artifactId: job.artifactId}, signal).catch(() => undefined);
    return asset;
  } catch (e) {
    if (e instanceof ApiRequestFailure) throw new SceneFailure(e.code);
    throw e;
  }
}
