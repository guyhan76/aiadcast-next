import {exhausted, keptPositions, rejectedShot, replacement, shotQueue, shotVariant, validPositions} from './detail-page/shot-recovery.ts';
import {DetailShotNotice, isShotIssue, shotAction, type ShotIssue} from './DetailShotNotice';
import {DetailPhotoAction} from './DetailPhotoAction';
import {continuedPhoto,editedPhoto} from './detail-page/edit-fields.ts';
import type {PhotoEdit,PhotoLayout} from './detail-page/schema.ts';
import {cleanDraftLabels, draftPattern, interruptedCampaign} from './detail-page/interrupted-campaign.ts';
import {accountPage, resumeSources} from './detail-page/account-pages';
import {checkStoredTables} from './detail-page/saved-tables.ts';
import {photoDocuments, validGuide, withSizeGuides, type PhotoDocument} from './detail-page/size-guide.ts';
import {salesFacts} from './detail-page/publication.ts';
import {cleanDescription, detailIntent, isDetailCommand} from './detail-page/intent.ts';
import {referenceShots, type ReferenceAnalysis} from './detail-page/reference-shots.ts';
import {detailPhotoMB, detailPhotoSizeError, withDetailPhoto} from './detail-page/photo-input.ts';
import {DetailMovie,useMovie} from './DetailMovie.tsx';
import {movieFile,prepareMovie} from './detail-page/page-movie.ts';
import {automaticLayout} from './detail-page/campaign-layout.ts';
import {campaignShots,maxCampaignShots,preferOriginals,type CampaignDirection} from './detail-page/campaign.ts';
import {photoDraft} from './detail-page/photo-draft.ts';
import {isRunningShoe} from './detail-page/product-campaign.ts';
import {beautyCount, hintFor, maxBeautyShots, type Direction} from './detail-page/beauty-campaign.ts';
import {beautyStyle, composeBeauty, directions, type BeautyStyle} from './detail-page/beauty-direction.ts';
import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, ChevronRight, CircleHelp, CircleStop, Crop, ImagePlus, PencilLine, Sparkles, X} from 'lucide-react';
import {exportBatch, hasNativeExport} from './batch-export';
import {storageNamespace} from './beta-session';
import {maxPhotos, type CardPhoto} from './detail-page/cards.ts';
import {looksLikeCapture} from './detail-page/capture-check.ts';
import {batchName, newBatchId} from './detail-page/card-export.ts';
import {layoutProof, exportJpgs, videoMime} from './detail-page/export.ts';
import {PlanFailure, PlanRejected, resumePlan, planPhoto, buildPlanRequest, planAvailability, planErrorText, restorePage, runCheck, runPlan, type AdClaimNotice, type PlanAvailability} from './detail-page/ai-plan.ts';
import {findInputClaims} from './detail-page/rules.ts';
import {providerLimit, runScene, SceneFailure, sceneAvailability, sceneErrorText, sceneRequest, type SceneQuote} from './detail-page/scene-image.ts';
import {fullCredits, fullSceneCount, sceneBase, stopScenes} from './detail-page/full-make.ts';
import {readReceipt, receiptIds, writeReceipt, discardReceipt, type Receipt, loadRecord, savePage} from './detail-page/store.ts';
import {detailTypefaces, renderDetailPage, type RenderOptions} from './detail-page/render.ts';
import {pageFonts} from './detail-page/fonts.ts';
import {recommendedShots, wantsModel, storyboard, supportsSplitScreen, withDemonstration} from './detail-page/storyboard.ts';
import {parseQuickInput, categoryNames} from './detail-page/quick.ts';
import {applyFields, pictureFields, replacePictures, blockLabel, removable, removeBlock, textFields} from './detail-page/edit-fields.ts';
import type {Block, Category, DetailPage} from './detail-page/schema.ts';
import './detail-card-studio.css';

// 상세페이지 만들기: ① 사진·상품명·설명 → ② 상세페이지 AI 기획 미리보기, 누르면 글자 고치기·구역 빼기 → ③ JPG와 전체 모션 영상 개별 저장.
// 판매자의 실물 사진은 보존한다. 가상 상품과 참고 전용 요청은 새 화보만 배치한다.
const PAGE_W = 860;
// Keep the existing planner and saved-project format separate from the editable title.
const AI_NAME_REQUEST = '가상의 브랜드와 상품명을 지어주세요';
/** 추가요청의 분위기 낱말로 테마를 고른다. 없으면 업종 기본 테마. */
function themeFromRequest(text: string): DetailPage['theme'] | undefined {
  if (/고급|프리미엄|럭셔리|우아|명품|하이엔드/.test(text)) return 'ivory-gold';
  if (/깔끔|밝|심플|산뜻|화사/.test(text)) return 'paper-mint';
  if (/활기|스포티|역동|강렬/.test(text)) return 'night-lime';
  if (/미래|테크|세련된 어두|네온/.test(text)) return 'night-violet';
  return undefined;
}

/** 알림을 닫으면 문제 문구가 있는 칸으로 옮겨 그 문구를 선택해 둔다. */
function focusField(where: string, phrase: string) {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${where}"]`);
  if (!el) return;
  el.scrollIntoView({block: 'center'});
  el.focus();
  const at = el.value.indexOf(phrase);
  if (at >= 0) el.setSelectionRange(at, at + phrase.length);
}
const campaignKey = (v3:boolean,category:Category|undefined,photos:CardPhoto[],parsed:Category,name:string,description:string,request:string,count:number) =>
  JSON.stringify([v3,category,photos.map(p=>[p.id,!!p.capture]),parsed,name,description,request,count]);
const newId = () => 'dps' + crypto.randomUUID().replace(/-/g, '');

/** 일반 사진은 1600px, 긴 참고 자료는 4096px 안으로 줄이고, 테두리가 고른 단색 배경인지(카드 배경을 이어 붙이기 위해), 글자가 많은 캡처인지 본다. */
async function readPhoto(file: Blob, id = 'p' + crypto.randomUUID().slice(0, 8)): Promise<CardPhoto> {
  return withDetailPhoto(file, img => {
    const capture = looksLikeCapture(img, img.naturalWidth, img.naturalHeight);
    const limit = capture && img.naturalHeight > 3 * img.naturalWidth ? 4096 : 1600;
    const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const src = /png|webp/.test(file.type) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
    const s = document.createElement('canvas'); s.width = 48; s.height = 48;
    const sg = s.getContext('2d', {willReadFrequently: true})!;
    sg.fillStyle = '#fff'; sg.fillRect(0, 0, 48, 48);
    sg.drawImage(img, 0, 0, 48, 48);
    const d = sg.getImageData(0, 0, 48, 48).data;
    const edge: number[][] = [];
    for (let i = 0; i < 48; i++) for (const [x, y] of [[i, 0], [i, 47], [0, i], [47, i]]) { const k = (y * 48 + x) * 4; edge.push([d[k], d[k + 1], d[k + 2]]); }
    const mean = [0, 1, 2].map(ch => edge.reduce((n, p) => n + p[ch], 0) / edge.length);
    const spread = Math.max(...[0, 1, 2].map(ch => Math.sqrt(edge.reduce((n, p) => n + (p[ch] - mean[ch]) ** 2, 0) / edge.length)));
    const bg = '#' + mean.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const plain = spread < 6;
    return {id, src: plain && !capture ? trimBackground(c, mean, file.type) ?? src : src, bg, plain, ...(capture ? {capture} : {})};
  });
}

/**
 * 단색 배경 사진에서 상품 둘레의 빈 배경만 잘라 상품이 카드에 크게 들어가게 한다.
 * 상품(배경과 다른 픽셀)과 그 둘레 여백은 그대로 남기므로 상품 모양은 바뀌지 않는다.
 */
function trimBackground(c: HTMLCanvasElement, bg: number[], type: string): string | undefined {
  const s = 200, k = s / Math.max(c.width, c.height);
  const w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
  const m = document.createElement('canvas'); m.width = w; m.height = h;
  const g = m.getContext('2d', {willReadFrequently: true})!;
  g.drawImage(c, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])) < 14) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return undefined;
  const pad = 0.06 * Math.max(x1 - x0, y1 - y0);
  const left = Math.max(0, (x0 - pad) / k), top = Math.max(0, (y0 - pad) / k);
  const right = Math.min(c.width, (x1 + 1 + pad) / k), bottom = Math.min(c.height, (y1 + 1 + pad) / k);
  const cw = Math.round(right - left), ch = Math.round(bottom - top);
  // 거의 다 상품이면 그대로 둔다.
  if (cw * ch > c.width * c.height * 0.85) return undefined;
  const out = document.createElement('canvas'); out.width = cw; out.height = ch;
  out.getContext('2d')!.drawImage(c, left, top, cw, ch, 0, 0, cw, ch);
  return /png|webp/.test(type) ? out.toDataURL('image/png') : out.toDataURL('image/jpeg', 0.9);
}

// 글자 있는 사진(캡처)은 참고 자료다(대표 확인 2026-12-13): AI가 글자를 읽어 문구·사양에 담고, 결과물에는 넣지 않는다.
const textPhotos = (photos: CardPhoto[]) => photos.filter(p => p.capture);

/** 캡처 사진에서 쓸 부분만 남긴다. 자르기만 하고 다시 그리지 않는다. */
async function cropPhoto(photo: CardPhoto, box: {top: number; bottom: number; left: number; right: number}): Promise<Blob> {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = photo.src; });
  const W = img.naturalWidth, H = img.naturalHeight;
  const x = Math.round(W * box.left / 100), y = Math.round(H * box.top / 100);
  const w = Math.max(1, Math.round(W * (100 - box.left - box.right) / 100)), h = Math.max(1, Math.round(H * (100 - box.top - box.bottom) / 100));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, w, h);
  const png = photo.src.startsWith('data:image/png');
  return await new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(Error('CROP'))), png ? 'image/png' : 'image/jpeg', 0.92));
}

