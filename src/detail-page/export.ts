import {renderDetailPage} from './render.ts';
import type {DetailPage} from './schema.ts';

// 상세페이지 내보내기(무료, 기기 안에서만 처리): 렌더된 페이지를 그대로 그림으로 옮긴다.
// - JPG: 정지 모드 페이지를 구역별 JPG + 전체 긴 JPG 로 만든다(쿠팡·스마트스토어 업로드용).
// - MP4: 움직이는 구역 하나를 프레임마다 시간을 고정해 그린 뒤 영상으로 녹화한다.
// 서버나 AI 를 부르지 않으므로 크레딧이 들지 않는다.

const WIDTH = 860;
const LONG_MAX_HEIGHT = 15000; // 휴대폰 캔버스 한도(약 1,670만 화소) 안쪽
const XHTML = 'http://www.w3.org/1999/xhtml';

type Mounted = {doc: Document; dispose: () => void};

async function mount(html: string, signal: AbortSignal): Promise<Mounted> {
  const frame = document.createElement('iframe');
  // 스크립트는 돌리지 않고(allow-scripts 없음) 크기·스타일만 읽는다
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;height:1200px;border:0;visibility:hidden`;
  const dispose = () => frame.remove();
  try {
    await new Promise<void>((ok, fail) => {
      frame.onload = () => ok();
      const t = setTimeout(() => fail(Error('EXPORT_LOAD_TIMEOUT')), 20000);
      frame.addEventListener('load', () => clearTimeout(t), {once: true});
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    signal.throwIfAborted();
    const doc = frame.contentDocument!;
    await Promise.all(Array.from(doc.images).map(im => im.decode().catch(() => undefined)));
    return {doc, dispose};
  } catch (e) { dispose(); throw e; }
}

const serializer = () => new XMLSerializer();
function styles(doc: Document) {
  const s = serializer();
  return Array.from(doc.querySelectorAll('style')).map(x => s.serializeToString(x)).join('');
}

/** 구역 하나를 SVG(foreignObject) 문자열 앞·뒤 조각으로 만든다. 가운데에 프레임별 스타일을 끼울 수 있다. */
function sectionSvgParts(doc: Document, section: HTMLElement, w: number, h: number) {
  const s = serializer();
  const bodyClass = doc.body.className;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><html xmlns="${XHTML}"><head>${styles(doc)}`;
  const tail = `</head><body xmlns="${XHTML}" class="${bodyClass}" style="margin:0;background:transparent"><div class="page" style="margin:0">${s.serializeToString(section)}</div></body></html></foreignObject></svg>`;
  return {head, tail};
}

async function svgImage(svg: string) {
  const img = new Image();
  img.decoding = 'sync';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  return img;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', {alpha: false});
  if (!g) throw Error('NO_CANVAS');
  return {c, g};
}

const jpeg = (c: HTMLCanvasElement, q = 0.9) => new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(Error('ENCODE_FAILED'))), 'image/jpeg', q));
// 파일 이름은 영문으로 둔다: 한글 이름은 일부 브라우저 다운로드와 zip 압축 해제에서 깨진다.
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const safeName = (_: string) => `aiadcast-detail-${stamp()}`;

export type ExportProgress = (done: number, total: number) => void;

/** 정지 모드 페이지를 구역별 JPG 와 전체 긴 JPG 로 만든다. */
export async function exportJpgs(page: DetailPage, signal: AbortSignal, onProgress?: ExportProgress): Promise<File[]> {
  const m = await mount(renderDetailPage(page, {mode: 'static'}), signal);
  try {
    const {doc} = m;
    const root = doc.getElementById('page')!;
    const sections = Array.from(root.querySelectorAll<HTMLElement>(':scope > section'));
    const base = safeName(page.product.name);
    const total = root.offsetHeight;
    const long = total <= LONG_MAX_HEIGHT ? canvas(WIDTH, total) : null;
    const files: File[] = [];
    for (const [i, sec] of sections.entries()) {
      signal.throwIfAborted();
      const h = Math.max(1, Math.ceil(sec.getBoundingClientRect().height));
      const {head, tail} = sectionSvgParts(doc, sec, WIDTH, h);
      const img = await svgImage(head + tail);
      const {c, g} = canvas(WIDTH, h);
      g.fillStyle = '#fff'; g.fillRect(0, 0, WIDTH, h);
      g.drawImage(img, 0, 0);
      files.push(new File([await jpeg(c)], `${base}-${String(i + 1).padStart(2, '0')}-${sec.dataset.section?.replace(/^\d+-/, '') ?? 'section'}.jpg`, {type: 'image/jpeg'}));
      long?.g.drawImage(c, 0, sec.offsetTop - root.offsetTop);
      onProgress?.(i + 1, sections.length);
    }
    if (long) files.unshift(new File([await jpeg(long.c, 0.88)], `${base}-00-full.jpg`, {type: 'image/jpeg'}));
    return files;
  } finally { m.dispose(); }
}

/** 움직이는 구역 목록(첫 화면, 구매 안내·마무리의 효과 등). */
export function motionSections(page: DetailPage) {
  return page.blocks.filter(b => b.type === 'hero' ? b.variant === 'scene' && b.motion !== 'none' : (b.type === 'buy' || b.type === 'outro') ? Boolean(b.fx) : false).map(b => b.id);
}

