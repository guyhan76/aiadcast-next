import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowLeft, ArrowUp, Download, FileImage, FilePlus2, Film, History, ImagePlus, Pencil, Save, Sparkles, Trash2} from 'lucide-react';
import {exportBatch} from './batch-export';
import {runScene, sceneAvailability, sceneErrorText, sceneIdeas, SceneFailure, sceneRequest, type SceneQuote} from './detail-page/scene-image.ts';
import {exportImages, exportSectionMotion, motionSections, videoMime} from './detail-page/export.ts';
import {storageNamespace} from './beta-session';
import {renderDetailPage} from './detail-page/render.ts';
import {validatePage, type Issue} from './detail-page/rules.ts';
import {stageOf, type Stage} from './detail-page/flow.ts';
import {themes} from './detail-page/themes.ts';
import {iconPaths} from './detail-page/icons.ts';
import {actionEffectIds, effectInfo} from './detail-page/effects.ts';
import {effectOptions, heroMotionLabel} from './detail-page/motion.ts';
import {detailPageEstimate, detailPageMaxSceneImages} from './detail-page/pricing.ts';
import {draftFromInput, prototypeFromInput, type DraftInput} from './detail-page/draft.ts';
import {buildPlanRequest, planAvailability, planErrorText, PlanFailure, restorePage, runPlan, type PlanAvailability} from './detail-page/ai-plan.ts';
import {listPages, loadRecord, removePage, savePage, type DetailRecord, type DetailSummary} from './detail-page/store.ts';
import type {Block, Callout, Category, DetailPage, ImageRole, ThemeName} from './detail-page/schema.ts';
import './detail-page-studio.css';

// 상세페이지 만들기: 입력 → 초안 → 미리보기 → 구역별 수정·효과 선택 → 저장(버전) → 내보내기.
// AI 기획(5크레딧)과 연출 장면 이미지(장당 5크레딧)는 서버가 예약 → 결과 전달 시 확정 → 실패 시 환불한다.

const categories: [Category, string][] = [['fashion', '패션·잡화'], ['beauty', '뷰티'], ['food', '식품'], ['living', '생활·가구'], ['tech', '가전·디지털'], ['sports', '스포츠·레저']];
const roleLabels: [ImageRole, string][] = [['original', '상품 원본'], ['scene', '연출 장면'], ['cutout', '배경 없는 상품']];
const stageLabels: Record<Stage, string> = {hook: '후킹', benefit: '장점', solve: '문제 해결', action: '구매 행동'};
const blockLabels: Record<Block['type'], string> = {
  hero: '첫 화면', empathy: '공감', glance: '한눈에', features: '특징', feature: '기능 설명', demo: '기능 시연', scenes: '사용 장면', angles: '여러 각도',
  gallery: '갤러리', swatches: '색상', stats: '숫자로 보기', panel: '상세 이미지', spec: '상품 정보', reviews: '구매 후기', buy: '구매 안내', outro: '마무리',
};
const themeLabels: Record<ThemeName, string> = {'night-lime': '나이트 라임', 'night-violet': '나이트 바이올렛', 'ivory-gold': '아이보리 골드', 'paper-mint': '페이퍼 민트'};
const fieldLabels: Record<string, string> = {
  eyebrow: '작은 영문 머리말', title: '제목', lead: '설명', badges: '배지', answer: '해결 문장', sub: '보조 문구', body: '본문', tag: '태그',
  label: '라벨', value: '값', chip: '칩', name: '이름', hex: '색상 코드', image: '사진', icon: '아이콘',
};
const listKeys = ['pains', 'points', 'items', 'icons', 'scenes', 'shots', 'tiles', 'stats', 'colors', 'callouts'] as const;
const lineKeys = new Set(['title', 'lead', 'badges', 'answer', 'sub', 'body', 'label']);
const iconNames = Object.keys(iconPaths);

const lines = (v: unknown) => (Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '');
const toLines = (s: string) => s.split('\n');
const tidyLines = (v: string[]) => { const t = v.map(x => x.trim()); while (t.length && !t[t.length - 1]) t.pop(); return t; };

// 첫 시제품은 생성 AI로 상품을 다시 그리지 않는다(대표 요청서 2026-12-11). 코드는 보관하고 화면에서만 숨긴다.
const sceneImagesEnabled = false;
const maxPhotoBytes = 20 * 1024 * 1024, maxPhotos = 16;
async function photoData(file: File): Promise<string> {
  if (file.size > maxPhotoBytes) throw Error('PHOTO_TOO_LARGE');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    // 투명 배경이 있을 수 있는 PNG·WEBP 는 PNG 로, 사진은 JPEG 로 줄인다
    return /png|webp/.test(file.type) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88);
  } finally { URL.revokeObjectURL(url); }
}

/** 휴대폰 메모리를 아끼려고 한 장씩 차례로 줄인다 */
async function photosData(files: File[]) {
  const out: string[] = [];
  for (const f of files) out.push(await photoData(f));
  return out;
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], {type: 'text/html;charset=utf-8'}));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function Preview({page, issues}: {page: DetailPage; issues: Issue[]}) {
  const html = useMemo(() => renderDetailPage(page, {mode: 'live', review: true, issues}), [page, issues]);
  const box = useRef<HTMLDivElement>(null), [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / 860)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return <div className="dps-preview" ref={box}>
    <iframe title="상세페이지 미리보기" srcDoc={html} sandbox="allow-scripts" style={{transform: `scale(${scale})`, height: `${Math.round(window.innerHeight / Math.max(scale, 0.3))}px`}}/>
  </div>;
}