export function DetailCardStudio({savedId, onBackToProjects}: {savedId?: string; onBackToProjects?: () => void} = {}) {
  const [scope] = useState(storageNamespace);
  const [opening, setOpening] = useState<'loading'|'failed'|'ready'>(savedId ? 'loading' : 'ready');
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [photos, setPhotos] = useState<CardPhoto[]>([]);
  const nameId = useId();
  const [manualName, setManualName] = useState('');
  const [specSource,setSpecSource]=useState('');
  const [aiNaming, setAiNaming] = useState(false);
  const [description, setDescription] = useState(''), [request, setRequest] = useState('');
  const [category, setCategory] = useState<Category>();
  const [shotCount, setShotCount] = useState<number>();
  const [motion, setMotion] = useState(false);
  const pending = useRef<{key: string; body: Awaited<ReturnType<typeof buildPlanRequest>>}>(undefined);
  const [review, setReview] = useState<{key:string; receipt:Receipt}>();
  const [receipts, setReceipts] = useState<string[]>([]);
  const [linkId, setLinkId] = useState(() => {
    const id = new URLSearchParams(location.hash.split('?')[1]).get('restore');
    return id && /^dp[0-9a-f]{32}$/.test(id) ? id : '';
  });
  const [checking, setChecking] = useState(true);
  const [storedPage, setPage] = useState<DetailPage>();
  const page=useMemo(()=>storedPage && automaticLayout(storedPage),[storedPage]);
  const preview=useMovie(step==='preview' && motion ? page : undefined);
  const [editing, setEditing] = useState<string>();
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [ai, setAi] = useState<PlanAvailability>({available: false, credits: null, balance: null});
  const v3 = ai.campaignVersion===3;
  const automaticName = v3 && aiNaming;
  const name = automaticName ? AI_NAME_REQUEST : manualName;
  function restoreName(value: string) {
    setAiNaming(value === AI_NAME_REQUEST);
    setManualName(value === AI_NAME_REQUEST ? '' : value);
  }
  const [writing, setWriting] = useState<number>();
  const [recovery,setRecovery] = useState('');
  const [phase, setPhase] = useState('');
  const [scene, setScene] = useState<SceneQuote>({available: false, credits: null, balance: null});
  // 만든 장면은 같은 입력으로 다시 누를 때 다시 만들지 않는다(이미 차감된 장면을 두 번 사지 않게).
  // 광고 표현 알림(대표 지시 2026-12-13): 빼지 않고 미리 알리고, 판매자가 그대로 진행을 고르면 그대로 만든다.
  const [claims, setClaims] = useState<AdClaimNotice[]>();
  const checked = useRef<{key: string; requestId: string; reference: unknown; claims: AdClaimNotice[]}>(undefined);
  const scenes = useRef<{key: string; issue?: ShotIssue; interrupted?: DetailPage; stored?:boolean; resumeSpecs?:DetailPage['resumeSpecs']; prefix?: CampaignDirection;
    positions?:number[]; slots: {id: string; src?: string; failures?:number; blocked?:ShotIssue;
    accepted?:CampaignDirection['shots'][number]; body?: Awaited<ReturnType<typeof sceneRequest>>}[]}>(undefined);
  const [acceptedConsentKey,setAcceptedConsentKey] = useState<string>();
  const [cropping, setCropping] = useState<CardPhoto>();
  const [fonts, setFonts] = useState<RenderOptions['fonts']>();
  async function refresh() {
    setChecking(true);
    await Promise.all([planAvailability().then(setAi), sceneAvailability().then(setScene)]);
    setChecking(false);
  }
  useEffect(() => { void refresh(); void pageFonts().then(setFonts); }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (step !== 'input' || opening !== 'ready') return;
    void receiptIds(scope).then(setReceipts).catch(() => undefined);
  }, [scope, step, opening]);
  useEffect(() => {
    if (!savedId) return;
    const ctl = new AbortController();
    void open(savedId, ctl.signal).then(ok => {
      if (!ctl.signal.aborted) setOpening(ok ? 'ready' : 'failed');
    });
    return () => ctl.abort();
  }, [savedId, scope]);

  const native = hasNativeExport();

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = maxPhotos - photos.length;
    if (room <= 0) return setErr(`사진은 ${maxPhotos}장까지 올릴 수 있어요.`);
    // Snapshot the picker before awaiting. Only one full-resolution image is decoded at a time.
    const selected = Array.from(files);
    const read: CardPhoto[] = [];
    const warnings = new Set<string>();
    setErr(''); setAdding(true);
    try {
      for (const file of selected) {
        if (read.length >= room) { warnings.add(`사진은 ${maxPhotos}장까지만 넣었어요.`); break; }
        try { read.push(await readPhoto(file)); }
        catch (e) {
          warnings.add(e instanceof Error && e.message === 'PHOTO_TOO_LARGE'
            ? detailPhotoSizeError : '읽지 못한 사진은 제외했어요.');
        }
      }
      if (read.length) setPhotos(p => [...p, ...read].slice(0, maxPhotos));
      if (warnings.size) setErr([...warnings].join(' '));
    } finally { setAdding(false); if (fileInput.current) fileInput.current.value = ''; }
  }

  function persist(next: DetailPage, received?: string, completedDraft?:string) {
    setPage(next);
    void savePage(scope, next, '저장', received,{completedDraft}).then(() => {
      window.dispatchEvent(new Event('aiadcast-detail-saved'));
      if (received) setReceipts(ids => ids.filter(id => id !== received));
    }).catch(() => setErr('이 기기에 보관하지 못했어요. 저장 공간을 확인해 주세요.'));
  }
  const change = (fn: (p: DetailPage) => DetailPage) => storedPage && persist(fn(storedPage));
  const quick = () => ({name, description, request, photos, category});
  const intent = detailIntent(name,description,request);
  const {referenceOnly} = intent;
  const styleOnly=v3 && referenceOnly && intent.suggestName;
  const sourcesKey=styleOnly && textPhotos(photos).length?JSON.stringify(photos.map(p=>[p.id,!!p.capture])):'';
  const readSpecs=!!sourcesKey && specSource===sourcesKey;
  const captureLabel=readSpecs?'사양 참고':styleOnly?'색감 참고':referenceOnly?'제외':'참고용';
  const parsed = parseQuickInput({...quick(),description:cleanDescription(description)});
  const prepareResult = (next: DetailPage, message: string, receipt: Receipt) => {
    const {photos, input: {category, sourceDescription: description = '', sellerRequest: request = ''}} = receipt;
    const job=detailIntent(receipt.input.name,description,request);
    const docs=job.referenceOnly ? [] : photoDocuments((receipt.input.reference as {documents?:unknown})?.documents,
      new Set(photos.map((_,i)=>'p'+(i+1))));
    // The photo-only recovery draft must use the same table as the paid plan.
    next=withSizeGuides(next,docs);
    if (docs.some(d=>d.kind==='unreadable')) message+=' · 정확히 읽지 못한 사이즈표는 제외했어요.';
    if (next.blocks.some(b=>b.type==='spec' && b.sizeGuide)) message+=' · 사이즈표를 눌러 값을 확인해 주세요.';
    const fixed=receipt.input.campaign?.originals===true;
    if (((receipt.input.campaign && !fixed) || job.referenceOnly) && (!next.images.length || next.images.some(im=>im.role!=='scene' || photos.some(p=>p.src===im.src))))
      throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
    if(fixed && next.campaign){
      const originals=receipt.input.photos.filter(p=>p.role==='original' && !p.text);
      if(!next.campaign.originals || next.images.length!==originals.length ||
        next.images.some((im,i)=>im.role!=='original'||im.src!==originals[i].src))throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
    }
    if (!fixed && next.campaign && (!receipt.input.campaign || next.images.length!==receipt.input.campaign.count ||
      next.images.some((im,i)=>im.src!==receipt.input.photos[i]?.src))) throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
    if (isDetailCommand(next.product.name)) throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
    const nameRequest=job.suggestName || receipt.input.campaign?.direction?.makeName ? receipt.input.name : undefined;
    const index = photos.map(({src, ...meta}, i) => {
      const imageId = 'p' + (i + 1);
      return next.images.some(im => im.id === imageId && im.src === src && im.role !== 'scene') ? {...meta, imageId} : {...meta, src};
    });
    const prepared = withDemonstration({...composeBeauty(next,request), sourceDescription: next.sourceDescription ?? cleanDescription(description),
      theme: themeFromRequest(request) ?? (!next.campaign && job.referenceOnly && job.luxury ? 'ivory-gold' : next.theme), input: {description, request, category, nameRequest, photos: index}});
    return {prepared, message, photos, nameRequest, description, request, category};
  };
  const show = (next: DetailPage, notice: string, receipt: Receipt) => {
    const {prepared, message, photos: sources, nameRequest, description, request, category} = prepareResult(next, notice, receipt);
    // Back from this preview should still offer the seller's unsent manual draft.
    if (!automaticName || nameRequest !== AI_NAME_REQUEST || sources[0]?.id !== photos[0]?.id)
      restoreName(nameRequest ?? next.product.name);
    setPhotos(sources); setDescription(description); setRequest(request); setCategory(category);
    persist(prepared, receipt.requestId, !receipt.reviewFailed && checked.current?.key===checkKey
      ? 'dd'+checked.current.requestId.slice(2) : undefined);
    setMotion(false);
    setReview(undefined); setNotice(message); setErr(''); setEditing(undefined); setStep('preview');
    window.scrollTo(0, 0);
  };

  const base = sceneBase(photos);
  const model = wantsModel(request);
  const beauty = parsed.category === 'beauty';
  const shoe = isRunningShoe(parsed.category,name,description);
  const newOnly = referenceOnly || (v3 && intent.suggestName && !intent.keepOriginals);
  const limit = v3 ? maxCampaignShots : beauty || shoe ? maxBeautyShots : fullSceneCount;
  const originals = photos.filter(p=>!p.capture).length;
  const legacyCount = referenceOnly ? 2 : originals >= 5 && !model ? 0 : beauty && base ? beautyCount(description, photos.some(p=>p.capture)) :
    Math.max(shoe && base ? 3 : 0, recommendedShots(originals, request));
  // Never silently switch a new campaign to originals when the provider goes offline.
  const autoCount = !newOnly && (intent.keepOriginals || (!intent.suggestName && !model && preferOriginals(name,description,request))) ? 0 : intent.luxury && newOnly ? 6 : 4;
  const recommended = v3 ? autoCount : legacyCount;
  const chosenCount = Math.min(newOnly && !shotCount ? recommended : shotCount ?? recommended,limit);
  const withScenes = !!base && scene.available && scene.credits !== null && chosenCount > 0;
  const directed = v3 && withScenes;
  const fixedPhotos=v3 && chosenCount===0 && !newOnly && !intent.suggestName && originals>0 && originals<=maxCampaignShots;
  const checkKey = campaignKey(v3,category,photos,parsed.category,name,description,request,chosenCount)+(readSpecs?':specs':'');
  const key = checkKey + ':' + chosenCount;
  const saved = scenes.current?.key === key ? scenes.current.slots.filter(s => s.src).length : 0;
  const interrupted = scenes.current?.key === key ? scenes.current.interrupted : undefined;
  const prefix = scenes.current?.key===key ? scenes.current.prefix : undefined;
  const retryPlan = pending.current?.key === key;
  const draft = review?.key === key ? review.receipt : undefined;
  const missingModel = (newOnly || (v3 && chosenCount>0) || (model && shotCount !== 0)) && !withScenes && !draft;
  const retained = draft?.input.photos.filter(p=>p.role==='scene') ?? [];
  function openDraft(receipt:Receipt) {
    const input=receipt.input;
    if (detailIntent(input.name,input.sourceDescription,input.sellerRequest).referenceOnly && !input.photos.some(p=>p.role==='scene' && !p.text && !receipt.photos.some(original=>original.src===p.src))) {
      setErr('이전 작업에는 새로 만든 사진이 없어요. 참고 사진으로 새 화보를 만들어 주세요.');
      return;
    }
    show(photoDraft(receipt), '사진으로 만든 편집용 초안이에요. 구역을 눌러 문구를 넣어 주세요. 추가 차감은 없어요.',receipt);
  }
  function previewInterrupted(partial:DetailPage) {
    // Keep the original upload IDs and count so going back can resume this
    // order. A later completed page must have its own plan ID.
    setPage(page?.projectId===partial.projectId ? page : partial);
    setErr('');
    setEditing(undefined);
    setMotion(false);
    setStep('preview');
    window.scrollTo(0,0);
  }
  async function prepareContinuation(partial:DetailPage) {
    if (abort.current || !v3 || !scene.available) return;
    const ctl=new AbortController();
    abort.current=ctl;
    setBusy('원본 사진 확인 중'); setErr('');
    try {
      const count=partial.resumeCount ?? 6;
      const {direction,photos:originals}=await resumeSources(scope,partial,AbortSignal.any([ctl.signal,AbortSignal.timeout(90000)]));
      const {item,category:kind}=direction;
      const restoredName=direction.makeName ? AI_NAME_REQUEST : item;
      const note=partial.input?.description ?? '';
      const instructions=partial.input?.request ?? '';
      const resumeKey=campaignKey(true,kind,originals,kind,restoredName,note,instructions,count)+':'+count;
      const positions=partial.resumePositions??partial.images.map((_,i)=>i);
      if(!validPositions(positions,partial.images.length,count))throw Error('INVALID_DETAIL_DRAFT');
      setSpecSource('');
      scenes.current={key:resumeKey,prefix:direction,positions,resumeSpecs:partial.resumeSpecs,slots:Array.from({length:count},(_,i)=>{
        const index=positions.indexOf(i);
        return {id:newId(),src:index<0?undefined:continuedPhoto(partial,index)};
      })};
      checked.current=undefined;
      setPhotos(originals); setCategory(kind); restoreName(restoredName); setDescription(note); setRequest(instructions);
      setShotCount(count); setEditing(undefined); setReview(undefined); setStep('input');
      setNotice('');
      window.scrollTo(0,0);
    } catch {
      if(!ctl.signal.aborted)setErr('원본을 확인하지 못했어요. 사진 보관 기한과 연결을 확인해 주세요.');
    } finally {
      if(abort.current===ctl)abort.current=undefined;
      setBusy('');
    }
  }
  const planCost = ai.unlimited ? 0 : ai.credits;
  // Never offer a shorter paid plan while a photo order is still unresolved.
  const cachedDirection = checked.current?.key===checkKey
    ? (checked.current.reference as {direction?:CampaignDirection}|undefined)?.direction : undefined;
  const issue = directed && !draft && !retryPlan && scenes.current?.key===key ? scenes.current.issue : undefined;
  const stopped = issue && exhausted(issue.failures);
  const positions=prefix && scenes.current?.positions;
  const accepted=scenes.current?.key===key ? keptPositions(scenes.current.slots) : [];
  const inputFooter = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const footer = inputFooter.current;
    if (issue && writing === undefined && footer && footer.getBoundingClientRect().bottom > window.innerHeight - 80)
      footer.scrollIntoView({block:'nearest'});
  }, [issue, writing === undefined, step]);
  const canFinishSaved = directed && !draft && !retryPlan && saved>=3 && saved<chosenCount &&
    issue && rejectedShot(issue.code) && accepted[0]===0 && scenes.current?.slots.every(s=>!s.body) &&
    ['use','detail'].every(role=>accepted.some(i=>cachedDirection?.shots[i].role===role));
  const total = planCost === null ? null : withScenes && !draft ? fullCredits(planCost, scene.credits!, retryPlan ? 0 : chosenCount - saved) : planCost;
  const design = (reference?: unknown) => {
    if (referenceOnly) return referenceShots(parsed.category,chosenCount,request,intent.luxury,reference as ReferenceAnalysis|undefined);
    const read = reference as {art?:Direction[]; points?: string[]; facts?: {label?: string; value?: string; photoId?: string}[]} | undefined;
    const refs = new Set(parsed.photos.flatMap((p, i) => p.text ? ['p' + (i + 1)] : []));
    const facts = (read?.facts ?? []).filter(f => refs.has(f?.photoId ?? '') && !parsed.facts.some(v => v.label === f.label));
    const evidence = [description, ...(read?.points ?? []), ...facts.map(f => f.label + ': ' + f.value)].join('\n');
    return storyboard({name, request, evidence, category: parsed.category, productCampaign:!beauty, art:read?.art}, chosenCount);
  };

  async function generateWithAi(adConsent = false, onlyAccepted = false) {
    if (!base || !name.trim() || writing !== undefined || abort.current) return;
    if (stopped && !onlyAccepted) return;
    if (onlyAccepted && (!canFinishSaved || (adConsent && acceptedConsentKey!==key))) return;
    if (retryPlan) return recover(pending.current!.body.requestId);
    if (missingModel || !ai.available || !ai.credits) return;
    if (!adConsent && receipts.some(id=>id!==draft?.requestId) && !confirm('아직 열지 않은 제작 결과가 있어요. 기존 결과와 별개로 새 제작을 시작할까요?')) return;
    const balance = ai.balance;
    const needed=onlyAccepted ? planCost : total;
    if (!retryPlan && needed !== null && balance !== null && balance < needed) return setErr(`크레딧이 부족해요. ${needed}크레딧이 필요하고 ${balance}크레딧 남았어요.`);
    const ctl = new AbortController();
    abort.current = ctl;
    setWriting(0); setErr(''); setNotice(''); setClaims(undefined);
    const started = Date.now();
    const clock = window.setInterval(()=>setWriting(Math.floor((Date.now()-started)/1000)),1000);
    const prepared = new Map<string,string>();
    let submitted:Receipt | undefined;
    const typed=salesFacts(parsed.facts,cleanDescription(description));
    const retainedSpecs=prefix?scenes.current?.resumeSpecs??[]:[];
    const facts=[...typed,...retainedSpecs.filter(v=>!typed.some(t=>t.label===v.label))];
    const input = {...parsed, ...(directed?{facts}:{}), sourceDescription:description.trim(), storyboard: true, ...(beauty ? {beautyCampaign:true} : {productCampaign:true})};
    const made: {src: string; alt: string; role: 'scene'}[] = [], failed: string[] = [];
    try {
      // 1) 광고 표현 점검: 제목·상세설명·추가요청은 바로, 참고 이미지(글자 있는 사진)는 서버 AI가 읽어서 (차감 없음)
      const found: AdClaimNotice[] = [];
      for (const [where, value] of [['상품명', name], ['상세설명', description], ['추가요청', request]] as const) {
        for (const c of findInputClaims(value, input.category, where)) if (!found.some(f => f.phrase === c.phrase)) found.push({where, ...c});
      }
      if (!draft && (withScenes || input.photos.some(p => p.text)) && checked.current?.key !== checkKey) {
        const roles = withScenes && !directed ? design().map(s=>s.label) : undefined;
        setPhase(directed ? '사진 비교와 상품명·화보 기획 중' : roles ? '상품 사진 분석과 장면 기획 중' : '광고 표현 점검 중');
        const body = await buildPlanRequest('dc' + crypto.randomUUID().replace(/-/g, ''), {...input, checkOnly: true, roles, ...(directed ? {campaign:{count:chosenCount,auto:!category,studio:true,publication:true,...(readSpecs?{readSpecs:true}:{})}} : {})},prepared);
        if (prefix) {
          const savedOrder=prefix.shots.map((s,i)=>((positions?.[i]??i)+1)+'번 '+s.role+' '+s.label).join(', ');
          const prefixOnly=positions?.every((pos,i)=>pos===i);
          const guide='총 '+chosenCount+'장 중 '+(prefixOnly?'앞 ':'지정한 ')+prefix.shots.length+'장은 이미 촬영했으니 이 순서를 유지하세요. '+savedOrder+
            '. 남은 장면은 확인 가능한 원본만으로 구도를 새로 기획하세요. 기존 조명은 '+prefix.lighting;
          body.sellerRequest=[guide,input.sellerRequest].filter(Boolean).join('\n').slice(0,600);
        }
        const check = await runCheck(body, ai.credits, ctl.signal);
        // Don't send a fifth paid shot to a server that only supports four.
        if(shoe && chosenCount>fullSceneCount && roles && !Array.isArray((check.reference as {art?:unknown})?.art))
          throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
        if(directed) {
          const d=(check.reference as {direction?:CampaignDirection}|undefined)?.direction;
          if(!d?.item || !d.subject || !Array.isArray(d.shots) || d.shots.length!==chosenCount ||
             d.shots.some(s=>!s.views?.length || s.views.some(id=>!photos.some((p,i)=>!p.capture && id==='p'+(i+1)))))
            throw new PlanFailure('DETAIL_DIRECTION_FAILED');
          if (prefix) {
            // Preserve each delivered photo and its copy. The check uses
            // only the member's verified source files for the remaining shots.
            if (d.category!==prefix.category || d.shots.length!==chosenCount || !positions || prefix.shots.length!==positions.length)
              throw new PlanFailure('DETAIL_DIRECTION_FAILED');
            const first=prefix.shots.map((s,i)=>({...s,views:s.views?.length ? s.views : ['p'+(Math.min(i,photos.length-1)+1)]}));
            const all=[...d.shots];
            positions.forEach((pos,i)=>{all[pos]=first[i];});
            if(chosenCount>=3 && !['use','detail'].every(role=>all.some(s=>s.role===role)))
              throw new PlanFailure('DETAIL_DIRECTION_FAILED');
            for(const k of ['label','scene','benefit'] as const){
              const labels=all.map(s=>s[k]?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')).filter(Boolean);
              if(new Set(labels).size!==labels.length)throw new PlanFailure('DETAIL_DIRECTION_FAILED');
            }
            Object.assign(d,{...prefix,sourceViews:d.sourceViews,shots:all});
          }
        } else if(referenceOnly) {
          const guide=check.reference as ReferenceAnalysis|undefined;
          if (!guide?.subject || !Array.isArray(guide.art) || guide.art.length!==chosenCount ||
              guide.art.some(h=>!photos.some((p,j)=>!p.capture && h.photoId==='p'+(j+1))))
            throw new PlanFailure('REFERENCE_UNREADABLE');
        }
        checked.current = {key: checkKey, requestId:body.requestId, reference: check.reference, claims: check.claims};
      }
      if (checked.current?.key === checkKey) for (const c of checked.current.claims) if (!found.some(f => f.phrase === c.phrase)) found.push(c);
      if (found.length && !adConsent) { setAcceptedConsentKey(onlyAccepted ? key : undefined); setClaims(found); return; }
      const reference = checked.current?.key === checkKey ? checked.current.reference : undefined;
      const approved=reference as {documents?:PhotoDocument[];direction?:CampaignDirection;points?:string[];facts?:{label:string;value:string}[]}|undefined;
      let direction=onlyAccepted && cachedDirection
        ? {...cachedDirection,shots:accepted.map(i=>scenes.current?.slots[i].accepted??cachedDirection.shots[i])}
        : directed ? approved?.direction : undefined;
      if(directed && !draft && !direction) throw new PlanFailure('DETAIL_DIRECTION_FAILED');
      // A second check in the existing vision pass can catch screen captures
      // that looked like product photos on the phone. Keep original IDs stable.
      const documents=referenceOnly ? [] : photoDocuments(approved?.documents,new Set(photos.map((_,i)=>'p'+(i+1))));
      const hidden=new Set(documents.map(d=>d.photoId));
      const sources=photos.map((p,i)=>hidden.has('p'+(i+1))?{...p,capture:true}:p);
      const cleanBase=sceneBase(sources);
      if(!draft && !cleanBase) throw new PlanFailure('DETAIL_PRODUCT_PHOTO_REQUIRED');
      if(!draft && direction?.shots.some(s=>s.views.some(id=>hidden.has(id)))) throw new PlanFailure('DETAIL_DIRECTION_FAILED');
      const guide=referenceOnly && !directed ? reference as ReferenceAnalysis|undefined : undefined;
      const target=direction?.category ?? category ?? guide?.category ?? input.category;
      if (draft) {
        for (const p of retained) made.push({src:p.src,alt:p.alt ?? '상품 사진',role:'scene'});
      } else if (onlyAccepted) {
        const cache=scenes.current;
        if(!cache || cache.key!==key || !direction) throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
        for(const [i,shot] of direction.shots.entries()) {
          const src=cache.slots[accepted[i]]?.src;
          if(!src) throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
          made.push({src,alt:shot.label,role:'scene'});
        }
      } else if (withScenes && base) {
        if (scenes.current?.key !== key) scenes.current = {key, slots: Array.from({length: chosenCount}, () => ({id: newId()}))};
        const cache=scenes.current;
        cache.issue=undefined;
        const original=direction;
        const requestText=[name,description,request].join('\n');
        const planned=original && campaignShots(original,requestText);
        const shots=planned ?? design(reference);
        const slots=cache.slots;
        // Keep indices stable even when the fourth photo arrives after the tenth.
        const delivered=()=>{
          if(!original)throw new PlanFailure('DETAIL_DIRECTION_FAILED');
          const indices=keptPositions(slots);
          const selected=indices.map(i=>slots[i].accepted??original.shots[i]);
          return {indices,direction:{...original,shots:selected},photos:indices.map((i,k)=>({
            src:slots[i].src!,alt:selected[k].label,role:'scene' as const
          }))};
        };
        const checkpoint=async()=>{
          const check=checked.current;
          if(!original || !slots[0]?.src || check?.key!==checkKey || scope!==storageNamespace() || scenes.current!==cache)return;
          const kept=delivered();
          if(kept.indices.length===chosenCount)return;
          if(cache.interrupted?.images.length===kept.indices.length)return;
          try {
            const id='dd'+check.requestId.slice(2);
            const partial=interruptedCampaign(id,kept.direction,kept.photos.map(p=>p.src));
            partial.resumeCount=chosenCount;
            partial.resumeDirection=kept.direction;
            partial.resumeSpecs=readSpecs ? approved?.facts : cache.resumeSpecs;
            partial.resumePositions=kept.indices;
            const receipt:Receipt={requestId:id,photos:sources,input:{...input,category:target,photos:kept.photos,
              campaign:{count:kept.photos.length,direction:kept.direction}}};
            const {prepared}=prepareResult(partial,'',receipt);
            const copy=await savePage(scope,prepared,'중단된 화보 초안',undefined,{restoreAt:new Date().toISOString(),extendDraft:true}).catch(()=>undefined);
            if(scope===storageNamespace() && scenes.current===cache){
              const stored=copy?.versions[0]?.page;
              const current=stored && stored.images.length===kept.photos.length && stored.images.every((im,i)=>im.src===kept.photos[i].src);
              cache.interrupted=current ? stored : prepared;
              cache.stored=!!current;
              if(copy)window.dispatchEvent(new Event('aiadcast-detail-saved'));
            }
          }catch{cache.stored=false;}
        };
        const queue=original?shotQueue(slots):slots.map((_,i)=>i);
        let lightingReference:string|undefined;
        while(queue.length){
          const i=queue.shift()!;
          const slot=slots[i];
          ctl.signal.throwIfAborted();
          if(scope!==storageNamespace() || scenes.current!==cache)throw new PlanFailure('SESSION_CHANGED');
          if(slot.src){made.push({src:slot.src,alt:shots[i].label,role:'scene'});continue;}
          const failures=slot.failures??0;
          const revised=original && replacement(original.shots[i],original,failures);
          const alternate=original && revised && failures ? campaignShots({...original,
            shots:original.shots.map((s,j)=>i===j?revised:s)},requestText)[i] : undefined;
          const variant=original && planned ? shotVariant(original,alternate??planned[i],failures) : undefined;
          const shot=variant??shots[i];
          const waiting=slots.flatMap((s,j)=>s.failures && !s.src && !s.blocked && j!==i?[j+1]:[]);
          const done=keptPositions(slots).length;
          setRecovery(failures===3 && revised?.label!==original?.shots[i].label ? (i+1)+'번은 다른 장면으로 바꿔 만들고 있어요.' :
            failures ? (i+1)+'번을 새 구도로 만들고 있어요.' :
            waiting.length ? waiting.join('·')+'번은 나머지 사진을 만든 뒤 다시 만들어요.' : '');
          setPhase(failures || waiting.length ? `${done}/${slots.length}장 완성 · ${i+1}번 제작 중` :
            planned ? `${i+1}/${slots.length} · ${shot.label} 촬영과 검수 중` : `장면 이미지 ${i + 1}/${slots.length} 만드는 중`);
          try {
            const hint = hintFor((reference as {art?:Direction[]}|undefined)?.art, shot.label, i);
            const selected = hint?.photoId ? sources.find((p,j)=>!p.capture && hint.photoId==='p'+(j+1)) : undefined;
            const views=variant?.views.map(id=>photos[Number(id.slice(1))-1].src);
            if(!views && referenceOnly && !selected) throw new PlanFailure('REFERENCE_UNREADABLE');
            if(original && (!original.concept || original.makeName) && i>0 && slots[0].src && failures<2) lightingReference ??= await planPhoto(slots[0].src,640);
            slot.body ??= await sceneRequest({name:direction?.subject ?? guide?.subject ?? (intent.suggestName ? categoryNames[target] : name),
              category:target,referenceOnly:direction?.referenceOnly ?? referenceOnly, views:views?.slice(1),lightingReference:failures<2?lightingReference:undefined,photo:views?.[0] ?? (selected ?? cleanBase!).src, scene: shot.brief, format: shot.format}, slot.id);
            ctl.signal.throwIfAborted();
            const generated=(await runScene(slot.body, ctl.signal)).data;
            if((original || referenceOnly) && (photos.some(p=>p.src===generated) || (original && slots.some(s=>s.src===generated)))) throw new SceneFailure('NEW_PHOTO_REQUIRED');
            slot.src=generated;
            slot.body=undefined;
            if(!original)made.push({src:generated,alt:shot.label,role:'scene'});
            if(original && revised && variant){
              slot.accepted=failures ? {...revised,views:variant.views} : revised;
              if(slots.some(s=>s.failures && !s.src))await checkpoint();
            }
          } catch (e) {
            if (ctl.signal.aborted) throw e;
            const code = e instanceof SceneFailure ? e.message : '';
            const quota = providerLimit(code);
            const retry=e instanceof SceneFailure && e.replaceable;
            // Unknown billing or a pending poll must retain its exact request.
            if(quota || (directed && (retry || ['NEW_PHOTO_REQUIRED','DETAIL_REVIEW_FAILED','CONTENT_REJECTED','PROVIDER_FAILED'].includes(code)))){
              slot.id=newId();slot.body=undefined;
            }
            if(original && variant && isShotIssue(code)){
              if(retry)slot.failures=failures+1;
              const problem={code,number:i+1,label:shot.label,primary:Number(variant.views[0].slice(1)),failures:slot.failures??0};
              if(retry){
                await checkpoint();
                if(!exhausted(problem.failures)){
                  if(i===0)queue.unshift(i);
                  else queue.push(i);
                  continue;
                }
                slot.blocked=problem;
                if(i!==0)continue;
              }
              cache.issue=problem;
            }
            if(quota || directed){
              if(quota || rejectedShot(code) || code==='DETAIL_REVIEW_FAILED')await checkpoint();
              if(cache.issue)cache.issue.stored=cache.stored;
              if(original)made.push(...delivered().photos);
              throw e;
            }
            failed.push(code);
            // 시간 초과는 같은 요청으로 이어서 확인하고, 그 밖의 실패는 다음에 새 요청으로 만든다.
            // 크레딧·한도·시간 초과면 기획(5크레딧)으로 넘어가지 않고 멈춘다. 만든 장면은 보관한다.
            if (stopScenes(code) || !['SCENE_FAILED','PROVIDER_FAILED','CONTENT_REJECTED'].includes(code)) throw e;
            slot.id = newId(); slot.body = undefined;
            if (model && i === 0) throw new SceneFailure('MODEL_SCENE_FAILED');
          }
        }
        setRecovery('');
        if(original){
          const kept=delivered();
          made.push(...kept.photos);
          const blocked=slots.find(s=>s.blocked)?.blocked;
          if(blocked){
            await checkpoint();
            cache.issue={...blocked,stored:cache.stored};
            throw new SceneFailure(blocked.code);
          }
          if(made.length!==chosenCount)throw new PlanFailure('INVALID_DETAIL_PAGE_REQUEST');
          direction=kept.direction;
        }
        void sceneAvailability().then(setScene);
      }
      if (referenceOnly && !made.length) throw new SceneFailure('NEW_PHOTO_REQUIRED');
      setPhase('문구 작성과 사진 배치 중');
      const planInput = draft?.input ?? {...input, ...(adConsent ? {adConsent: true} : {}),
        ...(direction ? {category:target,campaign:{count:direction.shots.length,direction},photos:made,
          ...(documents.length && !direction.referenceOnly ? {reference:{documents}} : {}),
          points:[...input.points,...(approved?.points ?? [])].slice(0,6),
          facts:[...input.facts,...(approved?.facts ?? [])]} :
          referenceOnly ? {category:target,beautyCampaign:target==='beauty',productCampaign:target!=='beauty',photos:made} :
          {...(reference ? {reference} : {}), ...(fixedPhotos?{campaign:{originals:true,count:sources.filter(p=>!p.capture).length}}:{}),
            photos:[...input.photos.slice(0,16-made.length).map((p,i)=>hidden.has('p'+(i+1))?{...p,text:true}:p),...made]})};
      ctl.signal.throwIfAborted();
      const body = await buildPlanRequest('dp' + crypto.randomUUID().replace(/-/g, ''), planInput,prepared);
      ctl.signal.throwIfAborted();
      if(body.campaign?.direction?.concept) {
        setPhase('화보 전체 배치와 문구 검토 중');
        const proof=await layoutProof(body,ctl.signal,await pageFonts());
        ctl.signal.throwIfAborted();
        // Keep the proof out of persistent receipts and downloads.
        if(proof)body.campaign={...body.campaign,proof};
      }
      const receipt: Receipt = {requestId:body.requestId, input:planInput, photos:draft?.photos ?? sources, projectId:page && !draftPattern.test(page.projectId) ? page.projectId : undefined};
      try { await writeReceipt(scope, receipt); } catch { throw new PlanFailure('LOCAL_SAVE_FAILED'); }
      if (ctl.signal.aborted) { await discardReceipt(scope, body.requestId); ctl.signal.throwIfAborted(); }
      submitted = receipt;
      pending.current = {key, body};
      setReceipts(ids => [body.requestId, ...ids]);
      const {page: planned, charged} = await runPlan(body, ai.credits, ctl.signal);
      if (draft) await forget(draft.requestId);
      const restored = restorePage(planned, planInput.photos, null);
      const used = (charged ? ai.credits : 0) + (draft ? 0 : (made.length - saved) * (scene.credits ?? 0));
      const parts = [restored.campaign?.originals ? '올린 사진으로 완성했어요' : made.length ? `AI 장면 이미지 ${made.length}장을 넣어 완성했어요` : 'AI가 만들었어요'];
      if (saved) parts.push(`기존 장면 ${saved}장 재사용`);
      if (used) parts.push(`${used}크레딧 사용`);
      if (failed.length) parts.push(`장면 ${failed.length}장은 만들지 못해 차감하지 않았어요`);
      show({...restored, projectId: receipt.projectId ?? restored.projectId}, parts.join(' · '), receipt);
      scenes.current = undefined; pending.current = undefined; checked.current = undefined;
      void planAvailability().then(setAi);
    } catch (e) {
      if (e instanceof PlanRejected && (e.message === 'DETAIL_PAGE_REVIEW_FAILED' || providerLimit(e.message)) && submitted) {
        // Preserve paid images across reloads. A timeout or stopped poll must
        // instead look up the same job and must never submit a second order.
        pending.current = undefined;
        const receipt = {...submitted,reviewFailed:true};
        setReview({key,receipt});
        await writeReceipt(scope,receipt).catch(()=>undefined);
        if (draft) await forget(draft.requestId);
        setErr(providerLimit(e.message) ? sceneErrorText(e.message,ai.unlimited) : planErrorText(e.message));
        void planAvailability().then(setAi);
        return;
      }
      if (e instanceof PlanRejected && pending.current?.key === key) await forget(pending.current.body.requestId);
      if (!ctl.signal.aborted) {
        const code = e instanceof Error ? e.message : '';
        if (providerLimit(code)) {
          setErr(sceneErrorText(code,ai.unlimited));
          void planAvailability().then(setAi);
          return;
        }
        const shotNotice = e instanceof SceneFailure && scenes.current?.key===key && scenes.current.issue?.code===code;
        if (!shotNotice) {
          const message = e instanceof SceneFailure ? sceneErrorText(code) : planErrorText(code);
          setErr(made.length ? message + ' 완성한 사진 ' + made.length + '장은 그대로 사용해요.' : message);
        }
      }
      void planAvailability().then(setAi);
    } finally {
      window.clearInterval(clock);
      if (abort.current === ctl) abort.current = undefined;
      setWriting(undefined); setPhase(''); setRecovery('');
    }
  }

  async function forget(id: string) {
    await discardReceipt(scope, id).catch(() => undefined);
    if (pending.current?.body.requestId === id) pending.current = undefined;
    setReview(prev=>prev?.receipt.requestId===id ? undefined : prev);
    setReceipts(ids => ids.filter(x => x !== id));
  }

  // Both a local receipt and an external restore link are read-only. The server
  // looks up the id in the signed-in user's schema. Never submit a new order.
  async function recover(id: string) {
    if (abort.current || adding || !/^dp[0-9a-f]{32}$/.test(id)) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setErr(''); setPhase('제작 결과 확인 중'); setWriting(0);
    try {
      const receipt = await readReceipt(scope, id);
      ctl.signal.throwIfAborted();
      if (receipt?.reviewFailed) { openDraft(receipt); return; }
      const {page: result} = await resumePlan(id, ctl.signal, setWriting);
      ctl.signal.throwIfAborted();
      const local = !receipt && (await loadRecord(scope,result.projectId))?.versions[0]?.page;
      ctl.signal.throwIfAborted();
      if (receipt) {
        const restored = restorePage(result,receipt.input.photos,null);
        show({...restored,projectId:receipt.projectId ?? restored.projectId}, '완성한 상세페이지를 다시 열었어요. 추가 차감은 없어요.',receipt);
      } else if (local) {
        await reopen(local);
      } else {
        const recovered = {...composeBeauty(result), serverPreview:true}; persist(recovered);
        await reopen(recovered,'추가 차감 없이 복구했어요. 사진은 서버에 보관한 축소본입니다.');
      }
      if (id === linkId) {
        setLinkId('');
        history.replaceState(history.state,'',location.pathname+location.search+'#detail-page');
      }
      pending.current = undefined; checked.current = undefined; scenes.current = undefined;
    } catch (e) {
      if (!ctl.signal.aborted) {
        if (e instanceof PlanRejected && (e.message==='DETAIL_PAGE_REVIEW_FAILED' || providerLimit(e.message))) {
          const local = await readReceipt(scope,id).catch(()=>undefined);
          if (local && !ctl.signal.aborted) { openDraft(local); return; }
        }
        if (e instanceof PlanRejected) await forget(id);
        setErr(planErrorText(e instanceof Error ? e.message : ''));
      }
    } finally {
      if (abort.current === ctl) abort.current = undefined;
      setWriting(undefined); setPhase(''); setRecovery('');
    }
  }

  async function open(id: string, signal?: AbortSignal) {
    try {
      if (scope !== storageNamespace() || id.startsWith('~')) return false;
      const r = await loadRecord(scope, id).catch(() => undefined);
      signal?.throwIfAborted();
      if (!r && signal) {
        // History reads a finished result only. Prefer full photos from an
        // interrupted local save, and never replace an existing project.
        const {page:result, updatedAt} = await accountPage(scope, id, AbortSignal.any([signal, AbortSignal.timeout(draftPattern.test(id) ? 90000 : 25000)]));
        const receipt = await readReceipt(scope, id).catch(() => undefined);
        signal.throwIfAborted();
        if (scope !== storageNamespace()) return false;
        const original = receipt && !receipt.reviewFailed && receipt.requestId === id;
        const candidate = draftPattern.test(id) ? result : original
          ? prepareResult(restorePage(result, receipt.input.photos, null), '', receipt).prepared
          : {...composeBeauty(result), serverPreview:true};
        const copy = await savePage(scope, candidate, draftPattern.test(id) ? '화보 초안 복구' : '완성본 복구', original ? id : undefined, {restoreAt:updatedAt})
          .catch(() => undefined);
        signal.throwIfAborted();
        const latest = copy?.versions[0]?.page ?? candidate;
        if (latest.projectId !== id || (copy && copy.scope !== scope)) return false;
        await reopen(latest, copy ? '' : '이 기기에 저장하지 못했어요. 저장 공간을 확인해 주세요.', signal, copy?.versions[0]?.note);
        return true;
      }
      const p = r?.versions?.[0]?.page;
      if (!p || r?.scope !== scope || p.projectId !== id) throw Error('PAGE_NOT_FOUND');
      signal?.throwIfAborted();
      await reopen(p, '', signal, r.versions[0].note);
      return true;
    } catch {
      if (!signal?.aborted) setErr(draftPattern.test(id) ? '화보 초안을 열지 못했어요. 연결과 사진 보관 기한을 확인해 주세요.' : '저장한 상세페이지를 열지 못했어요.');
      return false;
    }
  }
  async function reopen(saved: DetailPage, message='', signal?: AbortSignal, note?:string) {
    const p=await checkStoredTables(saved);
    signal?.throwIfAborted();
    if (scope !== storageNamespace()) throw Error('SESSION_CHANGED');
    if(p!==saved) message=[message, '이전 시안의 표 이미지는 참고 자료로 남겨 두었어요.'].filter(Boolean).join(' ');
    const restored = p.input?.photos?.map(({src, imageId, ...meta}) => ({
      ...meta, id: newId(), src: src ?? p.images.find(im => im.id === imageId)?.src ?? '',
    })).filter(photo => photo.src);
    setPhotos(restored ?? p.images.filter(im => im.role !== 'scene').map(im => ({id: newId(), src: im.src, capture: im.text})));
    setPage(cleanDraftLabels(p,note)); restoreName(p.input?.nameRequest ?? p.product.name); setCategory(p.input?.category); setShotCount(undefined); setMotion(false);
    setDescription(p.input?.description ?? p.sourceDescription ?? ''); setRequest(p.input?.request ?? '');
    const invalidTitle=isDetailCommand(p.product.name);
    setStep(invalidTitle?'input':'preview');
    setErr(invalidTitle?'이전 결과의 제목에 요청 문장이 있어요. 입력과 사진을 불러왔으니 다시 만들 수 있어요.':'');
    if (p.serverPreview && !message.includes('축소')) message = ('서버에 보관한 축소 사진으로 열었어요. ' + message).trim();
    setNotice(message); setEditing(undefined);
    window.scrollTo(0, 0);
  }
  function startNew() {
    setCategory(undefined); setShotCount(undefined); setMotion(false);
    scenes.current = undefined; pending.current = undefined; checked.current = undefined;
    setReview(undefined); setPage(undefined); setPhotos([]); restoreName(''); setDescription(''); setRequest(''); setErr(''); setNotice('');
  }

  async function saveFiles() {
    if (!page || busy) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setErr(''); setNotice(''); setEditing(undefined);
    const batch = newBatchId();
    let savedFiles = 0;
    try {
      setBusy('이미지 만드는 중');
      const made = await exportJpgs(page, ctl.signal, (d, t) => setBusy(`이미지 만드는 중 ${d}/${t}`), await pageFonts());
      // 앱 저장 규칙(ExportPolicy.batchMime)에 맞춘 이름. 첫 장은 쇼핑몰용 긴 이미지다.
      const files = made.map((f, i) => new File([f], batchName(batch, i, 'jpg'), {type: 'image/jpeg'}));
      setBusy('저장하는 중');
      // Android accepts at most ten files per save. Keep the same file prefix
      // and continuous ordering across batches, including the full-page image.
      if (native) {
        while (savedFiles < files.length) {
          if (scope !== storageNamespace()) throw Error('SESSION_CHANGED');
          const next = files.slice(savedFiles, savedFiles + 10);
          await exportBatch(next, 'save', ctl.signal);
          savedFiles += next.length;
        }
      } else {
        await exportBatch(files, 'save', ctl.signal, true);
      }
      const long = made.some(f => f.name.endsWith('-00-full.jpg'));
      setNotice(`${long ? '긴 이미지 1장과 ' : '페이지가 길어 나누었어요. '}구역별 ${files.length - Number(long)}장을 ${native ? '사진첩에 저장했어요.' : '압축 파일로 받았어요.'}`);
    } catch {
      if (!ctl.signal.aborted) setErr(savedFiles ? `먼저 ${savedFiles}장을 저장했어요. 나머지 파일은 저장하지 못했어요.` : '저장하지 못했어요. 다시 눌러 주세요.');
    } finally {
      if (abort.current === ctl) abort.current = undefined;
      setBusy('');
    }
  }

  async function saveMotion() {
    if(!page || busy || abort.current)return;
    if(!videoMime())return setErr('이 브라우저에서는 영상 저장을 지원하지 않아요. 최신 Chrome에서 열어 주세요.');
    const ctl=new AbortController();
    abort.current=ctl;
    setErr('');setNotice('');setBusy('모션 준비 중');
    let owned:Awaited<ReturnType<typeof prepareMovie>>|undefined;
    try{
      if(!preview?.movie)owned=await prepareMovie(page,ctl.signal,await pageFonts());
      const film=preview?.movie??owned!;
      const file=await movieFile(film,ctl.signal,n=>setBusy(n===100?'영상 저장 중':'모션 만드는 중 '+n+'%'));
      ctl.signal.throwIfAborted();
      if(scope!==storageNamespace())throw Error('SESSION_CHANGED');
      await exportBatch([file],'save',ctl.signal);
      setNotice('전체 모션 영상 '+film.seconds+'초 · '+(file.type==='video/mp4'?'MP4':'WebM')+'로 저장했어요.');
    }catch(e){
      if(!ctl.signal.aborted)setErr(e instanceof Error && e.message==='MOVIE_BACKGROUND'
        ?'화면을 벗어나 영상 저장이 중단됐어요. 이 화면에서 다시 시도해 주세요.'
        :'영상을 저장하지 못했어요. 이 화면에서 다시 시도하거나 다른 브라우저에서 열어 주세요.');
    }finally{
      owned?.dispose();
      if(abort.current===ctl)abort.current=undefined;
      setBusy('');
    }
  }
  if (opening !== 'ready') return <section className="dcs">
    <button type="button" className="dcs-link" onClick={onBackToProjects}>내 프로젝트로 돌아가기</button>
    {opening === 'loading' ? <p role="status">상세페이지를 여는 중이에요.</p>
      : <p className="dcs-error" role="alert">상세페이지를 열지 못했어요. 연결 상태와 서버 보관 기한을 확인해 주세요.</p>}
  </section>;
  if (step === 'preview' && page) {
    const block = page.blocks.find(b => b.id === editing);
    const hasMovie=page.images.some(image=>image.src && !image.text);
    const playing=motion && hasMovie;
    const isDraft=draftPattern.test(page.projectId);
    const target=page.resumeCount ?? (page.images.length===3 && page.campaign?.roles.includes('detail') &&
      page.campaign.roles.includes('use') ? 6 : undefined);
    return <section className="dcs dcs-preview">
      <PreviewHeader busy={!!busy} projects={!!onBackToProjects}
        back={onBackToProjects ?? (() => { setStep('input'); setEditing(undefined); })}/>
      {hasMovie && <div className="dcs-switch" role="group" aria-label="미리보기 방식">
        <button type="button" disabled={!!busy} aria-pressed={!playing} onClick={()=>setMotion(false)}>정지 이미지</button>
        <button type="button" disabled={!!busy} aria-pressed={playing} onClick={()=>{setEditing(undefined);setMotion(true);}}>모션 보기</button>
      </div>}
      {!playing && page.beautyStyle && <div className="dcs-palette">
        <label htmlFor="dcs-palette">배경과 글자색</label>
        <select id="dcs-palette" value={page.beautyStyle} disabled={!!busy} onChange={event=>{
          const style=event.target.value as BeautyStyle;
          change(p=>({...p,beautyStyle:style}));
        }}>{Object.entries(directions).map(([id,d])=><option key={id} value={id}>{d.name}</option>)}</select>
        {page.blocks.some(b=>b.id==='beauty-results') &&
          <button type="button" disabled={!!busy} onClick={()=>setEditing('beauty-results')}>수치 고치기</button>}
      </div>}
      {isDraft && <div className="dcs-draft-bar">
        <span className="dcs-notice">초안 · {page.resumeCount ? page.resumeCount+'장 중 ' : ''}{page.images.length}장</span>
        {target && v3 && scene.available &&
          <button className="dcs-continue" type="button" disabled={!!busy} onClick={()=>void prepareContinuation(page)}
            aria-description={'기존 '+page.images.length+'장으로 '+target+'장 제작 준비'}>
            {page.resumeCount ? '이어서 만들기' : target+'장으로 늘리기'}<ChevronRight size={17} aria-hidden="true"/>
          </button>}
      </div>}
      {notice && <p className="dcs-notice" role="status">{notice}</p>}
      {playing ? preview?.movie ? <DetailMovie movie={preview.movie} busy={!!busy}/>
        : preview ? <p role="alert" className="dcs-error">모션을 불러오지 못했어요. 정지 이미지로 돌아가 다시 시도해 주세요.</p>
        : <p role="status" className="dcs-tip">전체 모션 준비 중</p>
        : <PagePreview page={page} fonts={fonts} selected={editing} onPick={id => !busy && setEditing(id)}/>}
      {err && <p className="dcs-error" role="alert">{err}</p>}
      <footer className="dcs-foot">
        {busy ? <div role="status" className="dcs-progress">{busy}</div> : <div className="dcs-downloads">
          <button type="button" className="dcs-primary" onClick={()=>void saveFiles()}>{native?'사진첩에 저장하기':'이미지로 받기'}</button>
          {hasMovie && <button type="button" className="dcs-primary dcs-video" disabled={playing && !preview}
            onClick={()=>void saveMotion()}>모션으로 받기</button>}
        </div>}
        {busy ? <button className="dcs-revise" onClick={() => abort.current?.abort()}>취소</button>
          : <button className="dcs-revise" type="button" onClick={() => { setStep('input'); setEditing(undefined); }}>
              <PencilLine size={18} aria-hidden="true"/>입력 고치고 다시 만들기
            </button>}
      </footer>
      {block && <SectionSheet key={block.id} page={page} block={block} onClose={() => setEditing(undefined)}
        onDone={next => { change(next); setEditing(undefined); }}/>}
    </section>;
  }
  const ready = !!base && !!name.trim();
  const waiting = [...new Set([linkId,...receipts].filter(id=>id && id!==draft?.requestId))];
  return <section className="dcs dcs-input"><div style={{display:'contents'}} inert={writing !== undefined || undefined}>
    {onBackToProjects && <button type="button" className="dcs-link" onClick={onBackToProjects}>내 프로젝트로 돌아가기</button>}
    <h1>상세페이지 만들기</h1>
    <p className="dcs-lead">{prefix ? '기존 '+saved+'장 유지 · 새 사진 '+(chosenCount-saved)+'장 추가' : '상품 사진과 장점 한 줄로 시작하세요.'}</p>
    {waiting.map((id,i) => <div className="dcs-recover" key={id}>
      <button disabled={adding} onClick={() => void recover(id)}>제작 결과 다시 열기{waiting.length > 1 ? ' ' + (i+1) : ''} · 추가 차감 없음</button>
      {!linkId && <button aria-label="복구 기록 지우기" onClick={() => {
        if (confirm('이 기기의 복구 기록과 임시 사진이 지워져요. 서버 작업은 취소되지 않습니다. 지울까요?')) void forget(id);
      }}><X size={17}/></button>}
    </div>)}
    <div className={'dcs-drop' + (photos.length ? ' has' : '')}>
      {photos.length > 0 && <div className="dcs-photos">
        {photos.map((p, i) => <div className="dcs-thumb" key={p.id}>
          <img src={p.src} alt={p === base && !referenceOnly ? '대표 사진' : `사진 ${i + 1}`}/>
          {p === base && !referenceOnly && <span>대표</span>}
          {p.capture && <button className="dcs-thumb-warn" aria-label={`사진 ${i + 1} ${captureLabel} · 사진 자르기`} onClick={() => setCropping(p)}>{captureLabel}</button>}
          <button aria-label="사진 빼기" onClick={() => setPhotos(ps => ps.filter(x => x.id !== p.id))}><X size={14}/></button>
        </div>)}
      </div>}
      {!referenceOnly && textPhotos(photos).length > 0 && <div className="dcs-capture info" role="note">
        <b>글자 있는 사진 {textPhotos(photos).length}장은 참고 자료로 써요</b>
        <p>AI가 사진 속 글자를 읽어 상품 정보를 정리해요. 사이즈표는 새 표로 만들어요.</p>
        <button className="ghost" onClick={() => setCropping(textPhotos(photos)[0])}><Crop size={15}/> 사진 자르기</button>
      </div>}
      {photos.length < maxPhotos && <button className="dcs-attach" disabled={adding} onClick={() => fileInput.current?.click()}>
        <ImagePlus size={20}/>{adding ? '사진 읽는 중' : photos.length ? '사진 더 첨부하기' : '사진 첨부하기'}
      </button>}
      <p className="dcs-drop-hint">{photos.length ? `${photos.length}/${maxPhotos}장` : `최대 ${maxPhotos}장`} · 한 장당 {detailPhotoMB}MB 이하</p>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="상품 사진" onChange={e => void addPhotos(e.target.files)}/>
    </div>
    <div className="dcs-field">
      <label htmlFor={automaticName ? undefined : nameId}>상품/서비스명</label>
      {v3 && <div className="dcs-naming" role="radiogroup" aria-label="이름 입력 방식">
        <label>
          <input type="radio" name={nameId} value="manual" checked={!automaticName} onChange={()=>setAiNaming(false)}/>
          <span><PencilLine size={17} aria-hidden="true"/>직접 입력</span>
        </label>
        <label>
          <input type="radio" name={nameId} value="ai" checked={automaticName} onChange={()=>setAiNaming(true)}/>
          <span><Sparkles size={17} aria-hidden="true"/>AI로 짓기</span>
        </label>
      </div>}
      {automaticName
        ? <p className="dcs-naming-hint" role="status">브랜드와 상품명을 함께 지어요.</p>
        : <input id={nameId} data-field="상품명" value={manualName} maxLength={v3 ? 160 : 40}
            onChange={e => setManualName(e.target.value)} placeholder="예: 스테인리스 보온 텀블러 500ml"/>}
    </div>
    <label className="dcs-field">상품/서비스의 장점
      <textarea aria-label="상품/서비스의 장점 · 상세설명" data-field="상세설명" value={description} rows={Math.min(10,Math.max(beauty ? 3 : 2,description.split('\n').length+1))} maxLength={1500} onChange={e => setDescription(e.target.value)}
        placeholder={shoe ? '예: 가벼운 탄성 폼, 발을 받쳐 주는 카본 플레이트, 앞뒤 고무 패치' : beauty ? '예: 건조한 피부에 수분을 채우는 세럼\n히알루론산 함유, 산뜻한 제형\n가격 29,000원' : '예: 한 손으로 열리는 뚜껑, 오래가는 보온력'}/>
    </label>
    <div className="dcs-options">
      <label>분야<select value={category ?? ''} onChange={e => setCategory(e.target.value as Category || undefined)}>
        <option value="">{v3 || referenceOnly ? '사진으로 자동 분류' : '자동 · '+categoryNames[parseQuickInput({...quick(), category: undefined}).category]}</option>
        {Object.entries(categoryNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>
    {base && ai.available && (v3 || scene.available || model || newOnly) && <div className="dcs-photo-mode dcs-shot-picker">
      <div className="dcs-shot-heading">
        <strong aria-live="polite">{draft || (saved && saved===chosenCount) ? (retained.length || saved ? `만든 사진 ${retained.length || saved}장 재사용` : '올린 사진만 사용')
          : fixedPhotos ? '원본 고정 화보' : prefix ? '화보 총 '+chosenCount+'장' : newOnly || (v3 && chosenCount>0) ? `새 화보 ${chosenCount}장` : withScenes ? `AI 사진 ${chosenCount}장 추가` : '새 화보 장수'}</strong>
        {shotCount===undefined ? <span>자동 추천</span>
          : <button type="button" onClick={()=>setShotCount(undefined)}>자동으로 복귀</button>}
      </div>
      <div role="group" aria-label="AI가 새로 만들 사진" className="dcs-shot-grid" data-limit={limit}>
        {Array.from({length:limit},(_,i)=>
          <button key={i} type="button" disabled={!scene.available} aria-pressed={chosenCount===i+1}
            onClick={()=>setShotCount(i+1)}>{i+1}장</button>)}
        {!newOnly && <button type="button" className="dcs-originals" aria-pressed={chosenCount===0}
          onClick={()=>setShotCount(0)}>올린 사진만 사용하기{model ? ' · 모델 제외' : ''}</button>}
      </div>
      {directed && sourcesKey && !prefix && <label className="dcs-spec-source">
        <input type="checkbox" checked={readSpecs} disabled={!!busy || !!saved || !!draft || !!retryPlan}
          onChange={e=>setSpecSource(e.currentTarget.checked?sourcesKey:'')}/>
        첨부한 캡처가 모두 같은 상품이에요
      </label>}
      <p className="dcs-safe">{fixedPhotos ? '제품을 다시 그리지 않고 원본 사진과 확대 컷으로 구성해요.' : v3 && missingModel
        ? (newOnly ? '지금은 새 화보를 만들 수 없어요. 올린 사진은 결과에 넣지 않아요.' : '지금은 올린 사진만 사용할 수 있어요.')
        : directed || newOnly
        ? (intent.suggestName ? '브랜드와 상품명을 새로 짓고, ' : '')+'완성본에는 새 화보만 넣어요.'+(textPhotos(photos).length ? prefix && scenes.current?.resumeSpecs?.length ? ' 전에 확인한 사양을 그대로 써요.' : readSpecs ? ' 캡처를 AI에 보내 제품 사양도 읽어요.' : styleOnly ? ' 캡처는 색감과 여백만 참고해요.' : ` 도면·캡처 등 ${textPhotos(photos).length}장은 제외해요.` : '')
        : withScenes
        ? draft || saved===chosenCount ? '새 사진을 만들지 않고 문구와 배치만 완성해요.'
        : model ? '모델과 상품이 함께 나온 사진을 만들어요.' : '상품 화보나 사용 사진을 새로 만들어요. 장수가 늘면 더 오래 걸려요.'
        : missingModel ? '모델 사진을 만들려면 사진 생성 연결이 필요해요.'
        : model ? '모델 없이 올린 사진으로 문구와 배치를 만들어요.' : 'AI가 문구와 배치만 완성해요.'}</p>
    </div>}
    {base && (v3 || ready) && ai.available && !scene.available && !checking && !retryPlan && <div className="dcs-small">
      {scene.reason ? sceneErrorText(scene.reason) : '사진 생성에 연결되지 않았어요.'}
      <button type="button" className="dcs-link" onClick={() => void refresh()}>사진 생성 다시 연결</button>
    </div>}
    {!directed && !referenceOnly && shoe && withScenes && <p className="dcs-direction">
      {design().map(s=>s.label).join(' · ')}
    </p>}
    {!directed && !referenceOnly && name.trim() && parsed.category==='beauty' && <p className="dcs-direction">
      {directions[beautyStyle(name,request,description)].name} · {withScenes ? '새 사진 '+chosenCount+'장' : '제품 사진과 핵심 정보'}
    </p>}
    <label className="dcs-field">추가요청 <em>선택</em>
      <textarea data-field="추가요청" value={request} rows={request ? 3 : 1} maxLength={600} onChange={e => setRequest(e.target.value)}
        placeholder={shoe ? '예) 인물 없이 제품만' : beauty ? '예) 한국인 모델과 촉촉한 제형' : '예) 자연광으로 밝게'}/>
    </label>
    <DetailInputGuide/>
    {cropping && <CropSheet photo={cropping} onClose={() => setCropping(undefined)}
      onKeep={() => setCropping(undefined)}
      onCrop={async box => {
        try {
          const next = await readPhoto(await cropPhoto(cropping, box), newId());
          // 자른 사진은 다시 판별한다: 상품만 남기면 결과물 사진으로, 글자가 남아 있으면 계속 참고 자료로 쓴다.
          setPhotos(ps => ps.map(x => (x.id === cropping.id ? next : x)));
          setCropping(undefined);
        } catch { setErr('사진을 자르지 못했어요. 다른 사진으로 해 주세요.'); setCropping(undefined); }
      }}/>}
    {err && <p className="dcs-error" role="alert">{err}</p>}
    {interrupted && !issue && !draft && !retryPlan && writing===undefined && <div className="dcs-photo-mode">
      <strong>{chosenCount}장 중 {saved}장을 만들었어요</strong>
      <div className="dcs-draft-photos">{interrupted.images.map(p=><img key={p.id} src={p.src} alt={p.alt}/>)}</div>
      <button type="button" className="dcs-fast" onClick={()=>previewInterrupted(interrupted)}>이 {saved}장으로 초안 열기 · 추가 차감 없음</button>
    </div>}
    {draft && !retryPlan && writing===undefined && <div className="dcs-photo-mode">
      <strong>{retained.length ? `만든 사진 ${retained.length}장을 보관했어요` : '올린 사진으로 바로 시작할 수 있어요'}</strong>
      <div className="dcs-draft-photos">{draft.input.photos.filter(p=>!p.text && (!retained.length || p.role==='scene')).map((p,i)=><img src={p.src} alt={`초안 사진 ${i+1}`} key={i}/>)}</div>
      <button className="dcs-fast" onClick={()=>openDraft(draft)}>사진으로 초안 편집 · 추가 차감 없음</button>
    </div>}
    {page && <button className="dcs-link" onClick={startNew}>새 상품으로 시작</button>}
    </div><footer ref={inputFooter} className="dcs-foot">
      {issue && writing===undefined && scenes.current && <DetailShotNotice issue={issue}
        source={photos[issue.primary-1]?.src} slots={scenes.current.slots}/>}
      {writing !== undefined && recovery && <p role="status" className="dcs-small">{recovery}</p>}
      {writing !== undefined
        ? <div className="dcs-progress-actions">
            <button type="button" className="dcs-primary dcs-progress" disabled aria-live="off">
              <span>{phase || 'AI 제작 중'}</span><span>{writing}초</span>
            </button>
            <button type="button" className="dcs-primary dcs-stop" onClick={() => abort.current?.abort()}
              aria-description="이미 요청한 작업은 계속될 수 있어요.">
              <CircleStop size={19} aria-hidden="true"/>진행 확인 중지
            </button>
          </div>
        : retryPlan
          ? <button className="dcs-primary" onClick={() => void recover(pending.current!.body.requestId)}>기존 결과 확인 · 추가 차감 없음</button>
          : checking
            ? <button className="dcs-primary" disabled>AI 연결 확인 중</button>
            : !ai.available || !ai.credits
              ? <><p role="status" className="dcs-small">AI 기획에 연결되지 않았어요. 입력은 유지됩니다.</p>
                  <button className="dcs-primary" onClick={() => void refresh()}>AI 다시 연결</button></>
              : <>{!stopped && <button className={'dcs-primary'+(issue?' dcs-retry':'')} disabled={!ready || adding || missingModel}
                  onClick={() => void generateWithAi(false)}>{v3 && !base ? 'AI로 완성하기'
                    : missingModel && (newOnly || v3) ? '새 화보 생성 연결 필요'
                    : issue ? `${shotAction(issue,chosenCount)} · ${total}크레딧`
                    : `${draft?'문구와 배치만 다시 만들기':prefix?'총 '+chosenCount+'장으로 완성하기':interrupted?'남은 '+(chosenCount-saved)+'장 이어서 만들기':'AI로 완성하기'} · ${total}크레딧`}</button>}
                {stopped && interrupted && <button type="button" className="dcs-primary" disabled={!!busy}
                  onClick={()=>void prepareContinuation(interrupted)}>남은 {chosenCount-saved}장 다시 기획하기</button>}
                {canFinishSaved && planCost!==null && <button type="button" disabled={!ready || adding}
                  className="dcs-primary dcs-finish-saved" onClick={()=>void generateWithAi(false,true)}>
                  이 {saved}장으로 완성하기 · {planCost}크레딧
                </button>}
                {stopped && !canFinishSaved ? null : ai.unlimited && total === 0
                  ? <p className="dcs-small">관리자 테스트 · 크레딧 차감 없음</p>
                  : draft ? <p className="dcs-small">사진을 다시 만들지 않아요. 기획이 완성되면 {planCost}크레딧이 차감돼요.</p>
                  : withScenes && <p className="dcs-small">기획 {planCost} + 새 사진 한 장당 {scene.credits}크레딧<br/>{saved > 0 && !issue && `완성한 ${saved}장은 다시 써요. `}{directed && '검수 탈락 시 추가 차감 없이 구도를 바꿔요. '}이미 받은 사진은 기획 실패 시에도 차감돼요.</p>}
              </>}
      {issue && interrupted && writing===undefined && <button type="button" className="dcs-primary dcs-checkpoint"
        aria-label={'이 '+saved+'장으로 초안 열기 · 추가 차감 없음'} onClick={()=>previewInterrupted(interrupted)}>
        초안 열기 · 추가 차감 없음
      </button>}
      {stopped && !saved && writing===undefined && <button type="button" className="dcs-primary" onClick={()=>{
        fileInput.current?.closest('.dcs-drop')?.scrollIntoView({block:'center'});
      }}>원본 사진 확인하기</button>}
      {!ready && writing === undefined && <p className="dcs-small">{!base ? '글자 없는 상품 사진을 한 장 이상 넣어 주세요.'
        : v3 ? '이름을 입력하거나 ‘AI로 짓기’를 선택해 주세요.' : '상품/서비스명을 적어 주세요.'}</p>}
    </footer>
    {claims && <AdClaimsSheet claims={claims} credits={acceptedConsentKey ? planCost : total} onClose={() => { const first = claims.find(c => ['상품명', '상세설명', '추가요청'].includes(c.where)); setClaims(undefined); if (first) focusField(first.where, first.phrase); }} onProceed={() => void generateWithAi(true,!!acceptedConsentKey)}/>}
  </section>;
}

/** 원페이지 광고와 같은 모양의 접이식 입력 가이드. 예시는 가상 상품이며 입력칸에 자동으로 들어가지 않는다. */
function DetailInputGuide() {
  return <details className="input-example-guide" data-guide="detail-page">
    <summary>더 좋은 결과를 위한 예시 가이드</summary>
    <div className="input-example-content">
      <p><strong>이렇게 적으면 AI가 더 잘 써요</strong></p>
      <ul className="dcs-guide-list">
        <li>상품의 <b>장점 몇 가지</b>만 적어 주세요. AI가 사진과 어울리는 제목과 설명을 만들어요.</li>
        <li>용량·구성·가격처럼 <b>확인된 사실을 구체적으로</b> 적어 주세요. 적지 않은 숫자나 혜택은 AI가 만들지 않아요.</li>
        <li><b>누가, 언제</b> 쓰면 좋은지 적으면 첫 화면 문구가 살아나요(예: 출근길, 운전할 때).</li>
        <li>지역·금액 조건이 있는 배송 안내는 완성 후 <b>구매 안내</b>에 직접 적어 주세요.</li>
        <li><b>추가요청</b>에는 원하는 분위기(깔끔·고급·활기)와 꼭 넣을 혜택(무료배송·당일 출발)을 적어 주세요.</li>
        <li>사진은 <b>상품 전체 사진을 먼저</b>, 그다음 특징이 보이는 사진을 올려 주세요. 구역마다 맞는 사진이 들어가요.</li>
        <li>용량·성분·구성처럼 정보는 <b>‘이름: 내용’</b>으로 적으면 상품 정보 표에 들어가요(예: 주요 성분: 히알루론산, 판테놀).</li>
        <li><b>상품 사진만으로 시작</b>할 수 있어요. 상세페이지 캡처는 선택 사항이에요.</li>
      </ul>
      <p><strong>텀블러 예시 · 가상 상품</strong></p>
      <p><strong>상품/서비스명</strong></p>
      <blockquote>스테인리스 보온 텀블러 500ml</blockquote>
      <p><strong>상세설명</strong></p>
      <blockquote className="dcs-guide-pre">{'이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요.\n원터치 뚜껑이라 운전할 때도 한 손으로 열 수 있어요.\n추천 상황: 출근길, 캠핑, 사무실\n세척솔을 함께 드려요.\n가격은 29,800원이에요.'}</blockquote>
      <p><strong>추가요청</strong></p>
      <blockquote>고급스러운 분위기로 만들어 주세요. 무료배송과 당일 출발을 구매 안내에 넣어 주세요.</blockquote>
      <p>만든 뒤에는 고칠 곳을 눌러 글자를 바꾸거나 구역을 뺄 수 있어요.</p>
      <p className="input-example-note">가상 예시입니다. 입력칸에 자동으로 추가되지 않아요. 적지 않은 가격·혜택·성능은 만들지 않으니, 실제 상품에 맞는 사실만 적어 주세요.</p>
    </div>
  </details>;
}

/** 미리보기: 저장될 이미지와 같은 정지 화면. 화면 폭에 맞춰 줄여 보여 주고, 누른 구역을 알려 준다. */
function PreviewHeader({busy,projects,back}:{busy:boolean;projects:boolean;back:()=>void}) {
  const [help,setHelp]=useState(false);
  return <>
    <header className="dcs-bar">
      <button disabled={busy} className="dcs-back" onClick={back} aria-label={projects?'내 프로젝트로 돌아가기':'입력으로 돌아가기'}><ArrowLeft size={21}/></button>
      <h1>미리보기</h1>
      <button type="button" className="dcs-back" aria-label="편집 안내" aria-expanded={help} onClick={()=>setHelp(!help)}>
        {help?<X size={21}/>:<CircleHelp size={20}/>}
      </button>
    </header>
    {help && <p className="dcs-help">정지 이미지에서 고칠 부분을 누르세요. 문구 수정과 저장은 무료예요. 사진 정밀편집 비용은 요청 전에 알려드려요.</p>}
  </>;
}

function PagePreview({page, fonts, selected, onPick}: {page: DetailPage; fonts?: RenderOptions['fonts']; selected?: string; onPick: (id: string) => void}) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(360), [height, setHeight] = useState(2000);
  const pick = useRef(onPick);
  pick.current = onPick;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, Math.min(560, Math.floor(el.clientWidth))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A saved page can render before the local typefaces arrive. Updating
  // srcDoc again would discard all images and the current editing target.
  const html=useMemo(()=>renderDetailPage(page,{mode:'static',hideEmpty:true,readable:true}),[page]);
  const typefaces=useMemo(()=>fonts?detailTypefaces(page,fonts):'',[page,fonts]);
  function applyFonts(doc:Document,css:string) {
    if(!css || !doc.getElementById('page') || doc.getElementById('preview-fonts'))return;
    const style=doc.createElement('style');
    style.id='preview-fonts';
    style.textContent=css;
    doc.head.appendChild(style);
    measurePage(doc);
    void doc.fonts?.ready.then(()=>measurePage(doc));
  }
  function measurePage(doc:Document) {
    if(frame.current?.contentDocument===doc)setHeight(doc.getElementById('page')?.offsetHeight || doc.body.scrollHeight);
  }
  useLayoutEffect(()=>{
    const doc=frame.current?.contentDocument;
    if(doc)applyFonts(doc,typefaces);
  },[typefaces]);
  const scale = width / PAGE_W;
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    doc?.querySelectorAll('section[data-section]').forEach(el => (el as HTMLElement).style.outline = el.getAttribute('data-section')?.replace(/^\d+-/, '') === selected ? '6px solid #ff7a1a' : '');
  }, [selected, html]);
  function loaded() {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    // 누를 수 있다는 표시: 구역마다 오른쪽 위에 작은 '고치기' 표시(미리보기에만, 저장 이미지에는 없음)
    const hint = doc.createElement('style');
    hint.textContent = 'section[data-section]{cursor:pointer}section[data-section]::after{content:"✎ 고치기";position:absolute;top:18px;right:18px;z-index:60;padding:10px 20px;border-radius:999px;background:rgba(255,255,255,.94);color:#111;font:800 30px/1 P,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.18)}';
    hint.textContent += '.cta-bar{display:none!important}section[data-section]::after{font-size:24px;top:9px;padding:7px 14px}';
    doc.head.appendChild(hint);
    applyFonts(doc,typefaces);
    const measure=()=>measurePage(doc);
    measure();
    Array.from(doc.images).forEach(img => img.addEventListener('load', measure));
    doc.addEventListener('click', e => {
      const section = (e.target as Element | null)?.closest?.('section[data-section]');
      const id = section?.getAttribute('data-section')?.replace(/^\d+-/, '');
      if (id) pick.current(id);
    });
  }
  return <div className="dcs-frame dcs-page-frame" ref={box} style={{height: Math.ceil(height * scale)}}>
    <iframe ref={frame} title="상세페이지 미리보기" sandbox="allow-same-origin" srcDoc={html} onLoad={loaded}
      style={{width: PAGE_W, height, transform: `scale(${scale})`, transformOrigin: '0 0'}}/>
  </div>;
}

