import {useEffect, useRef, useState} from 'react';
import {Clapperboard, Download} from 'lucide-react';
import {apiRequest} from './generation-client';
import {exportBatch, hasNativeExport} from './batch-export';
import {canExportVideo, oldAppVideoNotice} from './native-video-export';
import {storageNamespace} from './beta-session';
import {videoDraft} from './VideoDurationEditor';
import {promptBrief} from './video-prompt';
import {requestAiVideo} from './video-ai-client';
import {feedMotionSeconds} from './video-duration';
import {photoJpeg} from './motion-ad-create';
import {filmShots, type SectionFilm, matchMotionRecipe, motionGroups, motionRecipe, motionRecipes, recipeShots, type MotionRecipe} from './motion-recipes';
import type {StudioSection} from './detail-studio/client';

// 섹션 장면을 8초 세로 영상(9:16)으로 만든다. 기존 원페이지 모션과 같은 영상 주문·과금 경로를 쓴다.
// 완성된 섹션 디자인과 장면 설명을 참고로 실제로 움직이는 광고 컷을 촬영한다(글자는 넣지 않음).

type Access = {feedMotionVideo?: {available: boolean; credits?: number}; wallet?: {unlimited?: boolean; credits?: {available: number}}};
const key = (image: string) => 'aiadcast.detail-studio.motion.' + storageNamespace() + '.' + image.length + '.' + image.slice(-48);

/** 결제한 뒤 아직 받지 못한 이 섹션의 영상이 있는지. 다시 만들던 중에 나갔어도 추가 결제 없이 받을 수 있게 한다. */
export function motionWaiting(image: string, motion?: Blob): boolean {
  const id = localStorage.getItem(key(image));
  return !!id && (!motion || (localStorage.getItem(key(image) + '.received') ?? id) !== id);
}

/** 섹션 문구보다 상품명을 먼저 보고 어울리는 움직임을 고른다. 원페이지 모션과 같은 목록이다. */
export function sectionRecipe(section: StudioSection, productName: string): MotionRecipe {
  return matchMotionRecipe(productName, [section.copy.headline, section.copy.sub, section.title].join(' ')) ?? motionRecipe('hero-light')!;
}
export function motionShots(section: StudioSection, recipe: MotionRecipe): [string, string, string] {
  return recipeShots(recipe, `Keep the setting, light and mood of the first reference (the ${section.kind} scene of a product page). Later references show the real product.`);
}
/** 이 섹션에 어울리는 장면을 AI가 정한다. 무료이며, 정하지 못하면 상품에 맞는 기본 움직임을 쓴다. */
async function planFilm(image: string, photos: string[], section: StudioSection, product: string, signal: AbortSignal): Promise<SectionFilm | undefined> {
  try {
    const requestId = 'mpr' + crypto.randomUUID().replaceAll('-', '');
    const {proposal: p} = await apiRequest<{proposal?: Partial<SectionFilm>}>('/api/motion-ads/proposals', {mode: 'section-film', requestId, language: 'ko', product: productTitle(product), headline: section.copy.headline.replace(/\s+/g, ' ').slice(0, 200),
      image: await photoJpeg(image, 1024, 880_000), photos: await Promise.all(photos.slice(0, 2).map(src => photoJpeg(src, 768, 390_000)))}, AbortSignal.any([signal, AbortSignal.timeout(70_000)]));
    return p?.film && p.summary && p.suitable !== false ? {film: p.film, still: p.still ?? '', end: p.end ?? '', summary: p.summary, suitable: true} : undefined;
  } catch (e) { if (signal.aborted) throw e; return undefined; }
}
const productTitle = (name: string) => name.replace(/\s+/g, ' ').slice(0, 120);
const notOrdered = new Set(['VIDEO_TRIAL_UNAVAILABLE', 'VIDEO_PRICE_CHANGED', 'NO_TEST_CREDITS', 'BUDGET_UNAVAILABLE', 'VIDEO_PROVIDER_AUTH', 'VIDEO_REFERENCE_FORMAT', 'VIDEO_REFERENCE_SIZE', 'VIDEO_PROMPT_REQUIRED']);
const motionKinds = ['texture', 'lifestyle', 'how-to', 'technology', 'key-benefit', 'ingredients'];
/** 움직임이 효과적인 섹션 2곳: 첫 화면과, 상품이 나오는 장면 섹션 하나. 표·후기·안내처럼 읽는 섹션은 권하지 않는다. */
export function recommendedMotions(sections: StudioSection[]): number[] {
  const hero = sections.findIndex(s => s.kind === 'hero');
  const scene = motionKinds.map(kind => sections.findIndex((s, i) => i !== hero && s.showProduct && s.kind === kind)).find(i => i >= 0);
  return [hero, scene ?? -1].filter(i => i >= 0);
}

