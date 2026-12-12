import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AlertTriangle, ArrowLeft, Check, Crop, ImagePlus, Plus, Trash2, X} from 'lucide-react';
import {exportBatch, hasNativeExport} from './batch-export';
import {storageNamespace} from './beta-session';
import {CARD_H, CARD_W, copyUnits, draftCards, formatPrice, isListKind, listLimits, maxCards, maxPhotos, moodIds, moods, newCard, renderCards, unusedUnits, videoSeconds, type Card, type CardPage, type CardPhoto, type CopyUnit, type Mood} from './detail-page/cards.ts';
import {looksLikeCapture} from './detail-page/capture-check.ts';
import {exportCardImages, exportCardVideo, newBatchId} from './detail-page/card-export.ts';
import {videoMime} from './detail-page/export.ts';
import {planAvailability, type PlanAvailability} from './detail-page/ai-plan.ts';
import {applyCardCopy, applySpelling, buildCardRequest, cardAiErrorText, runCardAi} from './detail-page/card-ai.ts';
import {listCards, loadCards, removeCards, saveCards, type CardSummary} from './detail-page/card-store.ts';
import './create-campaign.css';
import './detail-card-studio.css';

// 상세페이지 만들기: ① 사진·이름 → ② 자동 생성 미리보기(분위기 선택·글자 누르면 수정) → ③ 저장 버튼 하나.
// 사진은 다시 그리지 않고, 판매자가 넣지 않은 값은 만들지 않는다. 유료 요청은 없다.

const maxPhotoBytes = 20 * 1024 * 1024;

/** 사진을 1600px 안으로 줄이고, 테두리가 고른 단색 배경인지(카드 배경을 이어 붙이기 위해), 글자가 많은 캡처인지 본다. */
async function readPhoto(file: Blob, id = 'p' + crypto.randomUUID().slice(0, 8)): Promise<CardPhoto> {
  if (file.size > maxPhotoBytes) throw Error('PHOTO_TOO_LARGE');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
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
    const capture = looksLikeCapture(img, img.naturalWidth, img.naturalHeight);
    return {id, src: plain ? trimBackground(c, mean, file.type) ?? src : src, bg, plain, ...(capture ? {capture} : {})};
  } finally { URL.revokeObjectURL(url); }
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

const kindLabel = (c: Card, i: number) => (c.kind === 'hero' ? '첫 화면' : c.kind === 'buy' ? '구매 안내' : isListKind(c.kind) ? listLimits[c.kind].label : `상세 ${i}`);
const unitText = (u: CopyUnit) => u.highlight ?? u.sub ?? '';
const sameUnit = (c: Card, u: CopyUnit) => (u.highlight ? c.highlight === u.highlight : !!u.sub && c.sub === u.sub);
const cardText = (c: Card) => isListKind(c.kind) ? (c.items ?? []).map(i => i.label.trim()).filter(Boolean).join(' · ') : [c.title && c.kind !== 'hero' && c.kind !== 'buy' ? c.title : '', c.highlight, c.kind === 'buy' ? c.price : ''].filter(Boolean).join(' ') || c.sub;
const needsPhoto = (photos: CardPhoto[]) => photos.filter(p => p.capture && !p.keep);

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

type SaveChoice = {images: boolean; video: boolean};