const plain = (v: string) => v.replace(/\[\[|\]\]|\*\*/g, '');

/** 구역 하나 고치기: 글자 칸, 가격·배송(구매 안내), 상품 정보, 구역 빼기. */
function SectionSheet({page, block, onClose, onDone}: {page: DetailPage; block: Block; onClose: () => void; onDone: (fn: (p: DetailPage) => DetailPage) => void}) {
  const boxes = pictureFields(block);
  const [images, setImages] = useState(boxes.map(f => f.image));
  const fields = textFields(block).map(f => ({...f, shown: plain(f.value)}));
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.key, f.shown])));
  const offer = page.product.offer;
  const [price, setPrice] = useState(offer.price != null ? offer.price.toLocaleString('ko-KR') : '');
  const [delivery, setDelivery] = useState(offer.delivery ?? '');
  const [facts, setFacts] = useState(() => page.product.facts.map(f => ({...f})));
  const [guide,setGuide]=useState(block.type==='spec' ? block.sizeGuide : undefined);
  const isBuy = block.type === 'buy', isSpec = (block.type === 'spec' && !guide) || (isBuy && (block as {facts?: boolean}).facts);
  const [layout,setLayout]=useState<PhotoLayout>(block.photoLayout??'auto');
  const [focus,setFocus]=useState(block.detailFocus);
  const [edits,setEdits]=useState<Record<number,PhotoEdit>>(block.photoEdits??{});
  const arrange=page.campaign?.editorial && page.campaign.frames && (block.type==='features'||block.type==='empathy');
  function done(accepted=edits) {
    onDone(p => {
      // 고치지 않은 칸은 강조 표시([[ ]], ** **)를 그대로 둔다.
      const changed = Object.fromEntries(fields.filter(f => values[f.key] !== f.shown).map(f => [f.key, values[f.key]]));
      const nextBlock=replacePictures(applyFields(block,changed),images,p);
      const keep:Record<number,PhotoEdit>={};
      pictureFields(nextBlock).forEach(({image},i)=>{
        if(accepted[i]?.image===image)keep[i]=accepted[i];
      });
      if(Object.keys(keep).length)nextBlock.photoEdits=keep;
      else delete nextBlock.photoEdits;
      if(arrange)nextBlock.photoLayout=layout;
      if(focus)nextBlock.detailFocus=focus;
      let next:DetailPage={...p,blocks:p.blocks.map(b=>b.id===block.id?nextBlock:b)};
      if (guide) next={...next,blocks:next.blocks.map(b=>b.id===block.id && b.type==='spec'?{...b,sizeGuide:validGuide(guide)}:b)};
      if (isBuy) {
        // 숫자가 없는 가격(예: '문의')은 0원으로 바꾸지 않고 이전 값을 둔다. 배지는 배송·혜택을 고쳤을 때만 바꾼다.
        const digits = price.replace(/[^0-9]/g, '');
        const nextPrice = !price.trim() ? null : digits ? Number(digits) : offer.price;
        const changedDelivery = delivery.trim() !== (offer.delivery ?? '');
        next = {...next, product: {...next.product, offer: {...next.product.offer, price: nextPrice, delivery: delivery.trim() || null, badge: changedDelivery ? delivery.trim() || null : offer.badge}}};
      }
      if (isSpec) {
        const values = facts.filter(f => f.label.trim()).map(f => ({...f, value: f.value?.trim() || null}));
        const evidence = (fs: typeof values) => fs.filter(f => f.value).map(f => f.label + ': ' + f.value).join('\n');
        const removed = supportsSplitScreen(evidence(next.product.facts)) && !supportsSplitScreen(evidence(values));
        const denied = /\bPBP\b/i.test(evidence(values)) && !supportsSplitScreen(evidence(values));
        if(block.type==='spec' && block.keys){
          const added=values.filter(f=>!p.product.facts.some(v=>v.key===f.key));
          next={...next,blocks:next.blocks.map(b=>b.type==='spec' && b.id===block.id?
            {...b,keys:[...(b.keys??[]).filter(k=>values.some(f=>f.key===k)),...added.map(f=>f.key)]}:b)};
        }
        next = {...next, product: {...next.product, facts: values}, blocks: removed || denied
          ? next.blocks.filter(b => b.type !== 'demo' || b.illustration !== 'pbp') : next.blocks};
      }
      return next;
    });
  }
  return <div className="dcs-sheet-wrap" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="dcs-sheet" role="dialog" aria-label={`${block.id==='beauty-results'?'수치':blockLabel(block)} 고치기`}>
      <div className="dcs-sheet-head"><b>{blockLabel(block)} 고치기</b><button className="dcs-x" aria-label="닫기" onClick={onClose}><X size={20}/></button></div>
      {boxes.map((_,i)=>{
        const photo=page.images.find(im=>im.id===images[i] && !im.text);
        if(!photo?.src || guide)return null;
        const edited=edits[i]?.image===photo.id ? editedPhoto({...block,photoEdits:edits},i,photo.id) : undefined;
        return <DetailPhotoAction key={i+'-'+photo.id} photo={photo} page={page} number={boxes.length>1?i+1:undefined}
          caption={values['items.'+i+'.title']??values.title??''} edited={edited}
          onApply={src=>done({...edits,[i]:{image:photo.id,src}})}
          onSelect={src=>setEdits(current=>({...current,[i]:{image:photo.id,src}}))}
          onReset={()=>setEdits(current=>{const next={...current};delete next[i];return next;})}/>;
      })}
      {arrange && layout==='auto' && focus && focus.image===images[0] && !edits[0] &&
        <div>{(['x','y'] as const).map(axis=><label className="dcs-field" key={axis}>확대 위치 {axis==='x'?'좌우':'위아래'}
          <input type="range" min="0" max="100" value={focus[axis]} onChange={e=>setFocus({...focus,[axis]:Number(e.currentTarget.value)})}/>
        </label>)}</div>}
      {arrange && <label className="dcs-field">사진 배치
        <select value={layout} onChange={e=>setLayout(e.target.value as PhotoLayout)}>
          <option value="auto">장면에 맞게</option><option value="full">전체 너비</option>
          <option value="left">사진 왼쪽</option><option value="right">사진 오른쪽</option><option value="inset">여백 강조</option>
        </select>
      </label>}
      {boxes.length > 0 && page.images.length > 1 && <details className="dcs-pictures">
        <summary>사진 바꾸기</summary>
        {boxes.map((field,i) => <div key={i}>
          {boxes.length > 1 && <b>사진 {i+1}</b>}
          <div className="dcs-piclist">{page.images.map((im,j) => !im.text && (!field.originalOnly || im.role !== 'scene') &&
            <button key={im.id} aria-label={`사진 ${i+1}에 이미지 ${j+1} 사용`} aria-pressed={im.id === images[i]}
              onClick={() => setImages(xs => xs.map((x, k) => i === k ? im.id : x))}>
              <img src={im.src} alt={im.alt}/><span>{im.role === 'scene' ? '연출' : '원본'} {j+1}</span>
            </button>)}</div>
        </div>)}
      </details>}
      {fields.map(f => <label className="dcs-field" key={f.key}>{f.label}
        <textarea rows={Math.max(1, Math.min(4, f.value.split('\n').length))} value={values[f.key] ?? ''} onChange={e => setValues(v => ({...v, [f.key]: e.target.value}))}/>
      </label>)}
      {isBuy && <>
        <label className="dcs-field">가격 <em>선택</em><input value={price} inputMode="numeric" maxLength={14} onChange={e => setPrice(e.target.value)} placeholder="예: 29,800"/></label>
        <label className="dcs-field">배송·혜택 <em>선택 · 실제 혜택만</em><input value={delivery} maxLength={40} onChange={e => setDelivery(e.target.value)} placeholder="예: 무료배송"/></label>
      </>}
      {guide && <div className="dcs-guide">
        <p>원본과 대조해 열 이름과 각 칸의 값을 확인해 주세요.</p>
        <div className="dcs-guide-scroll"><table>
          <thead><tr>{guide.columns.map((col,i)=><th key={i}>
            <input aria-label={`열 이름 ${i+1}`} value={col} maxLength={26} onChange={e=>setGuide({...guide,columns:guide.columns.map((v,j)=>i===j?e.target.value:v)})}/>
          </th>)}<th/></tr></thead>
          <tbody>{guide.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>
            <input aria-label={`${i+1}행 ${guide.columns[j]}`} maxLength={18} value={cell} onChange={e=>setGuide({...guide,rows:guide.rows.map((r,k)=>k===i?r.map((v,l)=>l===j?e.target.value:v):r)})}/>
          </td>)}<td><button disabled={guide.rows.length<=1} aria-label={`${i+1}행 삭제`} onClick={()=>setGuide({...guide,rows:guide.rows.filter((_,k)=>k!==i)})}><X size={16}/></button></td></tr>)}</tbody>
        </table></div>
        {guide.rows.length<32 && <button className="dcs-link" onClick={()=>setGuide({...guide,rows:[...guide.rows,guide.columns.map(()=>'')]})}>+ 사이즈 추가</button>}
        {!validGuide(guide) && <p className="dcs-error" role="alert">빈칸이나 중복된 열 이름, 잘못된 사이즈 값을 확인해 주세요.</p>}
      </div>}
      {isSpec && <div className="dcs-field">상품 정보 <em>확인된 사실만</em>
        {facts.map((f, i) => block.type==='spec' && block.keys && !block.keys.includes(f.key) && page.product.facts.some(v=>v.key===f.key) ? null : <div className="dcs-item" key={f.key}>
          <input value={f.label} maxLength={20} aria-label={`정보 ${i + 1} 이름`} onChange={e => setFacts(fs => fs.map((x, j) => (j === i ? {...x, label: e.target.value} : x)))}/>
          <input value={f.value ?? ''} maxLength={page.beautyStyle ? 1500 : 120} aria-label={`정보 ${i + 1} 내용`} onChange={e => setFacts(fs => fs.map((x, j) => (j === i ? {...x, value: e.target.value} : x)))}/>
          <button aria-label={`정보 ${i + 1} 빼기`} onClick={() => setFacts(fs => fs.filter((_, j) => j !== i))}><X size={14}/></button>
        </div>)}
        {facts.length < (page.beautyStyle ? 40 : 12) && <button className="dcs-link" onClick={() => setFacts(fs => [...fs, {key: 'f' + crypto.randomUUID().slice(0, 6), label: '', value: '', source: '판매자 입력'}])}>+ 정보 추가</button>}
      </div>}
      <button className="dcs-primary" disabled={!!guide && !validGuide(guide)} onClick={()=>done()}>완료</button>
      {removable(block) && <button className="dcs-link danger" onClick={() => onDone(p => removeBlock(p, block.id))}>이 구역 빼기</button>}
    </div>
  </div>;
}