export function videoMime() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return undefined;
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(f => MediaRecorder.isTypeSupported(f));
}

const secondsOf = (v: string) => v.split(',').map(x => { const n = parseFloat(x); return x.trim().endsWith('ms') ? n / 1000 : n; });

/** 시각 t(초)에 모든 애니메이션을 멈춰 세운 스타일. 가상 요소(::before/::after)도 포함한다. */
function freezeRules(doc: Document, section: HTMLElement) {
  const win = doc.defaultView!;
  const targets: {sel: string; delays: number[]}[] = [];
  let n = 0;
  for (const el of [section, ...Array.from(section.querySelectorAll<HTMLElement>('*'))]) {
    for (const pseudo of ['', '::before', '::after']) {
      const cs = win.getComputedStyle(el, pseudo || null);
      if (!cs.animationName || cs.animationName === 'none') continue;
      if (!el.dataset.xf) el.dataset.xf = String(n++);
      targets.push({sel: `[data-xf="${el.dataset.xf}"]${pseudo}`, delays: secondsOf(cs.animationDelay)});
    }
  }
  return (t: number) => `<style>${targets.map(x => `${x.sel}{animation-play-state:paused!important;animation-delay:${x.delays.map(d => `${(d - t).toFixed(3)}s`).join(',')}!important}`).join('')}</style>`;
}

/** 움직이는 구역 하나를 MP4(지원 안 되는 브라우저는 WEBM)로 만든다. */
export async function exportSectionVideo(page: DetailPage, blockId: string, signal: AbortSignal, onProgress?: ExportProgress, fps = 24): Promise<File> {
  const mime = videoMime();
  if (!mime) throw Error('VIDEO_UNSUPPORTED');
  const m = await mount(renderDetailPage(page, {mode: 'live'}), signal);
  const blobs: Blob[] = [];
  let w = WIDTH, h = 0, seconds = 4;
  try {
    const {doc} = m;
    const sec = Array.from(doc.querySelectorAll<HTMLElement>('#page > section')).find(s => s.dataset.section?.replace(/^\d+-/, '') === blockId);
    if (!sec) throw Error('SECTION_NOT_FOUND');
    sec.classList.add('run');
    seconds = Math.min(6, Math.max(3, Number(sec.dataset.seconds) || 4));
    h = Math.ceil(sec.getBoundingClientRect().height);
    // H.264 는 가로·세로가 짝수여야 한다
    w -= w % 2; h -= h % 2;
    const freeze = freezeRules(doc, sec);
    const {head, tail} = sectionSvgParts(doc, sec, WIDTH, h);
    const frames = Math.round(seconds * fps);
    const {c, g} = canvas(w, h);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const img = await svgImage(head + freeze(i / fps) + tail);
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0);
      blobs.push(await jpeg(c, 0.86));
      onProgress?.(i + 1, frames + 1);
    }
  } finally { m.dispose(); }
  const file = await record(blobs, w, h, fps, mime, signal);
  onProgress?.(1, 1);
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  return new File([file], `${safeName(page.product.name)}-${blockId}.${ext}`, {type: ext === 'mp4' ? 'video/mp4' : 'video/webm'});
}

/** 미리 그린 프레임을 정해진 속도로 캔버스에 틀어 녹화한다. 몇 장씩만 미리 풀어 메모리를 아낀다. */
async function record(frames: Blob[], w: number, h: number, fps: number, mime: string, signal: AbortSignal): Promise<Blob> {
  const {c, g} = canvas(w, h);
  const stream = c.captureStream(fps);
  const rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 6_000_000});
  const chunks: Blob[] = [];
  const ahead = new Map<number, Promise<ImageBitmap>>();
  const bitmap = (i: number) => { if (!ahead.has(i) && i < frames.length) ahead.set(i, createImageBitmap(frames[i])); return ahead.get(i)!; };
  for (let i = 0; i < 4; i++) bitmap(i);
  g.drawImage(await bitmap(0), 0, 0);
  return new Promise<Blob>((ok, fail) => {
    const abort = () => { try { rec.stop(); } catch { /* 이미 멈춤 */ } fail(new DOMException('Cancelled', 'AbortError')); };
    signal.addEventListener('abort', abort, {once: true});
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onerror = () => fail(Error('RECORDING_FAILED'));
    rec.onstop = () => { signal.removeEventListener('abort', abort); stream.getTracks().forEach(t => t.stop()); if (!signal.aborted) chunks.length ? ok(new Blob(chunks, {type: rec.mimeType || mime})) : fail(Error('RECORDING_FAILED')); };
    rec.start(250);
    const start = performance.now();
    let shown = 0;
    const tick = async () => {
      if (signal.aborted) return;
      const i = Math.min(frames.length - 1, Math.floor((performance.now() - start) / 1000 * fps));
      if (i !== shown) {
        const bm = await bitmap(i); g.drawImage(bm, 0, 0);
        for (const [k, p] of ahead) if (k < i) { void p.then(b => b.close()); ahead.delete(k); }
        for (let k = i + 1; k < i + 5; k++) bitmap(k);
        shown = i;
      }
      if (performance.now() - start >= frames.length / fps * 1000) { rec.stop(); return; }
      setTimeout(() => void tick(), 1000 / fps / 2);
    };
    void tick();
  });
}
