import {readNativeVersion} from './app-version';
import {useEffect, useRef, useState} from 'react';
import {AiContentReport} from './AiContentReport';
import {ArrowLeft, Download, ImagePlus, Minus, PencilLine, Plus, RefreshCw, Sparkles, Type, X} from 'lucide-react';
import {exportBatch, hasNativeExport} from './batch-export';
import {canExportVideo} from './native-video-export';
import {forgetScreen,rememberScreen,screenMemory} from './screen-memory';
import {storageNamespace} from './beta-session';
import {ApiRequestFailure} from './generation-client';
import {
  dataUrlBlob, deleteProject, listSummaries, readProject, newProjectId, newRequestId, orderPlan, orderSection, preparePhoto,
  recoverPlan, recoverSection, saveProject, studioAvailability, StudioError, studioErrorLine, stitch,
  type StudioAvailability, type StudioCopy, type StudioProject, type StudioShot,
} from './detail-studio/client';
import {DetailStudioMotion, motionWaiting, recommendedMotions} from './DetailStudioMotion';
import {PosterEditor} from './PosterEditor';
import type {PosterEdits} from './poster-edits';
import {bakeSection, sectionSource, splitFor, splitSection} from './detail-studio/section-edit';
import {motionPageFiles} from './detail-studio/motion-page';
import {small} from './motion-library';
import {KeptNotice} from './ServerResults';
import {savedToPhone} from './server-results';
import './detail-studio.css';

// 상세페이지 스튜디오(AI 완성형)
// ① 사진·상품명·설명 → ② AI 기획(디자인 시스템·섹션·문구) → ③ 섹션마다 글자까지 완성된 디자인 이미지
// → ④ 섹션별 문구 수정·다시 만들기, 영상으로 만들기 → ⑤ 쇼핑몰용 긴 이미지와 섹션별 JPG 저장.

// 길이는 세 가지만. 우리 섹션 1장은 제목·사진·수치가 다 들어간 완성 화면이라 다른 앱의 2~3섹션 분량이다.
const LENGTHS = [{label: '짧게', sections: 6}, {label: '기본', sections: 10}, {label: '길게', sections: 14}];
const PARALLEL = 3;
/** 섹션 이미지가 하나라도 바뀌면 달라지는 표시. */
const pageMark = (p: StudioProject) => p.shots.map(x => (x.image?.length ?? 0) + (x.image?.slice(-24) ?? '')).join('|');
const NATIVE_NAME = /^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/;
const MAX_FILES = 12; // 서버 한도(STUDIO_MAX_PHOTOS)와 같게