/** 캡처 사진 자르기. 위·아래·왼쪽·오른쪽을 밀어 상품이 보이는 부분만 남긴다. */
function CropSheet({photo, onClose, onKeep, onCrop}: {photo: CardPhoto; onClose: () => void; onKeep: () => void; onCrop: (box: {top: number; bottom: number; left: number; right: number}) => Promise<void>}) {
  const [box, setBox] = useState({top: 0, bottom: 0, left: 0, right: 0});
  const [busy, setBusy] = useState(false);
  const sides = [['top', '위'], ['bottom', '아래'], ['left', '왼쪽'], ['right', '오른쪽']] as const;
  const max = (k: keyof typeof box) => 90 - (k === 'top' ? box.bottom : k === 'bottom' ? box.top : k === 'left' ? box.right : box.left);
  return <div className="dcs-sheet-wrap" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="dcs-sheet" role="dialog" aria-label="사진 잘라 쓰기">
      <div className="dcs-sheet-head"><b>사진 잘라 쓰기</b><button className="dcs-x" aria-label="닫기" onClick={onClose}><X size={20}/></button></div>
      <p className="dcs-small">글자와 쇼핑몰 버튼을 빼고 상품이 보이는 부분만 남기세요. 사진은 자르기만 하고 다시 그리지 않아요.</p>
      <div className="dcs-crop"><div><img src={photo.src} alt="자를 사진"/><span style={{top: `${box.top}%`, bottom: `${box.bottom}%`, left: `${box.left}%`, right: `${box.right}%`}}/></div></div>
      <div className="dcs-crop-sliders">
        {sides.map(([k, label]) => <label key={k}>{label}<input type="range" min={0} max={max(k)} value={box[k]} onChange={e => setBox(b => ({...b, [k]: Number(e.target.value)}))} aria-label={`${label} 자르기`}/></label>)}
      </div>
      <button className="dcs-primary" disabled={busy || (!box.top && !box.bottom && !box.left && !box.right)} onClick={() => { setBusy(true); void onCrop(box).finally(() => setBusy(false)); }}>{busy ? '자르는 중' : '이 부분만 쓰기'}</button>
      <button className="dcs-link" onClick={onKeep}>자르지 않고 그대로 쓰기</button>
    </div>
  </div>;
}