export function DetailCardStudio() {
  const [scope] = useState(storageNamespace);
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [photos, setPhotos] = useState<CardPhoto[]>([]);
  const [name, setName] = useState(''), [description, setDescription] = useState(''), [request, setRequest] = useState('');
  const [page, setPage] = useState<CardPage>();
  const [recent, setRecent] = useState<CardSummary[]>([]);
  const [editing, setEditing] = useState<Card>();
  const [saveOpen, setSaveOpen] = useState(false), [choice, setChoice] = useState<SaveChoice>({images: true, video: true});
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [ai, setAi] = useState<PlanAvailability>({available: false, credits: null, balance: null});
  const [writing, setWriting] = useState(false);
  const [cropping, setCropping] = useState<CardPhoto>();
  useEffect(() => { void planAvailability().then(setAi); }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (step === 'input') void listCards(scope).then(setRecent).catch(() => undefined); }, [scope, step]);

  const native = hasNativeExport();
  const canVideo = !!videoMime();

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = maxPhotos - photos.length;
    if (room <= 0) return setErr(`사진은 ${maxPhotos}장까지 올릴 수 있어요.`);
    setErr(''); setAdding(true);
    try {
      const read = await Promise.all(Array.from(files).slice(0, room).map(f => readPhoto(f)));
      setPhotos(p => [...p, ...read].slice(0, maxPhotos));
      if (files.length > room) setErr(`사진은 ${maxPhotos}장까지만 넣었어요.`);
    } catch (e) {
      setErr(e instanceof Error && e.message === 'PHOTO_TOO_LARGE' ? '사진 한 장은 20MB 이하로 올려 주세요.' : '사진을 읽지 못했어요. 다른 사진으로 해 주세요.');
    } finally { setAdding(false); if (fileInput.current) fileInput.current.value = ''; }
  }

  function persist(next: CardPage) {
    setPage(next);
    void saveCards(scope, next).catch(() => setErr('이 기기에 보관하지 못했어요. 저장 공간을 확인해 주세요.'));
  }
  const change = (fn: (p: CardPage) => CardPage) => page && persist({...fn(page), updatedAt: new Date().toISOString()});

  function generate() {
    if (!photos.length || !name.trim()) return;
    const id = page?.id ?? 'd' + crypto.randomUUID().slice(0, 12);
    const next = draftCards({name, description, request, photos}, id);
    if (page && !request.trim()) next.mood = page.mood;
    persist(next);
    setNotice(''); setErr(''); setStep('preview');
    window.scrollTo(0, 0);
  }

  async function generateWithAi() {
    if (!photos.length || !name.trim() || !ai.available || !ai.credits || writing) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setWriting(true); setErr(''); setNotice('');
    try {
      const id = page?.id ?? 'd' + crypto.randomUUID().slice(0, 12);
      const base = draftCards({name, description, request, photos}, id);
      const body = await buildCardRequest('dc' + crypto.randomUUID().replace(/-/g, ''), {name, description, request, photos});
      const {copy, charged} = await runCardAi(body, ai.credits, ctl.signal);
      persist(applyCardCopy(base, copy));
      setNotice(charged ? `AI가 문구를 썼어요 · ${ai.credits}크레딧 사용` : 'AI가 문구를 썼어요');
      setStep('preview');
      window.scrollTo(0, 0);
      void planAvailability().then(setAi);
    } catch (e) {
      if (!ctl.signal.aborted) setErr(cardAiErrorText(e instanceof Error ? e.message : ''));
    } finally {
      if (abort.current === ctl) abort.current = undefined;
      setWriting(false);
    }
  }

  async function open(id: string) {
    const p = await loadCards(scope, id).catch(() => undefined);
    if (!p) return setErr('저장한 상세페이지를 열지 못했어요.');
    setPage(p); setPhotos(p.photos); setName(p.name);
    setDescription(p.input?.description ?? ''); setRequest(p.input?.request ?? '');
    setStep('preview'); setErr(''); setNotice('');
    window.scrollTo(0, 0);
  }
  async function remove(id: string) {
    if (!confirm('이 상세페이지를 지울까요?')) return;
    await removeCards(scope, id).catch(() => undefined);
    setRecent(r => r.filter(x => x.id !== id));
  }
  function startNew() {
    setPage(undefined); setPhotos([]); setName(''); setDescription(''); setRequest(''); setErr(''); setNotice('');
  }

  async function saveFiles() {
    if (!page || busy || (!choice.images && !choice.video)) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setErr(''); setNotice('');
    const batch = newBatchId();
    try {
      let images: File[] = [], video: File | undefined;
      if (choice.images) {
        setBusy('이미지 만드는 중');
        images = await exportCardImages(page, batch, ctl.signal, (d, t) => setBusy(`이미지 만드는 중 ${d}/${t}`));
      }
      if (choice.video && canVideo) {
        setBusy('영상 만드는 중');
        video = await exportCardVideo(page, batch, ctl.signal, (d, t) => setBusy(d >= t ? '영상 마무리 중' : `영상 만드는 중 ${Math.round(d / t * 100)}%`));
      }
      setBusy('저장하는 중');
      if (native) {
        // 앱 저장은 한 번에 영상 하나만 받는다. 이미지 묶음과 영상을 따로 보낸다.
        if (images.length) await exportBatch(images, 'save', ctl.signal);
        if (video) await exportBatch([video], 'save', ctl.signal);
      } else {
        await exportBatch(video ? [...images, video] : images, 'save', ctl.signal, true);
      }
      const parts = [images.length ? `이미지 ${images.length}장` : '', video ? '영상 1개' : ''].filter(Boolean).join('과 ');
      setNotice(native ? `${parts}을 사진첩에 저장했어요.` : `${parts}을 압축 파일로 받았어요.`);
      setSaveOpen(false);
    } catch (e) {
      if (!ctl.signal.aborted) setErr(e instanceof Error && e.message === 'VIDEO_UNSUPPORTED'
        ? '이 브라우저는 영상 저장을 지원하지 않아요. 이미지만 저장해 주세요.'
        : '저장하지 못했어요. 다시 눌러 주세요.');
    } finally {
      if (abort.current === ctl) abort.current = undefined;
      setBusy('');
    }
  }

  if (step === 'preview' && page) {
    return <section className="dcs dcs-preview">
      <header className="dcs-bar">
        <button className="dcs-back" onClick={() => { setStep('input'); setSaveOpen(false); setEditing(undefined); }} aria-label="입력으로 돌아가기"><ArrowLeft size={20}/></button>
        <h1>미리보기</h1>
        <span/>
      </header>
      <div className="dcs-moods" role="radiogroup" aria-label="분위기">
        {moodIds.map(id => <button key={id} role="radio" aria-checked={page.mood === id} className={page.mood === id ? 'on' : ''} onClick={() => change(p => ({...p, mood: id as Mood}))}>{moods[id].label}</button>)}
      </div>
      <p className="dcs-tip">글자나 사진을 누르면 바로 고칠 수 있어요</p>
      {page.spelling?.map(f => <div className="dcs-spell" role="status" key={f.text}>
        <span>맞춤법 확인: <s>{f.text}</s> → <b>{f.suggestion}</b></span>
        <button onClick={() => change(p => ({...applySpelling(p, f), spelling: p.spelling?.filter(x => x !== f)}))}>고치기</button>
        <button className="ghost" onClick={() => change(p => ({...p, spelling: p.spelling?.filter(x => x !== f)}))}>그대로</button>
      </div>)}
      <CardPreview page={page} selected={editing?.id} onPick={id => { const c = page.cards.find(x => x.id === id); if (c) { setEditing({...c}); setSaveOpen(false); } }}/>
      <PairPanel page={page}
        onEdit={c => { setEditing({...c}); setSaveOpen(false); }}
        onPickUnit={(id, u) => change(p => ({...p, cards: p.cards.map(c => (c.id === id ? {...c, highlight: u?.highlight ?? '', sub: u?.sub ?? ''} : c))}))}
        onAddUnit={u => change(p => addCard(p, newCard('detail', nextPhoto(p), u)))}/>
      {page.cards.length < maxCards && <div className="dcs-add-row" aria-label="구역 추가">
        <span><Plus size={14}/> 구역 추가</span>
        {page.photos.length > 0 && <button onClick={() => change(p => addCard(p, newCard('detail', nextPhoto(p))))}>사진 구역</button>}
        {(['grid', 'checks', 'scenes'] as const).map(k => <button key={k} onClick={() => { const c = newCard(k); change(p => addCard(p, c)); setEditing(c); }}>{listLimits[k].label}</button>)}
      </div>}
      {notice && <p className="dcs-notice" role="status">{notice}</p>}
      {err && !saveOpen && <p className="dcs-error" role="alert">{err}</p>}
      <footer className="dcs-foot"><button className="dcs-primary" onClick={() => { setEditing(undefined); setSaveOpen(true); setErr(''); }}>저장하기</button></footer>

      {editing && <CardEditor key={editing.id} page={page} card={editing} index={page.cards.filter(c => c.kind === 'detail').findIndex(c => c.id === editing.id) + 1}
        onClose={() => setEditing(undefined)}
        onDone={c => { change(p => ({...p, cards: p.cards.map(x => (x.id === c.id ? c : x))})); setEditing(undefined); }}
        onRemove={() => { change(p => ({...p, cards: p.cards.filter(x => x.id !== editing.id)})); setEditing(undefined); }}
        onCancelNew={() => { if (!page.cards.find(x => x.id === editing.id && isListKind(x.kind) && !(x.items ?? []).some(i => i.label.trim()))) return setEditing(undefined); change(p => ({...p, cards: p.cards.filter(x => x.id !== editing.id)})); setEditing(undefined); }}/>}

      {saveOpen && <div className="dcs-sheet-wrap" onClick={e => { if (e.target === e.currentTarget && !busy) setSaveOpen(false); }}>
        <div className="dcs-sheet" role="dialog" aria-label="저장하기">
          <div className="dcs-sheet-head"><b>저장하기</b>{!busy && <button className="dcs-x" aria-label="닫기" onClick={() => setSaveOpen(false)}><X size={20}/></button>}</div>
          <label className={'dcs-opt' + (choice.images ? ' on' : '')}>
            <input type="checkbox" checked={choice.images} disabled={!!busy} onChange={e => setChoice(c => ({...c, images: e.target.checked}))}/>
            <i><Check size={14}/></i><div><b>상세페이지 이미지</b><small>스마트스토어·쿠팡용 긴 이미지 1장 + 구역별 {page.cards.length}장</small></div>
          </label>
          <label className={'dcs-opt' + (choice.video && canVideo ? ' on' : '')}>
            <input type="checkbox" checked={choice.video && canVideo} disabled={!!busy || !canVideo} onChange={e => setChoice(c => ({...c, video: e.target.checked}))}/>
            <i><Check size={14}/></i><div><b>광고 영상 {videoSeconds(page)}초</b><small>{canVideo ? '소리 없는 세로 영상 · 릴스·광고에 바로 사용' : '이 브라우저는 영상 저장을 지원하지 않아요'}</small></div>
          </label>
          {err && <p className="dcs-error" role="alert">{err}</p>}
          <button className="dcs-primary" disabled={!!busy || (!choice.images && !(choice.video && canVideo))} onClick={() => void saveFiles()}>{busy || (native ? '갤러리에 저장' : '파일로 받기')}</button>
          {busy ? <button className="dcs-link" onClick={() => abort.current?.abort()}>취소</button>
            : <p className="dcs-small">{native ? '저장되면 사진첩에서 바로 볼 수 있어요' : '이미지와 영상을 압축 파일 하나로 받아요'}</p>}
        </div>
      </div>}
    </section>;
  }

  const ready = photos.length > 0 && !!name.trim();
  return <section className="dcs dcs-input">
    <h1>상세페이지 만들기</h1>
    <p className="dcs-lead">사진과 설명만 넣으면 자동으로 만들어요</p>
    <div className={'dcs-drop' + (photos.length ? ' has' : '')}>
      {photos.length > 0 && <div className="dcs-photos">
        {photos.map((p, i) => <div className={'dcs-thumb' + (p.capture && !p.keep ? ' warn' : '')} key={p.id}>
          <img src={p.src} alt={i === 0 ? '대표 사진' : `사진 ${i + 1}`}/>
          {i === 0 && <span>대표</span>}
          {p.capture && !p.keep && <button className="dcs-thumb-warn" aria-label={`사진 ${i + 1} 잘라 쓰기`} onClick={() => setCropping(p)}><AlertTriangle size={12}/> 캡처</button>}
          <button aria-label="사진 빼기" onClick={() => setPhotos(ps => ps.filter(x => x.id !== p.id))}><X size={14}/></button>
        </div>)}
      </div>}
      {needsPhoto(photos).length > 0 && <div className="dcs-capture" role="alert">
        <b><AlertTriangle size={16}/> 글자가 많은 캡처 사진이 {needsPhoto(photos).length}장 있어요</b>
        <p>캡처 속 글자는 작아지고 문구와 겹쳐요. 상품만 보이게 잘라 쓰거나 직접 찍은 사진으로 바꿔 주세요. 다른 회사 사진은 사용 권한이 있을 때만 써 주세요.</p>
        <button onClick={() => setCropping(needsPhoto(photos)[0])}><Crop size={15}/> 잘라 쓰기</button>
        <button className="ghost" onClick={() => setPhotos(ps => ps.map(x => (x.capture ? {...x, keep: true} : x)))}>그대로 쓰기</button>
      </div>}
      {photos.length < maxPhotos && <button className="dcs-attach" disabled={adding} onClick={() => fileInput.current?.click()}>
        <ImagePlus size={20}/>{adding ? '사진 읽는 중' : photos.length ? '사진 더 첨부하기' : '사진 첨부하기'}
      </button>}
      <p className="dcs-drop-hint">{photos.length ? `${photos.length}/${maxPhotos}장 · 첫 사진이 대표 사진이에요` : `상품 사진을 올려 주세요 · 최대 ${maxPhotos}장`}</p>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="상품 사진" onChange={e => void addPhotos(e.target.files)}/>
    </div>
    <label className="dcs-field">상품/서비스명
      <input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="예: 스테인리스 보온 텀블러 500ml"/>
    </label>
    <label className="dcs-field">상세설명
      <textarea value={description} rows={description ? Math.min(10, Math.max(5, description.split('\n').length + 1)) : 7} maxLength={1500} onChange={e => setDescription(e.target.value)}
        placeholder={'예: 이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요.\n원터치 뚜껑이라 운전할 때도 한 손으로 열 수 있어요.\n색상은 아이보리·블랙·네이비 3가지예요.\n가격은 29,800원이에요.'}/>
    </label>
    <label className="dcs-field">추가요청 <em>선택</em>
      <textarea value={request} rows={3} maxLength={600} onChange={e => setRequest(e.target.value)}
        placeholder="예: 고급스러운 분위기로 만들어 주세요. 무료배송과 당일 출발을 구매 안내에 넣어 주세요."/>
    </label>
    <DetailInputGuide/>
    {cropping && <CropSheet photo={cropping} onClose={() => setCropping(undefined)}
      onKeep={() => { setPhotos(ps => ps.map(x => (x.id === cropping.id ? {...x, keep: true} : x))); setCropping(undefined); }}
      onCrop={async box => {
        try {
          const next = await readPhoto(await cropPhoto(cropping, box), cropping.id);
          setPhotos(ps => ps.map(x => (x.id === cropping.id ? {...next, keep: true} : x)));
          setCropping(undefined);
        } catch { setErr('사진을 자르지 못했어요. 다른 사진으로 해 주세요.'); setCropping(undefined); }
      }}/>}
    <p className="dcs-safe">✓ 올린 사진은 다시 그리지 않고 그대로 써요</p>
    {err && <p className="dcs-error" role="alert">{err}</p>}
    {recent.length > 0 && <div className="dcs-recent">
      <h2>최근 만든 상세페이지</h2>
      {recent.slice(0, 5).map(r => <div className="dcs-recent-row" key={r.id}>
        <button onClick={() => void open(r.id)}>{r.cover && <img src={r.cover} alt=""/>}<span>{r.name}<small>{new Date(r.updatedAt).toLocaleDateString('ko-KR')}</small></span></button>
        <button className="dcs-del" aria-label={`${r.name} 지우기`} onClick={() => void remove(r.id)}><Trash2 size={16}/></button>
      </div>)}
      {page && <button className="dcs-link" onClick={startNew}>새 상품으로 시작</button>}
    </div>}
    <footer className="dcs-foot">
      {ai.available && ai.credits
        ? <>
          <button className="dcs-primary" disabled={!ready || adding || writing} onClick={() => void generateWithAi()}>{writing ? 'AI가 문구를 쓰는 중…' : `AI로 만들기 · ${ai.credits}크레딧`}</button>
          {writing ? <button className="dcs-link" onClick={() => abort.current?.abort()}>취소</button>
            : <button className="dcs-link" disabled={!ready || adding} onClick={generate}>무료로 바로 만들기 (적은 문장 그대로)</button>}
        </>
        : <button className="dcs-primary" disabled={!ready || adding} onClick={generate}>{page ? '다시 만들기' : '자동으로 만들기'}</button>}
      {!ready && <p className="dcs-small">{photos.length ? '상품/서비스명을 적어 주세요' : '사진을 1장 이상 올려 주세요'}</p>}
    </footer>
  </section>;
}