function ImageSelect({page, value, onChange}: {page: DetailPage; value: string; onChange: (v: string) => void}) {
  return <select value={value} onChange={e => onChange(e.target.value)}>{page.images.map(i => <option key={i.id} value={i.id}>{i.alt || i.id}</option>)}</select>;
}

function FieldEditor({page, k, value, onChange}: {page: DetailPage; k: string; value: unknown; onChange: (v: unknown) => void}) {
  const label = fieldLabels[k] ?? k;
  if (k === 'image') return <label className="dps-field">{label}<ImageSelect page={page} value={String(value)} onChange={onChange}/></label>;
  if (k === 'icon') return <label className="dps-field">{label}<select value={String(value)} onChange={e => onChange(e.target.value)}>{iconNames.map(n => <option key={n}>{n}</option>)}</select></label>;
  if (lineKeys.has(k) && (Array.isArray(value) || value === undefined)) return <label className="dps-field">{label}<textarea rows={Math.max(2, (value as string[] | undefined)?.length ?? 1)} value={lines(value)} onChange={e => onChange(toLines(e.target.value))} onBlur={() => Array.isArray(value) && onChange(tidyLines(value))}/><small>한 줄씩 입력</small></label>;
  if (typeof value === 'string') return <label className="dps-field">{label}<input value={value} onChange={e => onChange(e.target.value)}/></label>;
  return null;
}

// 기능 시연: 사진을 눌러 확대할 곳을 고른다. 설명 표시 점도 같은 곳으로 옮긴다.
function DemoEditor({page, block, set, patch}: {page: DetailPage; block: Extract<Block, {type: 'demo'}>; set: (k: string, v: unknown) => void; patch: (p: Record<string, unknown>) => void}) {
  const im = page.images.find(i => i.id === block.image);
  const pick = (e: React.MouseEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round((e.clientX - r.left) / r.width * 100), y = Math.round((e.clientY - r.top) / r.height * 100);
    const c = block.callouts?.[0];
    // 확대 위치와 설명 점을 한 번에 바꾼다(따로 바꾸면 앞의 변경이 덮인다)
    patch(c ? {focus: {x, y}, callouts: [{...c, x, y, lx: x > 50 ? Math.max(4, x - 40) : Math.min(70, x + 12), ly: y > 30 ? Math.max(6, y - 18) : Math.min(94, y + 18)} as Callout, ...(block.callouts ?? []).slice(1)]} : {focus: {x, y}});
  };
  return <div className="dps-demo">
    {im && <div className="dps-demo-pick"><img src={im.src} alt="확대할 곳 고르기" onClick={pick}/><i style={{left: `${block.focus.x}%`, top: `${block.focus.y}%`}}/></div>}
    <small className="dps-hint">사진에서 보여 줄 곳을 누르세요. 원본 사진을 확대·이동만 하고 다시 그리지 않습니다.</small>
    <label className="dps-field">확대 배율 {block.zoom.toFixed(1)}배<input type="range" min={1.2} max={2.5} step={0.1} value={block.zoom} onChange={e => set('zoom', Number(e.target.value))}/></label>
    <label className="dps-field">길이 {block.seconds ?? 5}초<input type="range" min={4} max={6} step={1} value={block.seconds ?? 5} onChange={e => set('seconds', Number(e.target.value))}/></label>
  </div>;
}

function BlockEditor({page, block, update}: {page: DetailPage; block: Block; update: (b: Block) => void}) {
  const b = block as Record<string, unknown> & Block;
  const set = (k: string, v: unknown) => update({...b, [k]: v} as Block);
  const own = ['eyebrow', 'title', 'lead', 'badges', 'answer'].filter(k => k in b || ((k === 'eyebrow' || k === 'title') && !['spec', 'reviews'].includes(b.type)));
  const options = useMemo(() => effectOptions(page.product.category, page.product.facts.map(f => f.value ?? '').join(' '), page.product.name), [page.product]);
  return <div className="dps-block-editor">
    <p className="dps-hint">강조 표기: <code>[[형광 띠]]</code> · <code>**강조색**</code></p>
    {own.map(k => <FieldEditor key={k} page={page} k={k} value={b[k]} onChange={v => set(k, v)}/>)}
    {b.type === 'hero' && <>
      <label className="dps-field">첫 화면 형태<select value={b.variant} onChange={e => set('variant', e.target.value)}><option value="scene">장면 사진 가득</option><option value="studio">밝은 배경 + 상품</option></select></label>
      <label className="dps-field">사진<ImageSelect page={page} value={b.image} onChange={v => set('image', v)}/></label>
      {b.variant === 'scene' && <label className="dps-field">분위기 효과 (무료)<select value={b.motion ?? 'zoom'} onChange={e => set('motion', e.target.value)}>
        {options.map((m, i) => <option key={m} value={m}>{heroMotionLabel[m]}{i === 0 ? ' · 추천' : ''}</option>)}</select></label>}
    </>}
    {b.type === 'demo' && <DemoEditor page={page} block={b} set={set} patch={p => update({...b, ...p} as Block)}/>}
    {b.type === 'buy' && <label className="dps-check"><input type="checkbox" checked={!!b.facts} onChange={e => set('facts', e.target.checked || undefined)}/>확인된 규격·사양을 구매 안내에 함께 보여 주기</label>}
    {(b.type === 'buy' || b.type === 'outro') && <label className="dps-field">시즌·행사 효과 (무료)<select value={b.fx ?? 'none'} onChange={e => set('fx', e.target.value === 'none' ? undefined : e.target.value)}>
      <option value="none">없음</option>{actionEffectIds.map(id => <option key={id} value={id}>{effectInfo[id].label} · {effectInfo[id].hint}</option>)}</select></label>}
    {'image' in b && b.type !== 'hero' && typeof b.image === 'string' && <FieldEditor page={page} k="image" value={b.image} onChange={v => set('image', v)}/>}
    {listKeys.filter(k => Array.isArray(b[k])).map(k => <fieldset key={k} className="dps-list"><legend>{({pains: '고민', points: '포인트', items: '항목', icons: '아이콘 줄', scenes: '장면', shots: '각도', tiles: '타일', stats: '숫자', colors: '색상', callouts: '설명 표시'} as Record<string, string>)[k]}</legend>
      {(b[k] as Record<string, unknown>[]).map((item, i) => <div key={i} className="dps-item"><b>{i + 1}</b>
        {Object.keys(item).filter(f => typeof item[f] === 'string' || Array.isArray(item[f])).map(f => <FieldEditor key={f} page={page} k={f} value={item[f]} onChange={v => {
          const next = [...(b[k] as Record<string, unknown>[])]; next[i] = {...item, [f]: v}; set(k, next);
        }}/>)}
      </div>)}
    </fieldset>)}
  </div>;
}