/** 광고 표현 알림: 문제 될 수 있는 문구·위치·이유를 보여 주고, 고칠지 그대로 진행할지 고르게 한다. */
function AdClaimsSheet({claims, credits, onClose, onProceed}: {claims: AdClaimNotice[]; credits: number | null; onClose: () => void; onProceed: () => void}) {
  return <div className="dcs-sheet-wrap" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="dcs-sheet dcs-claims" role="dialog" aria-label="광고 표현 확인">
      <div className="dcs-sheet-head"><b>광고법에 걸릴 수 있는 표현이 있어요</b><button className="dcs-x" aria-label="닫기" onClick={onClose}><X size={20}/></button></div>
      <p className="dcs-claims-lead">쇼핑몰 심사에서 반려되거나 광고 규정에 걸릴 수 있어요. 고친 뒤 만들기를 권해요.</p>
      <ul>
        {claims.map((c, i) => <li key={i}>
          <b>“{c.phrase}”</b><small>{c.where}</small>
          <span>{c.plain ?? c.why}</span>
          {c.tip && <em>{c.tip}</em>}
        </li>)}
      </ul>
      <button className="dcs-primary" onClick={onClose}>돌아가서 문구 고치기</button>
      <p className="dcs-claims-warn">그대로 진행하면 이 표현을 빼지 않고 상세페이지에 넣어요. 광고 표현으로 생기는 책임은 판매자에게 있어요.{credits ? ` 진행 시 ${credits}크레딧` : ''}</p>
      <button className="dcs-secondary" onClick={onProceed}>무시하고 진행하기</button>
    </div>
  </div>;
}