/** 원페이지 광고와 같은 모양의 접이식 입력 가이드. 예시는 가상 상품이며 입력칸에 자동으로 들어가지 않는다. */
function DetailInputGuide() {
  return <details className="input-example-guide" data-guide="detail-page">
    <summary>더 좋은 결과를 위한 예시 가이드</summary>
    <div className="input-example-content">
      <p><strong>이렇게 적으면 AI가 더 잘 써요</strong></p>
      <ul className="dcs-guide-list">
        <li>특징은 <b>한 줄에 하나씩</b> 적어 주세요. 특징 하나가 상세페이지의 한 구역이 돼요.</li>
        <li>용량·구성·가격처럼 <b>확인된 사실을 구체적으로</b> 적어 주세요. 적지 않은 숫자나 혜택은 AI가 만들지 않아요.</li>
        <li><b>누가, 언제</b> 쓰면 좋은지 적으면 첫 화면 문구가 살아나요(예: 출근길, 운전할 때).</li>
        <li>혜택에 <b>조건</b>이 있으면 함께 적어 주세요(예: 제주 외 무료배송).</li>
        <li><b>추가요청</b>에는 원하는 분위기(깔끔·따뜻·고급·활기)와 꼭 넣을 혜택을 적어 주세요.</li>
        <li>사진은 <b>상품 전체 사진을 먼저</b>, 그다음 특징이 보이는 사진을 올려 주세요. 구역마다 맞는 사진이 들어가요.</li>
        <li>성분·특징·추천 대상은 <b>이름표와 쉼표</b>로 적으면 목록 구역이 돼요(예: 주요 성분: 히알루론산, 판테놀).</li>
        <li>다른 상세페이지 <b>캡처 대신 직접 찍은 사진</b>을 넣어 주세요. 캡처 속 글자는 작아지고 겹쳐요.</li>
      </ul>
      <p><strong>텀블러 예시 · 가상 상품</strong></p>
      <p><strong>상품/서비스명</strong></p>
      <blockquote>스테인리스 보온 텀블러 500ml</blockquote>
      <p><strong>상세설명</strong></p>
      <blockquote className="dcs-guide-pre">{'이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요.\n원터치 뚜껑이라 운전할 때도 한 손으로 열 수 있어요.\n추천 상황: 출근길, 캠핑, 사무실\n세척솔을 함께 드려요.\n가격은 29,800원이에요.'}</blockquote>
      <p><strong>추가요청</strong></p>
      <blockquote>고급스러운 분위기로 만들어 주세요. 무료배송과 당일 출발을 구매 안내에 넣어 주세요.</blockquote>
      <p>분위기는 만든 뒤에도 버튼 하나로 바꿀 수 있어요. ‘무료로 바로 만들기’는 AI 없이 적은 문장을 그대로 나눠 넣어요.</p>
      <p className="input-example-note">가상 예시입니다. 입력칸에 자동으로 추가되지 않아요. 적지 않은 가격·혜택·성능은 만들지 않으니, 실제 상품에 맞는 사실만 적어 주세요.</p>
    </div>
  </details>;
}