function ScenePanel({page, onAdd}: {page: DetailPage; onAdd: (src: string, alt: string) => void}) {
  const bases = page.images.filter(i => i.role !== 'scene');
  const [base, setBase] = useState(bases[0]?.id ?? ''), [scene, setScene] = useState(sceneIdeas[page.product.category][0]);
  const [q, setQ] = useState<SceneQuote>({available: false, credits: null, balance: null}), [run, setRun] = useState<number | null>(null), [err, setErr] = useState('');
  const req = useRef<{key: string; id: string}>(undefined), abort = useRef<AbortController | undefined>(undefined);
  const made = page.images.filter(i => i.role === 'scene' && i.alt.startsWith('AI 연출')).length;
  useEffect(() => { void sceneAvailability().then(setQ); return () => abort.current?.abort(); }, []);
  async function make() {
    const photo = page.images.find(i => i.id === base);
    if (!photo || run !== null || q.credits === null) return;
    if (made >= detailPageMaxSceneImages) return setErr(`AI 연출 장면은 상세페이지 하나에 ${detailPageMaxSceneImages}장까지 만들 수 있습니다.`);
    if (q.balance !== null && q.balance < q.credits) return setErr(sceneErrorText('NO_TEST_CREDITS'));
    if (!confirm(`AI 연출 장면 1장에 ${q.credits}크레딧을 씁니다.\n이미지를 받지 못하면 차감하지 않습니다. 진행할까요?`)) return;
    const ctl = new AbortController(); abort.current = ctl; setErr(''); setRun(0);
    // 같은 사진·같은 설명으로 다시 누르면 같은 요청 번호를 써서 두 번 차감되지 않는다
    const key = `${base}|${scene}`;
    if (req.current?.key !== key) req.current = {key, id: crypto.randomUUID()};
    try {
      const body = await sceneRequest({name: page.product.name, category: page.product.category, photo: photo.src, scene}, req.current.id);
      const asset = await runScene(body, ctl.signal, setRun);
      if (ctl.signal.aborted) return;
      req.current = undefined;
      onAdd(asset.data, `AI 연출 · ${scene.slice(0, 30)}`);
    } catch (e) {
      if (!ctl.signal.aborted) setErr(e instanceof SceneFailure ? sceneErrorText(e.message) : e instanceof Error && /사진|규격|상품/.test(e.message) ? e.message : '서버에 연결하지 못했습니다. 다시 누르면 같은 요청으로 이어서 확인합니다.');
    } finally { if (!ctl.signal.aborted) { setRun(null); void sceneAvailability().then(setQ); } }
  }
  if (!bases.length) return null;
  return <fieldset className="dps-list dps-scene"><legend>AI 연출 장면 만들기</legend>
    <label className="dps-field">기준 상품 사진<select value={base} onChange={e => setBase(e.target.value)}>{bases.map(i => <option key={i.id} value={i.id}>{i.alt || i.id}</option>)}</select></label>
    <label className="dps-field">어떤 장면인가요<textarea rows={2} maxLength={300} value={scene} onChange={e => setScene(e.target.value)}/></label>
    <div className="dps-chips">{sceneIdeas[page.product.category].map(x => <button key={x} type="button" className="dps-link" onClick={() => setScene(x)}>{x}</button>)}</div>
    <button className="dps-secondary" disabled={!q.available || run !== null || !scene.trim()} onClick={() => void make()}><Sparkles size={16}/>
      {run !== null ? `장면 만드는 중 · ${run}초` : q.available ? `장면 1장 만들기 · ${q.credits ? `${q.credits}크레딧` : '무료(관리자)'}` : '지금은 사용할 수 없습니다'}</button>
    {run !== null && <p role="status" className="dps-notice">상품 사진을 참고해 글자 없는 연출 사진을 만들고 있습니다. 보통 1~2분 걸리며, 받지 못하면 차감되지 않습니다.</p>}
    {err && <p role="alert" className="dps-error">{err}</p>}
    <small className="dps-hint">AI가 상품 모양을 다시 그리므로 원본과 조금 다를 수 있습니다. 상품 원본 사진은 그대로 남습니다.{q.balance !== null ? ` 남은 크레딧 ${q.balance}` : ''}</small>
  </fieldset>;
}

type Form = {mode: 'proto' | 'full'; benefit: string; featureTitle: string; featureBody: string; name: string; category: Category; points: string; price: string; delivery: string; badge: string; url: string; event: string; photos: DraftInput['photos']; facts: {label: string; value: string}[]};
const emptyForm = (): Form => ({mode: 'proto', benefit: '', featureTitle: '', featureBody: '', name: '', category: 'living', points: '', price: '', delivery: '', badge: '', url: '', event: '', photos: [], facts: [{label: '브랜드', value: ''}, {label: '모델명', value: ''}, {label: '제조국', value: ''}]});