/** openId: 내 프로젝트에서 연 상세페이지. onBack: 그 화면으로 돌아가기. */
export function DetailStudio({openId, onBack}: {openId?: string; onBack?: () => void} = {}) {
  const scope = storageNamespace();
  const [quote, setQuote] = useState<StudioAvailability>();
  const [view, setView] = useState<'page' | 'edit'>('edit');
  const [project, setProject] = useState<StudioProject>();
  const [photos, setPhotos] = useState<string[][]>([]);
  const [name, setName] = useState('');
  const [nameMode, setNameMode] = useState<'given' | 'ai'>('given');
  const [description, setDescription] = useState('');
  const [request, setRequest] = useState('');
  const [price, setPrice] = useState('');
  const [style, setStyle] = useState('');
  const [category, setCategory] = useState('');
  const [options, setOptions] = useState('');
  const [more, setMore] = useState(false);
  const [count, setCount] = useState(10);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<number>();
  const [textEdit, setTextEdit] = useState<number>();
  const [splitting, setSplitting] = useState<number>();
  const splitBusy = useRef(false);
  const [saving, setSaving] = useState(false);
  // 저장 진행·결과는 저장 버튼 바로 위에 보여 준다(화면 맨 위 알림은 버튼을 누른 위치에서 보이지 않는다).
  const [saveProgress, setSaveProgress] = useState<{done: number; total: number}>();
  const [saveResult, setSaveResult] = useState<{ok: boolean; text: string}>();
  const abort = useRef<AbortController>(undefined);
  const live = useRef<StudioProject>(undefined);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void studioAvailability().then(setQuote);
    const load = new AbortController();
    void (async () => {
      if (openId) {
        const found = await readProject(scope, openId);
        if (load.signal.aborted) return;
        if (found) open(found); else setError('이 상세페이지를 찾지 못했어요. 다른 기기나 브라우저에서 만든 것일 수 있어요.');
        return;
      }
      // 다른 화면에 갔다가 돌아오면 빈 입력 칸이 아니라 만들던(만든) 상세페이지를 다시 연다.
      const before = screenMemory('detail-page'), left = before && await readProject(scope, before.id);
      if (load.signal.aborted || live.current) return;
      if (left) { open(left); if (before.view === 'page' || before.view === 'edit') setView(before.view); return; }
      const pending = (await listSummaries(scope, undefined, load.signal)).find(p => p.unfinished);
      const unfinished = pending && await readProject(scope, pending.id);
      // 목록을 읽는 사이 새로 만들기를 시작했으면 그 작업을 덮지 않는다.
      if (unfinished && !load.signal.aborted && !live.current) void resume(unfinished);
    })().catch(() => undefined);
    return () => { load.abort(); abort.current?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => { if (project && !openId) rememberScreen('detail-page', project.id, view); }, [project?.id, view, openId]);

  // 항상 최신 프로젝트를 저장한다(여러 섹션이 동시에 끝나도 덮어쓰지 않게 live ref 사용).
  function update(change: (p: StudioProject) => StudioProject) {
    const next = change(live.current!);
    live.current = next;
    setProject(next);
    void saveProject(next).catch(() => undefined);
    return next;
  }
  function setShot(i: number, change: Partial<StudioShot>) {
    return update(p => ({...p, shots: p.shots.map((s, j) => j === i ? {...s, ...change} : s)}));
  }

  const planCredits = quote?.planCredits ?? 5, sectionCredits = quote?.sectionCredits ?? 5;
  const total = planCredits + count * sectionCredits;
  const flatPhotos = photos.flat();
  
  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError('');
    const room = MAX_FILES - photos.length;
    const picked = [...list].filter(f => f.type.startsWith('image/')).slice(0, room);
    for (const f of picked) {
      try {
        const parts = await preparePhoto(f);
        setPhotos(prev => [...prev, parts]);
      } catch { setError('사진을 읽지 못했어요. 다른 사진을 골라 주세요.'); }
    }
  }

  async function paintAll(p: StudioProject, signal: AbortSignal) {
    let next = 0;
    const todo = p.shots.map((s, i) => ({s, i})).filter(({s}) => s.state !== 'done').map(({i}) => i);
    const worker = async () => {
      for (;;) {
        const i = todo[next++];
        if (i === undefined) return;
        await paint(i, signal);
      }
    };
    await Promise.all(Array.from({length: PARALLEL}, worker));
  }

  async function paint(i: number, signal: AbortSignal, fix = '') {
    const current = live.current!.shots[i];
    // 진행 중이던 주문은 같은 번호로 결과만 다시 받는다.
    const resuming = current.state === 'running' && current.requestId && !fix;
    const requestId = resuming ? current.requestId! : newRequestId('dss');
    setShot(i, {state: 'running', requestId, error: undefined});
    try {
      const painted = resuming
        ? await recoverSection(requestId, signal)
        : await orderSection(live.current!, i, requestId, sectionCredits, signal, fix);
      const old = live.current!.shots[i];
      setShot(i, {state: 'done', image: painted.image, textCheck: painted.textCheck, problems: painted.problems, split: undefined,
        history: old.image ? [old.image, ...(old.history ?? [])].slice(0, 3) : old.history});
    } catch (e) {
      if (signal.aborted) return;
      setShot(i, {state: 'failed', error: e instanceof StudioError ? e.code : 'STUDIO_FAILED'});
    }
  }

  const missing = [flatPhotos.length ? '' : '사진', nameMode === 'ai' || name.trim() ? '' : '상품명'].filter(Boolean);
  async function make() {
    if (phase) return;
    if (missing.length) {
      setError(missing.join('과 ') + '을 넣어 주세요.');
      (missing[0] === '사진' ? document.querySelector<HTMLElement>('.dst-drop, .dst-add') : document.querySelector<HTMLElement>('.dst-name'))?.focus();
      return;
    }
    // 화면을 연 뒤 로그인·충전했을 수 있으니 누를 때 다시 확인한다. 서버가 판단하는 것은 주문 응답(오류 코드)으로 알려 준다.
    setError(''); setNotice(''); setPhase('주문을 준비하고 있어요');
    const fresh = await studioAvailability();
    setPhase(''); setQuote(fresh);
    if (fresh.reason === 'login') { setError(studioErrorLine('AUTH_REQUIRED')); return; }
    const need = (fresh.planCredits ?? 5) + count * (fresh.sectionCredits ?? 5);
    if (!fresh.unlimited && fresh.balance != null && fresh.balance < need) {
      setError(`크레딧이 부족해요. 필요 ${need} · 보유 ${fresh.balance}크레딧. 충전하거나 섹션 수를 줄여 주세요.`); return;
    }
    const ctl = new AbortController(); abort.current = ctl;
    const p: StudioProject = {
      id: newProjectId(), scope, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      input: {productName: name.trim(), nameMode, description: [category.trim() && '카테고리: ' + category.trim(), options.trim() && '옵션: ' + options.trim(), description.trim(), request.trim() && '추가 요청: ' + request.trim()].filter(Boolean).join('\n'), price: price.trim(), style: style.trim(), sections: count},
      photos: flatPhotos.slice(0, 12).map((src, i) => ({id: 'p' + (i + 1), src})), shots: [],
      planRequestId: newRequestId('dsp'),
    };
    live.current = p; setProject(p);
    await saveProject(p).catch(() => undefined);
    await run(p, ctl.signal, true);
  }

  /** 저장된 상세페이지 열기: 진행 중이던 주문만 이어 받고, 실패한 섹션을 저절로 다시 만들지는 않는다(추가 차감 없음). */
  function open(p: StudioProject) {
    if (!p.plan || p.shots.some(s => s.state === 'running')) { void resume(p); return; }
    live.current = p; setProject(p);
    setView(p.shots.some(s => s.state === 'done') ? 'page' : 'edit');
  }

  async function resume(p: StudioProject) {
    const ctl = new AbortController(); abort.current = ctl;
    live.current = p; setProject(p);
    await run(p, ctl.signal, false);
  }

  async function run(p: StudioProject, signal: AbortSignal, fresh: boolean) {
    try {
      if (!p.plan) {
        setPhase('AI가 사진과 자료를 읽고 페이지를 기획하고 있어요 (1~2분)');
        const plan = fresh
          ? await orderPlan(p, p.planRequestId!, planCredits, signal, s => setPhase(`AI가 사진과 자료를 읽고 페이지를 기획하고 있어요 · ${s}초`))
          : await recoverPlan(p.planRequestId!, signal);
        p = update(x => ({...x, plan, shots: plan.sections.map(() => ({state: 'idle'}))}));
      }
      setPhase('섹션 디자인을 만들고 있어요');
      await paintAll(p, signal);
      const failedShots = live.current!.shots.filter(s => s.state === 'failed'), failed = failedShots.length;
      // 모두 같은 이유로 실패했으면(예: AI 서비스 한도) 그 이유를 한 번만 빨간 글씨로 알린다.
      const codes = new Set(failedShots.map(s => s.error ?? 'STUDIO_FAILED'));
      if (failed && failed === live.current!.shots.length && codes.size === 1) setError(studioErrorLine([...codes][0]));
      else if (failed) setError(`${failed}개 섹션을 만들지 못했어요. 해당 섹션의 다시 만들기를 눌러 주세요. 실패한 섹션은 차감되지 않아요.`);
      else if (!signal.aborted) { setView('page'); setNotice('완성됐어요. 내 프로젝트 → 상세페이지에 저장돼 있어요.'); }
    } catch (e) {
      if (signal.aborted) return;
      const code = e instanceof StudioError ? e.code : 'STUDIO_FAILED';
      setError(studioErrorLine(code));
      if (!live.current?.plan && ['NO_TEST_CREDITS', 'INSUFFICIENT_CREDITS', 'INVALID_DETAIL_PAGE_REQUEST', 'DETAIL_PAGE_PRICE_CHANGED', 'DETAIL_PAGE_UNAVAILABLE',
        'AUTH_REQUIRED', 'PHOTOS_TOO_LARGE', 'ORDER_NOT_RECEIVED', 'CREDIT_RESERVATION_FAILED', 'IDEMPOTENCY_CONFLICT'].includes(code)) {
        void deleteProject(live.current!).catch(() => undefined);
        setProject(undefined); live.current = undefined; forgetScreen('detail-page');
      }
    } finally {
      setPhase('');
    }
  }

  async function redo(i: number, fix: string) {
    const shot = live.current?.shots[i];
    if (shot?.image && motionWaiting(shot.image, shot.motion) && !window.confirm('이 섹션 영상을 아직 받지 않았어요. 섹션을 다시 만들면 그 영상은 이전 디자인으로 되돌려야 받을 수 있어요. 계속할까요?')) return;
    const ctl = new AbortController(); abort.current = ctl;
    setEditing(undefined); setError(''); setSaveResult(undefined);
    await paint(i, ctl.signal, fix);
  }

  function editCopy(i: number, copy: StudioCopy) {
    update(p => ({...p, plan: {...p.plan!, sections: p.plan!.sections.map((s, j) => j === i ? {...s, copy} : s)}}));
  }

  function restore(i: number, image: string) {
    const s = live.current!.shots[i];
    setShot(i, {image, history: [s.image!, ...(s.history ?? []).filter(h => h !== image)].slice(0, 3)});
  }

  /** 글자를 직접 고치는 화면. 처음 열 때 한 번만 글자를 나누고(무료), 그다음부터는 바로 열린다. */
  async function openText(i: number) {
    const shot = live.current?.shots[i];
    if (!shot?.image || splitBusy.current) return;
    if (motionWaiting(shot.image, shot.motion)) { setError('이 섹션의 영상을 먼저 받은 뒤 글자를 고쳐 주세요.'); return; }
    setError(''); setEditing(undefined); setSaveResult(undefined);
    if (splitFor(shot)) { setTextEdit(i); return; }
    const image = shot.image, ctl = new AbortController();
    abort.current = ctl; splitBusy.current = true; setSplitting(i);
    try {
      const split = await splitSection(image, ctl.signal);
      if (ctl.signal.aborted || live.current?.shots[i]?.image !== image) return;
      await setShot(i, {split}); setTextEdit(i);
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof ApiRequestFailure && e.code === 'MOTION_PROPOSAL_LIMIT'
        ? '오늘 글자를 나눌 수 있는 횟수를 모두 썼어요. 내일 다시 하거나 수정하기로 다시 만들어 주세요.'
        : '글자를 나누지 못했어요. 차감된 크레딧은 없어요. 잠시 뒤 다시 눌러 주세요.');
    } finally { splitBusy.current = false; setSplitting(undefined); }
  }
  async function saveText(i: number, edits: PosterEdits) {
    setTextEdit(undefined);
    const shot = live.current?.shots[i], split = shot && splitFor(shot);
    if (!shot?.image || !split) return;
    try {
      const image = await bakeSection(split, edits);
      if (live.current?.shots[i]?.image !== shot.image) return;
      // 고치기 전 이미지는 이전 버전에 남긴다. 다시 고칠 때는 늘 그 원본에서 시작한다.
      const history = [split.base, ...(shot.history ?? []).filter(h => h !== split.base && h !== image)].slice(0, 3);
      setShot(i, {image, split: {...split, edits, result: image}, ...(image === split.base ? {} : {history})});
    } catch { setError('고친 글자를 저장하지 못했어요. 다시 눌러 주세요.'); }
  }

  async function download() {
    const p = live.current;
    if (!p || saving) return;
    const parts = (p.plan?.sections ?? []).flatMap((sec, i) => {
      const shot = p.shots[i];
      return shot?.state === 'done' && shot.image ? [{title: sec.title, image: shot.image, motion: shot.motion}] : [];
    });
    if (!parts.length) return;
    setSaving(true); setNotice(''); setSaveResult(undefined); setSaveProgress(undefined);
    const ctl = new AbortController();
    const native = hasNativeExport(), videoOk = canExportVideo();
    let saved = 0;
    try {
      const {files, motions, sections} = await motionPageFiles(p.plan?.productName ?? p.input.productName, parts, {
        batch: crypto.randomUUID().replace(/-/g, '').slice(0, 8), html: !native, signal: ctl.signal,
        onProgress: (d, t) => setPhase(`움직이는 이미지(GIF)로 바꾸는 중 ${d}/${t}`)});
      setPhase('');
      if (native) {
        // 앱 사진첩 저장은 한 번에 영상 1개까지라 영상은 따로 저장한다.
        // 앱(사진첩) 저장은 이름이 aiadcast-<8자리>-<두 자리>.jpg 꼴인 사진·영상만 받는다. GIF는 저장하지 않고(영상이 대신 저장됨), 긴 이미지는 00번으로 저장한다.
        const nativeFiles = files.map(f => f.name.endsWith('-00-full.jpg') ? new File([f], f.name.replace('-00-full.jpg', '-00.jpg'), {type: f.type}) : f)
          // 영상(-NN-motion.mp4)은 저장 통로가 aiadcast-<8자리>-01.mp4로 이름을 바꿔 한 개씩 보낸다.
          // 영상 저장을 못 하는 옛 앱(빌드 123 이하)에는 사진만 보낸다.
          .filter(f => f.type.startsWith('video/') ? videoOk : NATIVE_NAME.test(f.name));
        const still = nativeFiles.filter(f => !f.type.startsWith('video/')), videos = nativeFiles.filter(f => f.type.startsWith('video/'));
        const total = nativeFiles.length;
        setSaveProgress({done: 0, total});
        // 10장 묶음마다 앱이 사진첩에 넣는다. 화면의 숫자는 앱에 넘긴 파일 수다.
        const batches = [...Array.from({length: Math.ceil(still.length / 10)}, (_, k) => still.slice(k * 10, k * 10 + 10)), ...videos.map(v => [v])];
        // 앱은 시작·파일마다·마무리 때 한 번씩 응답한다. 응답 수로 앱이 받은 파일 수를 센다(저장 통로 코드는 보호 파일이라 건드리지 않음).
        let replies = 0, batchSize = 0;
        const counted = (e: Event) => { if ((e as CustomEvent).detail?.ok) setSaveProgress({done: saved + Math.max(0, Math.min(batchSize, ++replies - 1)), total}); };
        window.addEventListener('aiadcast-batch-export', counted);
        try {
          for (const group of batches) {
            replies = 0; batchSize = group.length;
            await exportBatch(group, 'save', ctl.signal);
            saved += group.length;
          }
        } finally { window.removeEventListener('aiadcast-batch-export', counted); }
      } else await exportBatch(files, 'save', ctl.signal, true);
      const text = motions
        ? `모션 상세페이지를 ${native ? '사진첩에 저장했어요' : '압축 파일로 받았어요'}. 섹션 ${sections}장 + 움직이는 이미지(GIF) ${motions}개${native ? (videoOk ? ' + 영상' : ' (이 앱 버전은 영상을 사진첩에 저장하지 못해요. 앱을 업데이트하면 영상도 저장돼요)') : ', 영상이 재생되는 웹페이지(detail-page.html)와 올리는 순서 안내(upload-guide.txt)'}가 들어 있어요.`
        : `쇼핑몰용 긴 이미지 1장과 섹션 ${sections}장을 ${native ? '사진첩에 저장했어요.' : '압축 파일로 받았어요.'}`;
      savedToPhone(p.id, pageMark(p));
      setSaveResult({ok: true, text: native ? text + ' 갤러리의 aiadcast 앨범에서 볼 수 있어요.' : text});
    } catch (e) {
      setPhase('');
      const code = e instanceof Error && /^[A-Z_]+$/.test(e.message) ? e.message : 'SAVE_FAILED';
      // 원인 확인용: 앱이 응답하지 않음(EXPORT_TIMEOUT)/거절(EXPORT_FAILED), 앱 연결 스크립트 유무, 앱 버전.
      const w = window as Window & {__aiadcastNativeDownloads?: boolean};
      const app = native ? ` · 앱 ${readNativeVersion()?.versionName ?? '버전 없음'} · 연결 ${w.__aiadcastNativeDownloads ? '있음' : '없음'}` : '';
      const text = (saved ? `먼저 ${saved}장은 사진첩에 저장했어요. 나머지를 저장하지 못했어요.` : '저장하지 못했어요.') + ` 다시 눌러 주세요. (코드: ${code}${app})`;
      setSaveResult({ok: false, text});
    }
    finally { setSaving(false); setSaveProgress(undefined); }
  }

  function reset() {
    abort.current?.abort(); forgetScreen('detail-page');
    setProject(undefined); live.current = undefined; setEditing(undefined);
    setError(''); setNotice(''); setPhase(''); setView('edit'); setSaveResult(undefined);
    onBack?.();
  }

  // ───────────── 결과 화면 ─────────────
  if (project) {
    const plan = project.plan;
    const done = project.shots.filter(s => s.state === 'done').length;
    // 모든 섹션이 완성됐을 때만 긴 이미지를 서버에 맡긴다. 이미지가 바뀌면 새 완성본으로 본다.
    const finishedMark = plan && done === plan.sections.length && !phase ? pageMark(project) : '';
    const suggested = plan?.facts.filter(f => f.source === 'suggested') ?? [];
    return <div className="dst">
      <div className="dst-top">
        <button type="button" className="dst-back" onClick={reset} aria-label="처음으로"><ArrowLeft size={20}/></button>
        <div>
          <h1>{plan ? (plan.brand ? plan.brand + ' ' : '') + plan.productName : project.input.productName || '새 상세페이지'}</h1>
          {plan && <p className="dst-lead">{done}/{plan.sections.length} 섹션 완성{project.shots.some(x => x.motion) ? ` · 모션 ${project.shots.filter(x => x.motion).length}개` : ''}</p>}
        </div>
      </div>
      {phase && <div role="status" className="dst-progress"><span className="dst-spin"/>{phase}</div>}
      {error && <p role="alert" className="dst-error">{error}</p>}
      {notice && <p role="status" className="dst-notice">{notice}</p>}
      {plan && done > 0 && <div className="dst-view" role="group" aria-label="보기">
        <button type="button" aria-pressed={view === 'page'} onClick={() => setView('page')}>완성본 보기</button>
        <button type="button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>섹션 고치기</button>
      </div>}
      {plan && view === 'page' && done > 0 && <div className="dst-full" aria-label="완성된 상세페이지">
        {plan.sections.map((s, i) => {
          const shot = project.shots[i];
          if (shot.state !== 'done' || !shot.image) return null;
          return <div key={i}>
            <img src={shot.image} alt={s.title}/>
            {shot.motion && <MotionVideo video={shot.motion} label={s.title + ' 모션'}/>}
          </div>;
        })}
      </div>}
      {view === 'edit' && suggested.length > 0 && <div className="dst-facts">
        <strong>AI가 제안한 수치예요. 실제와 다르면 해당 섹션의 문구를 고쳐 주세요.</strong>
        <ul>{suggested.map((f, i) => <li key={i}>{f.text}</li>)}</ul>
      </div>}
      {plan && view === 'edit' && <div className="dst-page">
        {plan.sections.map((s, i) => {
          const shot = project.shots[i];
          return <section key={i} className="dst-section" data-state={shot.state}>
            {shot.image
              ? <img src={shot.image} alt={s.title} style={{aspectRatio: s.size.replace('x', '/')}}/>
              : <div className="dst-placeholder" style={{aspectRatio: s.size.replace('x', '/')}}>
                  {shot.state === 'running' ? <><span className="dst-spin"/>{i + 1}. {s.title} 만드는 중</> :
                    shot.state === 'failed' ? <>{i + 1}. {s.title}<small>{studioErrorLine(shot.error ?? 'STUDIO_FAILED')}</small></> : <>{i + 1}. {s.title} 대기 중</>}
                </div>}
            {shot.state === 'running' && shot.image && <div className="dst-overlay"><span className="dst-spin"/>다시 만드는 중</div>}
            {shot.textCheck === 'review' && shot.state === 'done' && <p className="dst-warn">글자가 지정 문구와 다를 수 있어요. 확인 후 필요하면 다시 만들어 주세요.</p>}
            <div className="dst-tools">
              <span>{i + 1}. {s.title}</span>
              <button type="button" disabled={shot.state === 'running'} onClick={() => setEditing(editing === i ? undefined : i)}><PencilLine size={16}/>수정하기</button>
              {shot.state === 'done' && shot.image && (quote?.textEdit || splitFor(shot)) && <button type="button" disabled={splitting !== undefined || editing === i} onClick={() => void openText(i)}><Type size={16}/>{splitting === i ? '글자 나누는 중 · 30초쯤' : '글자 직접 고치기 · 무료'}</button>}
              <button type="button" disabled={shot.state === 'running' || !!phase && shot.state === 'idle'} onClick={() => void redo(i, '')}><RefreshCw size={16}/>다시 만들기</button>
              {shot.state === 'done' && shot.image && <DetailStudioMotion image={shot.image} section={s} productName={plan.productName} recommended={recommendedMotions(plan.sections).includes(i)}
                photos={s.refs.map(id => project.photos.find(p => p.id === id)?.src).filter((src): src is string => !!src)}
                motion={shot.motion} onVideo={video => setShot(i, {motion: video})} onRemove={() => setShot(i, {motion: undefined})}/>}
            </div>
            {(shot.history?.length ?? 0) > 0 && <div className="dst-history">
              <span>이전 버전</span>
              {shot.history!.map((h, k) => <button type="button" key={k} onClick={() => restore(i, h)}><img src={h} alt={`이전 버전 ${k + 1}`}/></button>)}
            </div>}
            {editing === i && <SectionEditor copy={s.copy} credits={sectionCredits} onCancel={() => setEditing(undefined)}
              onSave={(copy, fix) => { editCopy(i, copy); void redo(i, fix); }}/>}
            {textEdit === i && splitFor(shot) && <PosterEditor named still={shot.split!} load={() => sectionSource(shot.split!)} texts={shot.split!.blocks.map(b => b.text)}
              edits={shot.image === shot.split!.result ? shot.split!.edits : undefined} done={false} onSave={edits => void saveText(i, edits)} onClose={() => setTextEdit(undefined)}/>}
          </section>;
        })}
      </div>}
      {plan && done > 0 && <AiContentReport area="상세페이지" reference={project.id} count={plan.sections.length}/>}
      {plan && done > 0 && <div className="dst-bar">
        <button type="button" className="dst-primary" disabled={saving || !!phase} onClick={() => void download()}>
          <Download size={18}/>{saving ? (saveProgress ? `사진첩에 저장하는 중 ${saveProgress.done}/${saveProgress.total}` : '저장 준비 중') : hasNativeExport() ? '휴대폰에 저장' : project.shots.some(x => x.state === 'done' && x.motion) ? '모션 상세페이지 받기' : '이미지로 받기'}
        </button>
        {finishedMark && <KeptNotice made={{id: project.id, kind: 'detail', name: plan.productName, mark: finishedMark,
          file: () => stitch(project.shots.map(x => x.image!)), thumb: () => dataUrlBlob(project.shots[0].image!).then(small)}}/>}
        {saveResult && !saving && <p role={saveResult.ok ? 'status' : 'alert'} className={saveResult.ok ? 'dst-save-ok' : 'dst-save-fail'}>{saveResult.text}</p>}
      </div>}
    </div>;
  }

  // ───────────── 입력 화면 ─────────────
  // 앱의 다른 만들기 화면(광고 이미지·캐러셀)과 같은 틀: 번호 단계 · 흰 선택 버튼 · 아래 검은 버튼 하나.
  return <div className="dst dst-form">
    <div className="dst-head">
      <h1>상세페이지 만들기</h1>
      <p>사진과 상품명만 있으면 돼요</p>
    </div>
    <section className="dst-step">
      <h2><span>1</span>사진 첨부{photos.length > 0 && <small>{photos.length}/{MAX_FILES}</small>}</h2>
      {photos.length === 0
        ? <button type="button" className="dst-drop" onClick={() => file.current?.click()}>
            <ImagePlus size={30} strokeWidth={1.6} aria-hidden="true"/>
            <span className="dst-attach">사진 첨부</span>
            <small>상품 · 모델 · 상세페이지 캡처</small>
          </button>
        : <div className="dst-photos">
            {photos.map((parts, i) => <div className="dst-thumb" key={i}>
              <img src={parts[0]} alt={`사진 ${i + 1}`}/>
              <button type="button" aria-label="사진 빼기" onClick={() => setPhotos(prev => prev.filter((_, j) => j !== i))}><X size={14}/></button>
            </div>)}
            {photos.length < MAX_FILES && <button type="button" className="dst-add" aria-label="사진 추가" onClick={() => file.current?.click()}><Plus size={22}/></button>}
          </div>}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={e => { void addFiles(e.target.files); e.target.value = ''; }}/>
    </section>
    <section className="dst-step">
      <h2><span>2</span>상품 정보</h2>
      <div className="dst-choice" role="group" aria-label="상품명 정하기">
        <button type="button" aria-pressed={nameMode === 'given'} onClick={() => setNameMode('given')}>직접 입력</button>
        <button type="button" aria-pressed={nameMode === 'ai'} onClick={() => setNameMode('ai')}>AI가 짓기</button>
      </div>
      {nameMode === 'given' && <input className="dst-input dst-name" aria-label="상품명" value={name} maxLength={160} placeholder="상품명을 입력해 주세요" onChange={e => { setName(e.target.value); setError(''); }}/>}
      <label className="dst-field">상세설명
        <textarea rows={4} maxLength={4500} value={description} onChange={e => setDescription(e.target.value)} placeholder="예: 끈적임 없는 수분 크림, 50ml"/>
      </label>
      <p className="dst-field-note">특징·성분·수치를 단어로 적어도 좋아요. 비워 두면 사진을 보고 만들어요.</p>
      <label className="dst-field">추가 요청
        <textarea rows={2} maxLength={800} value={request} onChange={e => setRequest(e.target.value)} placeholder="예: 성분을 크게 강조해 주세요"/>
      </label>
    </section>
    <section className="dst-step">
      <h2><span>3</span>길이</h2>
      <div className="dst-choice dst-length" role="radiogroup" aria-label="상세페이지 길이">
        {LENGTHS.map(l => <button type="button" role="radio" key={l.sections} aria-checked={count === l.sections}
          aria-label={`${l.label} ${l.sections}섹션 · ${planCredits + l.sections * sectionCredits}크레딧`} onClick={() => setCount(l.sections)}>
          <strong>{l.label}</strong><span>{l.sections}섹션</span>
        </button>)}
      </div>
    </section>
    <section className="dst-step">
      <button type="button" className="dst-more" aria-expanded={more} onClick={() => setMore(m => !m)}>
        <span>4</span>추가 정보<small>선택</small>{more ? <Minus size={18}/> : <Plus size={18}/>}
      </button>
      {more && <div className="dst-more-body">
        <div className="dst-row">
          <label className="dst-field">카테고리<input className="dst-input" value={category} maxLength={60} placeholder="예: 스킨케어" onChange={e => setCategory(e.target.value)}/></label>
          <label className="dst-field">판매가<input className="dst-input" value={price} maxLength={60} placeholder="예: 29,800원" onChange={e => setPrice(e.target.value)}/></label>
        </div>
        <div className="dst-row">
          <label className="dst-field">옵션<input className="dst-input" value={options} maxLength={300} placeholder="예: 블랙 / 화이트" onChange={e => setOptions(e.target.value)}/></label>
          <label className="dst-field">분위기<input className="dst-input" value={style} maxLength={600} placeholder="예: 밝고 고급스럽게" onChange={e => setStyle(e.target.value)}/></label>
        </div>
      </div>}
    </section>
    {error && <p role="alert" className="dst-error">{error}</p>}
    {quote?.reason === 'login' && <p className="dst-hint">로그인한 뒤 만들 수 있어요.</p>}
    <div className="dst-bar">
      <button type="button" className="dst-primary" aria-busy={!!phase} disabled={!!phase} onClick={() => void make()}>
        {phase ? <><span className="dst-spin" aria-hidden="true"/>주문하고 있어요</> : <><Sparkles size={18}/>상세페이지 만들기 · {total}크레딧</>}
      </button>
    </div>
  </div>;
}