/** 카드 미리보기. 누르면 그 카드를 고친다. 다시 그릴 때 보던 위치를 지킨다. */
function CardPreview({page, selected, onPick}: {page: CardPage; selected?: string; onPick: (id: string) => void}) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(CARD_W);
  const scroll = useRef(0);
  const pick = useRef(onPick);
  pick.current = onPick;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, Math.min(420, Math.floor(el.clientWidth))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const height = Math.round(Math.min(CARD_H * width / CARD_W * 1.08, typeof window === 'undefined' ? 700 : window.innerHeight * 0.66));
  const html = renderCards(page, {mode: 'live', width, edit: true, selected});
  function loaded() {
    const doc = frame.current?.contentDocument, win = frame.current?.contentWindow;
    if (!doc || !win) return;
    win.scrollTo(0, scroll.current);
    win.addEventListener('scroll', () => { scroll.current = win.scrollY; }, {passive: true});
    doc.addEventListener('click', e => {
      const card = (e.target as Element | null)?.closest?.('[data-card]') as HTMLElement | null;
      if (card?.dataset.card) pick.current(card.dataset.card);
    });
  }
  return <div className="dcs-frame" ref={box}>
    <iframe ref={frame} title="상세페이지 미리보기" sandbox="allow-same-origin" srcDoc={html} onLoad={loaded} style={{width, height}}/>
  </div>;
}