function NewPage({onCreate, onCancel}: {onCreate: (p: DetailPage, note?: string) => void; onCancel: () => void}) {
  const [f, setF] = useState<Form>(emptyForm), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [ai, setAi] = useState<PlanAvailability>({available: false, credits: null, balance: null}), [planning, setPlanning] = useState<number | null>(null);
  // 같은 입력으로 다시 누르면 같은 요청 번호를 써서 두 번 차감되지 않게 한다. 입력이 바뀌면 새 번호를 쓴다.
  const planId = useRef(''), abort = useRef<AbortController | undefined>(undefined);
  useEffect(() => { void planAvailability().then(setAi); return () => abort.current?.abort(); }, []);
  useEffect(() => { planId.current = ''; }, [f]);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(o => ({...o, [k]: v}));
  const scenes = f.photos.filter(p => p.role === 'scene').length;
  const estimate = detailPageEstimate(0);
  async function add(files: FileList | null) {
    if (!files) return; setBusy(true); setErr('');
    try {
      const srcs = await photosData(Array.from(files).slice(0, maxPhotos));
      setF(o => ({...o, photos: [...o.photos, ...srcs.map((src, i) => ({src, role: (o.photos.length + i === 0 ? 'scene' : 'original') as ImageRole, alt: ''}))].slice(0, maxPhotos)}));
    } catch (e) { setErr(e instanceof Error && e.message === 'PHOTO_TOO_LARGE' ? '사진 한 장은 20MB 이하로 올려 주세요.' : '사진을 읽지 못했습니다. JPG·PNG·WEBP 파일을 올려 주세요.'); } finally { setBusy(false); }
  }
  const price = f.price.replace(/[^\d]/g, '');
  const check = () => { if (!f.name.trim()) { setErr('상품명을 입력해 주세요.'); return false; } if (!f.photos.length) { setErr('사진을 한 장 이상 올려 주세요.'); return false; } return true; };
  async function plan() {
    if (!check() || planning !== null || !ai.credits) return;
    if (f.photos.length > 12) return setErr('AI 기획은 사진 12장까지 쓸 수 있습니다. 사진을 줄여 주세요.');
    if (ai.balance !== null && ai.balance < ai.credits) return setErr(planErrorText('NO_TEST_CREDITS'));
    if (!confirm(`AI 기획에 ${ai.credits}크레딧을 씁니다.\n결과가 나오지 않거나 품질 점검을 통과하지 못하면 차감하지 않습니다. 진행할까요?`)) return;
    setErr(''); setPlanning(0);
    const ctl = new AbortController(); abort.current = ctl;
    try {
      planId.current ||= `dp-${crypto.randomUUID()}`;
      const input = {name: f.name.trim(), category: f.category, points: f.points.split('\n'), event: f.event || null, photos: f.photos,
        facts: f.facts.map(x => ({label: x.label, value: x.value || null})), price: price ? Number(price) : null, delivery: f.delivery || null, badge: f.badge || null};
      const body = await buildPlanRequest(planId.current, input);
      const r = await runPlan(body, ai.credits, ctl.signal, setPlanning);
      if (ctl.signal.aborted) return;
      onCreate(restorePage(r.page, f.photos, f.url.trim() || null), r.charged ? `AI 기획 (${ai.credits}크레딧)` : 'AI 기획');
    } catch (e) {
      if (ctl.signal.aborted) return;
      setErr(e instanceof PlanFailure ? planErrorText(e.message) : '서버에 연결하지 못했습니다. 다시 누르면 같은 요청으로 이어서 확인합니다.');
      void planAvailability().then(setAi);
    } finally { if (!ctl.signal.aborted) setPlanning(null); }
  }
  function create() {
    if (!check()) return;
    const common = {name: f.name.trim(), category: f.category, photos: f.photos, facts: f.facts.map(x => ({label: x.label, value: x.value || null})),
      price: price ? Number(price) : null, delivery: f.delivery || null, badge: f.badge || null, url: f.url.trim() || null, event: f.event || null};
    if (f.mode === 'proto') {
      if (!f.benefit.trim() || !f.featureTitle.trim()) return setErr('핵심 혜택과 보여 줄 특징을 입력해 주세요.');
      return onCreate(prototypeFromInput({...common, benefit: f.benefit, featureTitle: f.featureTitle, featureBody: f.featureBody}));
    }
    onCreate(draftFromInput({...common, points: f.points.split('\n')}));
  }
  return <section className="dps-new">
    <button className="dps-back" onClick={onCancel}><ArrowLeft size={16}/>목록으로</button>
    <h2>상세페이지 만들기</h2>
    <p className="dps-lede">사진과 상품 정보만 넣으면 후킹 → 장점 → 문제 해결 → 구매 순서로 페이지를 세웁니다. 없는 내용은 지어내지 않고 빈 칸으로 남겨 확인을 요청합니다.</p>
    <label className="dps-field">상품명<input value={f.name} maxLength={80} onChange={e => set('name', e.target.value)} placeholder="예: 49인치 커브드 모니터"/></label>
    <label className="dps-field">업종<select value={f.category} onChange={e => set('category', e.target.value as Category)}>{categories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <div className="dps-mode" role="radiogroup" aria-label="구성">
      <button type="button" aria-pressed={f.mode === 'proto'} onClick={() => set('mode', 'proto')}><b>4구간 시제품</b><small>혜택 → 특징 → 4~6초 시연 → 구매</small></button>
      <button type="button" aria-pressed={f.mode === 'full'} onClick={() => set('mode', 'full')}><b>전체 구성</b><small>장점·갤러리·상품 정보·후기까지</small></button>
    </div>
    {f.mode === 'proto' ? <>
      <label className="dps-field">① 핵심 혜택 (한 문장)<input value={f.benefit} maxLength={60} onChange={e => set('benefit', e.target.value)} placeholder="예: 아침에 담으면 저녁까지 따뜻하게"/></label>
      <label className="dps-field">②③ 보여 줄 특징<input value={f.featureTitle} maxLength={30} onChange={e => set('featureTitle', e.target.value)} placeholder="예: 한 손 원터치 뚜껑"/></label>
      <label className="dps-field">특징 설명 (선택)<input value={f.featureBody} maxLength={60} onChange={e => set('featureBody', e.target.value)} placeholder="예: 버튼 한 번에 열고 닫혀 운전 중에도 편해요"/></label>
    </> : <label className="dps-field">장점·특징 (한 줄에 하나)<textarea rows={4} value={f.points} onChange={e => set('points', e.target.value)} placeholder={'예: 두 대 모니터를 한 화면으로\n165Hz 부드러운 화면'}/></label>}
    <div className="dps-photos">
      {f.photos.map((p, i) => <div key={i} className="dps-photo"><img src={p.src} alt=""/>
        <select value={p.role} onChange={e => set('photos', f.photos.map((x, j) => j === i ? {...x, role: e.target.value as ImageRole} : x))}>{roleLabels.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button aria-label="사진 빼기" onClick={() => set('photos', f.photos.filter((_, j) => j !== i))}><Trash2 size={14}/></button></div>)}
      <button className="dps-add" disabled={busy || f.photos.length >= maxPhotos} onClick={() => file.current?.click()}><ImagePlus size={20}/>{busy ? '사진 줄이는 중' : '사진 추가'}</button>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => { void add(e.target.files); e.target.value = ''; }}/>
    </div>
    <p className="dps-hint dps-strong">사진마다 종류를 골라 주세요. 첫 사진은 '연출 장면'으로 두면 분위기 효과가 들어간 첫 화면이 됩니다. 상품 원본 사진은 다시 그리지 않고 그대로 씁니다.</p>
    <div className="dps-grid">
      <label className="dps-field">판매가 (원)<input inputMode="numeric" value={f.price} onChange={e => set('price', e.target.value)}/></label>
      <label className="dps-field">배송<input value={f.delivery} onChange={e => set('delivery', e.target.value)} placeholder="예: 무료배송 · 내일 도착"/></label>
      <label className="dps-field">가격 옆 배지<input value={f.badge} maxLength={20} onChange={e => set('badge', e.target.value)}/></label>
      <label className="dps-field">행사·시즌 (선택)<input value={f.event} maxLength={40} onChange={e => set('event', e.target.value)} placeholder="예: 크리스마스 특가"/></label>
    </div>
    <label className="dps-field">구매 링크 (https, 선택)<input value={f.url} onChange={e => set('url', e.target.value)}/></label>
    <fieldset className="dps-list"><legend>상품 정보</legend>{f.facts.map((x, i) => <div key={i} className="dps-row">
      <input aria-label="항목" value={x.label} onChange={e => set('facts', f.facts.map((y, j) => j === i ? {...y, label: e.target.value} : y))}/>
      <input aria-label="값" value={x.value} placeholder="모르면 비워 두기" onChange={e => set('facts', f.facts.map((y, j) => j === i ? {...y, value: e.target.value} : y))}/></div>)}
      <button className="dps-link" onClick={() => set('facts', [...f.facts, {label: '', value: ''}])}>+ 항목 추가</button></fieldset>
    {err && <p role="alert" className="dps-error">{err}</p>}
    <div className="dps-actions">
      <button className="dps-primary" disabled={busy || planning !== null} onClick={create}><FilePlus2 size={18}/>무료 초안 만들기</button>
      {f.mode === 'full' && <button className="dps-secondary" disabled={busy || planning !== null || !ai.available} title={ai.available ? '' : '지금은 사용할 수 없습니다'} onClick={() => void plan()}><Sparkles size={18}/>
        {planning !== null ? `AI 기획 중 · ${planning}초` : ai.available ? `AI 기획 ${ai.credits}크레딧` : `AI 기획 ${estimate.plan}크레딧 · 사용 불가`}</button>}
    </div>
    {planning !== null && <p role="status" className="dps-notice">AI가 페이지 흐름과 문구를 짜고 점검하고 있습니다. 보통 1~2분 걸립니다. 실패하면 크레딧은 차감되지 않습니다.</p>}
    {ai.available && ai.balance !== null && <p className="dps-hint">남은 크레딧 {ai.balance}</p>}
    <ul className="dps-price">
      <li><b>무료</b> 초안 만들기 · 문구 수정 · 분위기 효과 · 저장 · 내려받기 · 올린 사진 {f.photos.length}장{scenes ? ` (연출 ${scenes}장 포함)` : ''}</li>
      <li><b>{ai.credits ?? estimate.plan}크레딧</b> AI 기획 · 결과를 받을 때만 차감, 실패하면 차감 안 함</li>
      {sceneImagesEnabled && <li><b>장당 {detailPageEstimate(1).scenes}크레딧</b> AI 연출 장면 이미지, 최대 {detailPageMaxSceneImages}장 · 편집 화면의 사진 탭에서 만듭니다</li>}
    </ul>
  </section>;
}

export function DetailPageStudio() {
  const [scope] = useState(storageNamespace);
  const [list, setList] = useState<DetailSummary[]>([]), [record, setRecord] = useState<DetailRecord>();
  const [page, setPage] = useState<DetailPage>(), [view, setView] = useState<'list' | 'new' | 'edit'>('list');
  const [sel, setSel] = useState('hero'), [tab, setTab] = useState<'blocks' | 'product' | 'photos' | 'check'>('blocks');
  const [dirty, setDirty] = useState(false), [notice, setNotice] = useState(''), [err, setErr] = useState('');
  const addPhoto = useRef<HTMLInputElement>(null);
  // 편집 세대: 저장·사진 추가·문서 열기처럼 늦게 끝나는 작업이 다른 문서나 새 수정을 덮지 않게 한다
  const edits = useRef(0), session = useRef(0), [saving, setSaving] = useState(false), [adding, setAdding] = useState(false);
  const [sceneAdded, setSceneAdded] = useState('');
  const [exporting, setExporting] = useState(''), exportAbort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => exportAbort.current?.abort(), []);
  const issues = useMemo(() => (page ? validatePage(page) : []), [page]);
  const errors = issues.filter(i => i.level === 'error').length;

  useEffect(() => { void listPages(scope).then(setList).catch(() => setErr('저장한 상세페이지를 읽지 못했습니다.')); }, [scope, view]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  const change = (fn: (p: DetailPage) => DetailPage) => { edits.current++; setPage(p => (p ? fn(p) : p)); setDirty(true); setNotice(''); };
  const begin = (p: DetailPage | undefined, r: DetailRecord | undefined, isDirty: boolean) => { session.current++; edits.current++; setPage(p); setRecord(r); setDirty(isDirty); setSel(p?.blocks[0]?.id ?? ''); setErr(''); setNotice(''); };
  const updateBlock = (b: Block) => change(p => ({...p, blocks: p.blocks.map(x => (x.id === b.id ? b : x))}));
  const move = (i: number, d: number) => change(p => { const bl = [...p.blocks]; const j = i + d; if (j < 0 || j >= bl.length) return p; [bl[i], bl[j]] = [bl[j], bl[i]]; return {...p, blocks: bl}; });

  async function save(note = '저장') {
    if (!page || saving) return;
    const s = session.current, e = edits.current;
    setSaving(true);
    try {
      const r = await savePage(scope, page, note);
      if (s !== session.current) return;
      setRecord(r);
      if (e === edits.current) setDirty(false);
      setNotice(`이 기기에 저장했습니다 · 버전 ${r.versions.length}개`);
    } catch { if (s === session.current) setErr('저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.'); }
    finally { setSaving(false); }
  }
  async function open(id: string) {
    const s = ++session.current;
    try {
      const r = await loadRecord(scope, id);
      if (s !== session.current) return;
      if (!r) return setErr('저장한 상세페이지를 찾지 못했습니다.');
      begin(structuredClone(r.versions[0].page), r, false); setView('edit');
    } catch { if (s === session.current) setErr('저장한 상세페이지를 읽지 못했습니다.'); }
  }
  function leave() { if (dirty && !confirm('저장하지 않은 수정이 있습니다. 나갈까요?')) return; begin(undefined, undefined, false); setView('list'); }
  async function addImages(files: FileList | null) {
    if (!files || !page) return;
    const room = maxPhotos - page.images.length;
    if (room <= 0) return setErr(`사진은 ${maxPhotos}장까지 넣을 수 있습니다.`);
    const s = session.current, id = page.projectId;
    setAdding(true);
    try {
      const list = Array.from(files).slice(0, room), srcs = await photosData(list);
      if (s !== session.current) return;
      const add = srcs.map((src, i) => ({id: `p${Date.now().toString(36)}${i}`, src, role: 'original' as ImageRole, alt: list[i].name.replace(/\.[^.]+$/, '')}));
      change(p => (p.projectId === id ? {...p, images: [...p.images, ...add]} : p));
    } catch (e) { if (s === session.current) setErr(e instanceof Error && e.message === 'PHOTO_TOO_LARGE' ? '사진 한 장은 20MB 이하로 올려 주세요.' : '사진을 읽지 못했습니다.'); }
    finally { setAdding(false); }
  }
  async function exportFiles(kind: 'jpg' | 'png' | 'video') {
    if (!page || exporting) return;
    const moving = motionSections(page);
    const target = moving.includes(sel) ? sel : moving[0];
    if (kind === 'video' && !target) return;
    const ctl = new AbortController();
    exportAbort.current = ctl;
    const label = kind.toUpperCase();
    setErr('');
    setNotice('');
    setExporting(kind === 'video' ? '영상 만드는 중' : `${label} 만드는 중`);
    try {
      if (kind === 'video') {
        const {video, still} = await exportSectionMotion(page, target, ctl.signal, (d, t) => {
          setExporting(d === t ? '영상 녹화 중' : `영상 프레임 ${Math.round(d / t * 100)}%`);
        });
        if (Reflect.get(window, 'AiadcastNative')) {
          await exportBatch([video], 'save', ctl.signal);
          ctl.signal.throwIfAborted();
          await exportBatch([still], 'save', ctl.signal);
        } else {
          await exportBatch([video, still], 'save', ctl.signal, true);
        }
        const block = page.blocks.find(b => b.id === target)!;
        setNotice(`${blockLabels[block.type]} 구역 영상과 정지 이미지를 저장했습니다`);
      } else {
        const files = await exportImages(page, kind, ctl.signal, (d, t) => {
          setExporting(`${label} 만드는 중 ${d}/${t}`);
        });
        await exportBatch(files, 'save', ctl.signal, true);
        setNotice(`${label} ${files.length}장을 저장했습니다`);
      }
    } catch (e) {
      if (!ctl.signal.aborted) {
        setErr(e instanceof Error && e.message === 'VIDEO_UNSUPPORTED'
          ? '이 브라우저는 영상 저장을 지원하지 않습니다. 크롬에서 다시 시도해 주세요.'
          : '내보내기를 완료하지 못했습니다. 다시 시도해 주세요.');
      }
    } finally {
      if (exportAbort.current === ctl) {
        exportAbort.current = undefined;
        setExporting('');
      }
    }
  }
  const used = (id: string) => JSON.stringify(page?.blocks ?? []).includes(`"${id}"`);
  const fileName = (suffix: string) => `${(page?.product.name || 'detail-page').replace(/[\\/:*?"<>|\s]+/g, '-')}-${suffix}.html`;

  if (view === 'new') return <div className="dps"><NewPage onCancel={() => setView('list')} onCreate={(p, note) => { begin(p, undefined, true); setView('edit'); if (!note) return; const s = session.current, e = edits.current; void savePage(scope, p, note).then(r => { if (s !== session.current) return; setRecord(r); if (e === edits.current) setDirty(false); setNotice(`${note} 결과를 이 기기에 저장했습니다`); }).catch(() => {}); }}/></div>;
  if (view === 'list' || !page) return <div className="dps"><section className="dps-home">
    <h2>상세페이지 만들기</h2>
    <p className="dps-lede">쿠팡·스마트스토어에 올릴 상세페이지를 만들고, 구역별로 고치고, 무료 분위기 효과를 고를 수 있습니다.</p>
    <button className="dps-primary" onClick={() => setView('new')}><FilePlus2 size={18}/>새 상세페이지</button>
    {err && <p role="alert" className="dps-error">{err}</p>}
    <ul className="dps-saved">{list.map(s => <li key={s.id}><button onClick={() => void open(s.id)}><strong>{s.name}</strong><span>{new Date(s.updatedAt).toLocaleString('ko-KR')} · 버전 {s.versions}개</span></button>
      <button aria-label={`${s.name} 삭제`} onClick={() => { if (confirm('이 상세페이지를 이 기기에서 지울까요?')) void removePage(scope, s.id).then(() => listPages(scope)).then(setList); }}><Trash2 size={16}/></button></li>)}</ul>
    {!list.length && <p className="dps-hint">아직 저장한 상세페이지가 없습니다.</p>}
  </section></div>;

  const block = page.blocks.find(b => b.id === sel);
  return <div className="dps dps-edit">
    <header className="dps-bar">
      <button className="dps-back" onClick={leave}><ArrowLeft size={16}/>목록</button>
      <strong className="dps-name">{page.product.name || '이름 없는 상세페이지'}{dirty && <em> · 저장 안 됨</em>}</strong>
      <select aria-label="디자인 테마" value={page.theme} onChange={e => change(p => ({...p, theme: e.target.value as ThemeName}))}>{(Object.keys(themes) as ThemeName[]).map(t => <option key={t} value={t}>{themeLabels[t]}</option>)}</select>
      {record && record.versions.length > 1 && <label className="dps-versions"><History size={15}/><select aria-label="이전 버전" value="" onChange={e => { const v = record.versions[Number(e.target.value)]; if (v && (!dirty || confirm('지금 수정한 내용 대신 이 버전을 열까요?'))) { session.current++; edits.current++; setPage(structuredClone(v.page)); setDirty(true); } }}>
        <option value="">이전 버전</option>{record.versions.map((v, i) => <option key={v.at} value={i}>{new Date(v.at).toLocaleString('ko-KR')} · {v.note}</option>)}</select></label>}
      <button className="dps-primary" disabled={saving} onClick={() => void save()}><Save size={16}/>저장</button>
      <button className="dps-secondary" disabled={!!exporting} onClick={() => void exportFiles('jpg')}><FileImage size={16}/>JPG 받기</button>
      <button className="dps-secondary" disabled={!!exporting} onClick={() => void exportFiles('png')}><FileImage size={16}/>PNG 받기</button>
      <button className="dps-secondary" disabled={!!exporting || !motionSections(page).length || !videoMime()} title={motionSections(page).length ? '선택한 구역(또는 첫 화면)의 움직임을 영상으로 저장합니다' : '움직이는 구역이 없습니다'} onClick={() => void exportFiles('video')}><Film size={16}/>{motionSections(page).includes(sel) ? '이 구역 영상' : '첫 화면 영상'}</button>
      <button className="dps-secondary" onClick={() => download(renderDetailPage(page, {mode: 'live'}), fileName('web'))}><Download size={16}/>HTML 받기 (움직임)</button>
      <button className="dps-secondary" onClick={() => download(renderDetailPage(page, {mode: 'static'}), fileName('static'))}><Download size={16}/>HTML 받기 (정지)</button>
    </header>
    {exporting && <p role="status" className="dps-notice">{exporting} · 기기 안에서 만들며 크레딧이 들지 않습니다</p>}
    {(notice || err) && <p role={err ? 'alert' : 'status'} className={err ? 'dps-error' : 'dps-notice'}>{err || notice}</p>}
    <div className="dps-body">
      <Preview page={page} issues={issues}/>
      <aside className="dps-side">
        <nav className="dps-tabs" aria-label="편집 메뉴">{([['blocks', '구역'], ['product', '상품 정보'], ['photos', '사진'], ['check', errors ? `고칠 곳 ${errors}` : '점검 ✓']] as const).map(([id, l]) =>
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{l}</button>)}</nav>
        {tab === 'blocks' && <>
          <ol className="dps-blocks">{page.blocks.map((b, i) => <li key={b.id} aria-current={b.id === sel || undefined}>
            <button className="dps-block" onClick={() => setSel(b.id)}><span className={`dps-stage ${stageOf[b.type]}`}>{stageLabels[stageOf[b.type]]}</span>{blockLabels[b.type]}<small>{(b.title?.[0] ?? '').replace(/\[\[|\]\]|\*\*/g, '')}</small><Pencil size={14} aria-hidden="true"/></button>
            <button aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14}/></button>
            <button aria-label="아래로" disabled={i === page.blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14}/></button></li>)}</ol>
          <p className="dps-hint">구역을 누르면 아래에서 문구·사진·효과를 고칠 수 있습니다. 화살표로 순서를 바꿉니다.</p>
          {block && <BlockEditor key={block.id} page={page} block={block} update={updateBlock}/>}
        </>}
        {tab === 'product' && <div className="dps-block-editor">
          <label className="dps-field">상품명<input value={page.product.name} onChange={e => change(p => ({...p, product: {...p.product, name: e.target.value}}))}/></label>
          <label className="dps-field">영문·브랜드 표기<input value={page.product.brandLine ?? ''} onChange={e => change(p => ({...p, product: {...p.product, brandLine: e.target.value || undefined}}))}/></label>
          {(['price', 'delivery', 'badge', 'url'] as const).map(k => <label key={k} className="dps-field">{({price: '판매가 (원)', delivery: '배송', badge: '가격 옆 배지', url: '구매 링크 (https)'})[k]}
            <input value={page.product.offer[k] == null ? '' : String(page.product.offer[k])} onChange={e => change(p => ({...p, product: {...p.product, offer: {...p.product.offer, [k]: k === 'price' ? (e.target.value.replace(/[^\d]/g, '') ? Number(e.target.value.replace(/[^\d]/g, '')) : null) : e.target.value || null}}}))}/></label>)}
          <fieldset className="dps-list"><legend>상품 정보 표</legend>{page.product.facts.map((f, i) => <div key={f.key} className="dps-row">
            <input aria-label="항목" value={f.label} onChange={e => change(p => ({...p, product: {...p.product, facts: p.product.facts.map((x, j) => j === i ? {...x, label: e.target.value} : x)}}))}/>
            <input aria-label="값" value={f.value ?? ''} placeholder="판매자 입력" onChange={e => change(p => ({...p, product: {...p.product, facts: p.product.facts.map((x, j) => j === i ? {...x, value: e.target.value || null} : x)}}))}/></div>)}
            <button className="dps-link" onClick={() => change(p => ({...p, product: {...p.product, facts: [...p.product.facts, {key: `f${Date.now().toString(36)}`, label: '', value: null, source: '판매자 입력'}]}}))}>+ 항목 추가</button></fieldset>
          <fieldset className="dps-list"><legend>교환·반품 등 안내</legend>{page.product.offer.policies.map((f, i) => <div key={i} className="dps-row">
            <input aria-label="항목" value={f.label} onChange={e => change(p => ({...p, product: {...p.product, offer: {...p.product.offer, policies: p.product.offer.policies.map((x, j) => j === i ? {...x, label: e.target.value} : x)}}}))}/>
            <input aria-label="값" value={f.value ?? ''} placeholder="판매자 입력" onChange={e => change(p => ({...p, product: {...p.product, offer: {...p.product.offer, policies: p.product.offer.policies.map((x, j) => j === i ? {...x, value: e.target.value || null} : x)}}}))}/></div>)}</fieldset>
          <p className="dps-hint">구매 후기는 실제 주문과 연결된 후기만 보여 줍니다. 연결 전에는 후기 구역이 빈 안내로 남습니다.</p>
        </div>}
        {tab === 'photos' && <div className="dps-block-editor">
          {page.images.map(im => <div key={im.id} className="dps-photo-row"><img src={im.src} alt=""/>
            <div><input aria-label="사진 설명" value={im.alt} onChange={e => change(p => ({...p, images: p.images.map(x => x.id === im.id ? {...x, alt: e.target.value} : x)}))}/>
              <select aria-label="사진 종류" value={im.role} onChange={e => change(p => ({...p, images: p.images.map(x => x.id === im.id ? {...x, role: e.target.value as ImageRole} : x)}))}>{roleLabels.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <button aria-label="사진 지우기" disabled={used(im.id)} title={used(im.id) ? '구역에서 쓰는 사진입니다' : ''} onClick={() => change(p => ({...p, images: p.images.filter(x => x.id !== im.id)}))}><Trash2 size={15}/></button></div>)}
          <button className="dps-secondary" disabled={adding} onClick={() => addPhoto.current?.click()}><ImagePlus size={16}/>{adding ? '사진 줄이는 중' : '사진 추가'}</button>
          <input ref={addPhoto} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => { void addImages(e.target.files); e.target.value = ''; }}/>
          {sceneImagesEnabled && <ScenePanel key={page.projectId} page={page} onAdd={(src, alt) => {
            const id = `s${Date.now().toString(36)}`;
            change(p => ({...p, images: [...p.images, {id, src, role: 'scene', alt}]}));
            setSceneAdded(id);
          }}/>}
          {sceneAdded && page.images.some(i => i.id === sceneAdded) && <p role="status" className="dps-notice">연출 장면을 추가했습니다.
            <button className="dps-link" onClick={() => { change(p => ({...p, blocks: p.blocks.map(b => b.type === 'hero' ? {...b, variant: 'scene', image: sceneAdded} : b)})); setSceneAdded(''); setNotice('첫 화면 사진을 바꿨습니다. 저장을 눌러 주세요.'); }}>첫 화면에 쓰기</button></p>}
        </div>}
        {tab === 'check' && <ul className="dps-issues">{issues.length ? issues.map((i, n) => <li key={n} className={i.level}><button onClick={() => { const b = page.blocks.find(x => x.id === i.block || x.type === i.block); if (b) { setSel(b.id); setTab('blocks'); } }}>
          <b>{i.level === 'error' ? '수정 필요' : '판매자 확인'}</b>{i.message}</button></li>) : <li className="ok">문제가 없습니다.</li>}</ul>}
      </aside>
    </div>
  </div>;
}