/** 만든 영상은 상세페이지 프로젝트에 함께 보관한다(onVideo). 저장된 영상이 있으면 섹션 바로 아래에서 재생한다. */
export function DetailStudioMotion({image, section, productName, photos = [], recommended = false, motion, onVideo, onRemove}: {image: string; section: StudioSection; productName: string;
  photos?: string[]; recommended?: boolean;
  motion?: Blob; onVideo: (video: Blob) => void; onRemove: () => void}) {
  const [state, setState] = useState<'idle' | 'checking' | 'running' | 'done' | 'failed'>('idle');
  const [video, setVideo] = useState<string>();
  const [message, setMessage] = useState('');
  const [style, setStyle] = useState('auto');
  const [quote, setQuote] = useState<{credits: number; balance?: number}>();
  const auto = sectionRecipe(section, productName);
  // undefined = 아직 정하는 중, null = 정하지 못해 기본 움직임을 쓴다.
  const [film, setFilm] = useState<{image: string; plan: SectionFilm | null}>();
  const plan = film?.image === image ? film.plan : undefined;
  const abort = useRef<AbortController>(undefined);
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key(image)) : null;
  const waiting = motionWaiting(image, motion);
  const ordering = useRef(false), planning = useRef('');

  useEffect(() => {
    const url = motion ? URL.createObjectURL(motion) : undefined;
    setVideo(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [motion]);
  useEffect(() => () => abort.current?.abort(), []);

  // 크레딧을 쓰기 전에 가격과 잔액을 새로 읽어 보여 준다.
  async function prepare() {
    if (!canExportVideo()) { setMessage(oldAppVideoNotice.ko); return; }
    const ctl = new AbortController(); abort.current = ctl;
    setState('checking'); setMessage('');
    try {
      const status = await apiRequest<Access>('/api/status', undefined, ctl.signal);
      const credits = status.wallet?.unlimited ? 0 : status.feedMotionVideo?.credits;
      if (!status.feedMotionVideo?.available || credits === undefined) throw Error('VIDEO_TRIAL_UNAVAILABLE');
      setQuote({credits, balance: status.wallet?.unlimited ? undefined : status.wallet?.credits?.available});
      setState('idle');
      if (plan === undefined && planning.current !== image) { planning.current = image; void planFilm(image, photos, section, productName, ctl.signal).then(found => { if (!ctl.signal.aborted) setFilm({image, plan: found ?? null}); }).catch(() => { planning.current = ''; }); }
    } catch (e) {
      if (ctl.signal.aborted) return;
      setState('failed');
      setMessage(e instanceof Error && e.message === 'VIDEO_TRIAL_UNAVAILABLE' ? '지금은 영상 만들기를 쓸 수 없어요.' : '연결을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    }
  }

  async function start(recover: boolean) {
    const credits = recover ? 0 : quote?.credits;
    if (credits === undefined || recover && !saved || ordering.current) return;
    ordering.current = true;
    const ctl = new AbortController(); abort.current = ctl;
    setQuote(undefined); setState('running'); setMessage('영상을 만들고 있어요 (2~4분). 이 화면을 켜 두세요.');
    const requestId = recover && saved ? saved : crypto.randomUUID();
    try {
      if (motion && !recover && saved && !waiting) localStorage.setItem(key(image) + '.received', saved);
      localStorage.setItem(key(image), requestId);
      const sources = [image, ...photos.slice(0, 2)].map((media, i) => ({name: i ? `product-${i}.jpg` : 'section.jpg', kind: 'image' as const, media}));
      const base = {...videoDraft(sources, {kind: 'product', style: 'product', title: productName.slice(0, 80), description: section.copy.headline.replace(/\n/g, ' ').slice(0, 200), emphasis: '', contact: ''}),
        ratio: '9:16' as const, aiMusic: false, aiVoice: false};
      const draft = {...base, review: {briefKey: JSON.stringify(promptBrief(base, feedMotionSeconds)), sources, shots: style === 'auto' && plan ? filmShots(plan, 'The product, place, light and people are those of the first reference; later references show the real product.') : motionShots(section, motionRecipe(style) ?? auto),
        captions: ['', '', ''] as [string, string, string], showCaptions: false, music: false, voice: false, musicMood: '', narration: '', contact: ''}};
      const blob = await requestAiVideo(draft, feedMotionSeconds, ctl.signal, () => undefined, [], credits, undefined, requestId, recover, 'feed-motion');
      onVideo(blob); localStorage.setItem(key(image) + '.received', requestId); setState('done'); setMessage('');
    } catch (e) {
      if (ctl.signal.aborted) return;
      const code = e instanceof Error ? e.message : '';
      // 주문 전에 거절된 요청은 받을 영상이 없으므로 이전 상태로 되돌린다.
      if (!recover && notOrdered.has(code)) { if (saved) localStorage.setItem(key(image), saved); else localStorage.removeItem(key(image)); }
      setState('failed');
      setMessage(code === 'VIDEO_WAIT' ? '아직 만드는 중이에요. 잠시 뒤 다시 받아 주세요. 받을 때는 크레딧을 쓰지 않아요.' :
        code === 'VIDEO_SUBMISSION_UNCERTAIN' || code === 'VIDEO_DOWNLOAD_FAILED' ? '영상이 만들어졌는지 확인하지 못했어요. 잠시 뒤 다시 받아 주세요. 받을 때는 크레딧을 쓰지 않아요.' :
        code === 'VIDEO_PRICE_CHANGED' ? '가격이 바뀌었어요. 다시 눌러 확인해 주세요.' :
        code === 'NO_TEST_CREDITS' ? '크레딧이 부족해요.' : code === 'VIDEO_TRIAL_UNAVAILABLE' ? '지금은 영상 만들기를 쓸 수 없어요.' : '영상을 만들지 못했어요. 실패한 영상은 차감되지 않아요.');
    } finally {
      ordering.current = false;
    }
  }

  async function save() {
    if (!motion) return;
    const file = new File([motion], 'aiadcast-' + crypto.randomUUID().slice(0, 8) + '-01.mp4', {type: 'video/mp4'});
    await exportBatch([file], 'save', new AbortController().signal).catch(() => setMessage('저장하지 못했어요.'));
  }

  const short = quote?.balance !== undefined && quote.balance < quote.credits;
  const panel = quote && <div className="dst-motion-ask" role="group" aria-label={section.title + ' 영상 만들기 확인'}>
    <label>움직임
      <select value={style} onChange={e => setStyle(e.target.value)}>
        <option value="auto">{plan === undefined ? 'AI가 장면을 고르는 중…' : 'AI 추천 · ' + (plan?.summary ?? auto.ko)}</option>
        {motionGroups.map(([group, ko]) => <optgroup key={group} label={ko}>{motionRecipes.filter(m => m.group === group).map(m => <option key={m.id} value={m.id}>{m.ko}</option>)}</optgroup>)}
      </select>
    </label>
    <p>8초 영상 · <strong>{quote.credits}크레딧</strong>{quote.balance !== undefined ? ` (지금 ${quote.balance}크레딧 있어요)` : ''}. 만들지 못하면 차감되지 않아요.</p>
    <p>영상에는 글자 없이 상품만 나와요.</p>
    {style === 'auto' && plan && <p>{plan.summary}</p>}
    {short && <p role="alert">크레딧이 부족해요. <a href="#checkout">충전하기</a></p>}
    <button type="button" onClick={() => setQuote(undefined)}>취소</button>
    <button type="button" className="dst-motion-go" disabled={short || style === 'auto' && plan === undefined} onClick={() => void start(false)}>영상 만들기</button>
  </div>;

  if (video) return <div className="dst-motion">
    <video src={video} autoPlay loop muted playsInline controls aria-label={section.title + ' 모션'}/>
    <p className="dst-motion-note">이 영상은 상세페이지에서 이 섹션 바로 아래에 들어가요.</p>
    {canExportVideo()
      ? <button type="button" onClick={() => void save()}><Download size={16}/>{hasNativeExport() ? '영상만 저장' : '영상만 받기'}</button>
      : <p className="dst-motion-note">이 앱 버전은 영상을 사진첩에 저장하지 못해요. 앱을 업데이트하면 저장할 수 있어요.</p>}
    <button type="button" disabled={state === 'running'} onClick={onRemove}>상세페이지에서 빼기</button>
    {!quote && <button type="button" disabled={state === 'running' || state === 'checking'} onClick={() => void prepare()}>{state === 'running' ? '새 영상 만드는 중' : '다른 움직임으로'}</button>}
    {panel}
    {waiting && state !== 'running' && !quote && <button type="button" onClick={() => void start(true)}>새 영상 받기</button>}
    {message && <p className="dst-motion-note" role="status">{message}</p>}
  </div>;
  return <>
    <button type="button" disabled={state === 'running' || state === 'checking' || !!quote} onClick={() => void prepare()}><Clapperboard size={16}/>{state === 'running' ? '영상 만드는 중' : '영상으로'}</button>
    {recommended && state === 'idle' && !quote && !saved && <p className="dst-motion-note"><strong>모션 추천</strong> 이 섹션은 움직이면 눈에 잘 띄어요.</p>}
    {panel}
    {saved && state !== 'running' && !quote && <button type="button" onClick={() => void start(true)}>영상 다시 받기</button>}
    {message && <p className="dst-motion-note" role="status">{message}</p>}
  </>;
}