function addCard(p: CardPage, card: Card): CardPage {
  const at = p.cards.findIndex(c => c.kind === 'buy');
  const cards = [...p.cards]; cards.splice(at < 0 ? cards.length : at, 0, card);
  return {...p, cards};
}
/** 아직 덜 쓴 사진을 먼저 고른다. */
function nextPhoto(p: CardPage): string | undefined {
  const used = new Map<string, number>();
  for (const c of p.cards) if (c.photo) used.set(c.photo, (used.get(c.photo) ?? 0) + 1);
  return [...p.photos].sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0))[0]?.id;
}

/** 사진과 문구 맞추기: 구역마다 사진과 문구를 나란히 보여 주고, 상세설명의 문구를 골라 넣거나, 넣지 않은 문구를 알려 준다. */
function PairPanel({page, onEdit, onPickUnit, onAddUnit}: {page: CardPage; onEdit: (c: Card) => void; onPickUnit: (id: string, u?: CopyUnit) => void; onAddUnit: (u: CopyUnit) => void}) {
  const units = copyUnits(page.input?.description ?? '').units;
  const unused = unusedUnits(page);
  let detail = 0;
  return <section className="dcs-pairs" aria-label="사진과 문구 맞추기">
    <h2>사진과 문구 맞추기</h2>
    <p className="dcs-small">사진과 문구가 맞는지 확인하세요. 줄을 누르면 고칠 수 있어요.</p>
    {page.cards.map(c => {
      const photo = page.photos.find(p => p.id === c.photo);
      const text = cardText(c);
      const n = c.kind === 'detail' ? ++detail : 0;
      const pick = c.kind === 'hero' || c.kind === 'detail' ? units.findIndex(u => sameUnit(c, u)) : -2;
      return <div className="dcs-pair" key={c.id}>
        <button className="dcs-pair-main" onClick={() => onEdit(c)} aria-label={`${kindLabel(c, n)} 고치기`}>
          {photo ? <img src={photo.src} alt=""/> : <i>{isListKind(c.kind) ? '목록' : '사진 없음'}</i>}
          <span><small>{kindLabel(c, n)}</small>{text ? <b>{text}</b> : <b className="empty">문구 없음 · 눌러서 넣기</b>}</span>
        </button>
        {pick > -2 && units.length > 0 && <select aria-label={`${kindLabel(c, n)} 문구 고르기`} value={pick} onChange={e => onPickUnit(c.id, units[Number(e.target.value)])}>
          <option value={-1}>{pick === -1 && text ? '직접 쓴 문구' : '문구 고르기'}</option>
          {units.map((u, i) => <option key={i} value={i}>{unitText(u).slice(0, 26)}</option>)}
        </select>}
      </div>;
    })}
    {unused.length > 0 && <div className="dcs-unused" role="status">
      <b>아직 넣지 않은 문구 {unused.length}개</b>
      {unused.map((u, i) => <div key={i}><span>{unitText(u)}</span>{page.cards.length < maxCards && <button onClick={() => onAddUnit(u)}><Plus size={13}/> 구역으로</button>}</div>)}
    </div>}
  </section>;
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

function CardEditor({page, card, index, onClose, onDone, onRemove, onCancelNew}: {page: CardPage; card: Card; index: number; onClose: () => void; onDone: (c: Card) => void; onRemove: () => void; onCancelNew: () => void}) {
  const [c, setC] = useState(card);
  const set = (patch: Partial<Card>) => setC(v => ({...v, ...patch}));
  const list = isListKind(card.kind) ? listLimits[card.kind] : undefined;
  const items = c.items ?? [];
  const setItem = (i: number, patch: Partial<{label: string; text: string}>) => set({items: items.map((x, j) => (j === i ? {...x, ...patch} : x))});
  const removable = card.kind !== 'hero' && card.kind !== 'buy';
  const close = list ? onCancelNew : onClose;
  return <div className="dcs-sheet-wrap" onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="dcs-sheet" role="dialog" aria-label={`${kindLabel(card, index)} 고치기`}>
      <div className="dcs-sheet-head"><b>{kindLabel(card, index)} 고치기</b><button className="dcs-x" aria-label="닫기" onClick={close}><X size={20}/></button></div>
      <label className="dcs-field">{list ? '제목' : card.kind === 'detail' ? <>첫 줄 <em>선택</em></> : '첫 줄'}<input value={c.title} maxLength={24} onChange={e => set({title: e.target.value})} placeholder={list ? (card.kind === 'grid' ? '예: 주요 성분' : card.kind === 'checks' ? '예: 이런 점을 확인했어요' : '예: 이럴 때 쓰세요') : ''}/></label>
      {list ? <div className="dcs-field">항목 <em>{list.min}~{list.max}개 · 확인된 사실만</em>
        {items.map((it, i) => <div className="dcs-item" key={i}>
          <input value={it.label} maxLength={16} aria-label={`항목 ${i + 1}`} onChange={e => setItem(i, {label: e.target.value})} placeholder={card.kind === 'grid' ? '예: 히알루론산' : card.kind === 'checks' ? '예: 무향' : '예: 세안 직후'}/>
          <input value={it.text ?? ''} maxLength={24} aria-label={`항목 ${i + 1} 설명`} onChange={e => setItem(i, {text: e.target.value})} placeholder="짧은 설명 (선택)"/>
          {items.length > list.min && <button aria-label={`항목 ${i + 1} 빼기`} onClick={() => set({items: items.filter((_, j) => j !== i)})}><X size={14}/></button>}
        </div>)}
        {items.length < list.max && <button className="dcs-link" onClick={() => set({items: [...items, {label: ''}]})}>+ 항목 추가</button>}
      </div> : <>
        <label className="dcs-field">강조 문구 <em>색 띠가 그어져요</em><input value={c.highlight} maxLength={24} onChange={e => set({highlight: e.target.value})}/></label>
        <label className="dcs-field">설명 <em>선택</em><input value={c.sub} maxLength={44} onChange={e => set({sub: e.target.value})} placeholder="한 문장으로 짧게"/></label>
      </>}
      {card.kind === 'buy' && <>
        <label className="dcs-field">가격 <em>선택</em><input value={c.price ?? ''} maxLength={20} inputMode="numeric" onChange={e => set({price: e.target.value})} onBlur={() => c.price && set({price: formatPrice(c.price)})} placeholder="예: 29,800원"/></label>
        <label className="dcs-field">작은 배지 <em>선택 · 실제 혜택만</em><input value={c.badge ?? ''} maxLength={16} onChange={e => set({badge: e.target.value})} placeholder="예: 무료배송"/></label>
        <label className="dcs-field">안내 문구 <em>선택</em><input value={c.note ?? ''} maxLength={30} onChange={e => set({note: e.target.value})} placeholder="예: 색상 3종 · 세척솔 포함"/></label>
      </>}
      {page.photos.length > 0 && (page.photos.length > 1 || list) && <div className="dcs-field">사진{list && <em>선택</em>}<div className="dcs-pick">
        {list && <button aria-pressed={!c.photo} className={'none' + (!c.photo ? ' on' : '')} onClick={() => set({photo: undefined})}>없음</button>}
        {page.photos.map(p => <button key={p.id} aria-pressed={c.photo === p.id} className={c.photo === p.id ? 'on' : ''} onClick={() => set({photo: p.id})}><img src={p.src} alt=""/></button>)}
      </div></div>}
      <button className="dcs-primary" onClick={() => onDone(list ? {...c, items: items.filter(i => i.label.trim())} : c)}>완료</button>
      {removable && <button className="dcs-link danger" onClick={onRemove}>이 구역 빼기</button>}
    </div>
  </div>;
}