function SectionEditor({copy, credits, onSave, onCancel}: {copy: StudioCopy; credits: number; onSave: (c: StudioCopy, fix: string) => void; onCancel: () => void}) {
  const [c, setC] = useState(copy);
  const [fix, setFix] = useState('');
  const field = (key: 'tag' | 'headline' | 'sub' | 'body' | 'footnote', label: string, rows = 1) =>
    (copy[key] || key === 'headline' || key === 'sub') && <label className="dst-field">{label}
      {rows > 1 ? <textarea rows={rows} value={c[key]} onChange={e => setC({...c, [key]: e.target.value})}/> :
        <input className="dst-input" value={c[key]} onChange={e => setC({...c, [key]: e.target.value})}/>}
    </label>;
  return <div className="dst-editor">
    {field('tag', '영문 태그')}
    {field('headline', '제목 (줄바꿈 가능)', 2)}
    {field('sub', '부제목')}
    {field('body', '본문', 3)}
    {c.items.length > 0 && <div className="dst-items">
      <span className="dst-field">항목·수치</span>
      {c.items.map((it, k) => <div key={k} className="dst-item">
        <input value={it.label} placeholder="이름" onChange={e => setC({...c, items: c.items.map((x, j) => j === k ? {...x, label: e.target.value} : x)})}/>
        <input value={it.value} placeholder="수치" onChange={e => setC({...c, items: c.items.map((x, j) => j === k ? {...x, value: e.target.value} : x)})}/>
        <input value={it.text} placeholder="설명" onChange={e => setC({...c, items: c.items.map((x, j) => j === k ? {...x, text: e.target.value} : x)})}/>
        <button type="button" aria-label="항목 빼기" onClick={() => setC({...c, items: c.items.filter((_, j) => j !== k)})}><X size={14}/></button>
      </div>)}
    </div>}
    {field('footnote', '각주', 2)}
    <label className="dst-field">그림 요청 <em>선택</em>
      <input className="dst-input" value={fix} maxLength={600} placeholder="예: 모델 없이 제품만, 배경을 더 밝게" onChange={e => setFix(e.target.value)}/>
    </label>
    <div className="dst-editor-actions">
      <button type="button" onClick={onCancel}>닫기</button>
      <button type="button" className="dst-primary dst-redo" aria-label={`이 섹션 다시 만들기 · ${credits}크레딧`} onClick={() => onSave(c, fix)}><span>이 섹션 다시 만들기</span><small>{credits}크레딧</small></button>
    </div>
  </div>;
}

function MotionVideo({video, label}: {video: Blob; label: string}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const u = URL.createObjectURL(video); setUrl(u); return () => URL.revokeObjectURL(u); }, [video]);
  return url ? <video src={url} autoPlay muted loop playsInline aria-label={label}/> : null;
}
