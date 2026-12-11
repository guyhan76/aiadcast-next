import {CARD_H, CARD_W, SECONDS_PER_CARD, renderCards, type CardPage} from './cards.ts';
import {canvas, encode, mount, paint, record, svgImage, videoMime, type ExportProgress} from './export.ts';

// 카드형 상세페이지 내보내기: 카드별 PNG, 쿠팡·스마트스토어용 긴 JPG, 카드가 차례로 넘어가는 세로 영상.
// 파일 이름은 앱 저장 규칙(aiadcast-8자리-2자리.확장자)을 따른다. 이 규칙과 다르면 Android 앱이 저장을 거절한다.

export const IMAGE_W = 860;
export const VIDEO_W = 720;
const XHTML = 'http://www.w3.org/1999/xhtml';
const TRANSITION = 0.45;
const FPS = 24;

const heightAt = (w: number) => Math.round(CARD_H * w / CARD_W / 2) * 2;

export function batchName(batch: string, index: number, ext: 'png' | 'jpg' | 'mp4' | 'webm') {
  return `aiadcast-${batch}-${String(index).padStart(2, '0')}.${ext}`;
}
export const newBatchId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 8);

function svgParts(doc: Document, html: string, w: number, h: number) {
  const serializer = new XMLSerializer();
  const styles = Array.from(doc.querySelectorAll('style'), el => serializer.serializeToString(el)).join('');
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><html xmlns="${XHTML}"><head>${styles}`;
  const tail = `</head><body xmlns="${XHTML}" class="${doc.body.className}" style="margin:0"><main id="cards">${html}</main></body></html></foreignObject></svg>`;
  return {head, tail};
}
const cardsIn = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>('#cards > section'));

/** 영상은 프레임마다 사진을 다시 그리므로, 영상 폭에 맞게 줄인 사진을 쓴다. */
async function shrinkPhotos(page: CardPage, max: number): Promise<CardPage> {
  const photos = await Promise.all(page.photos.map(async p => {
    const img = new Image();
    img.src = p.src;
    try { await img.decode(); } catch { return p; }
    const scale = max / Math.max(img.naturalWidth, img.naturalHeight);
    if (scale >= 1) return p;
    const {c, g} = canvas(Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
    g.drawImage(img, 0, 0, c.width, c.height);
    return {...p, src: /^data:image\/png/.test(p.src) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9)};
  }));
  return {...page, photos};
}

/** 카드별 PNG 와 긴 JPG 한 장. 긴 JPG 가 첫 파일이다. */
export async function exportCardImages(page: CardPage, batch: string, signal: AbortSignal, onProgress?: ExportProgress): Promise<File[]> {
  const w = IMAGE_W, h = heightAt(w);
  const m = await mount(renderCards(page, {mode: 'static', width: w}), signal, w);
  try {
    const serializer = new XMLSerializer();
    const sections = cardsIn(m.doc);
    const total = sections.length + 1;
    const files: File[] = [];
    const long = canvas(w, h * sections.length);
    for (const [i, section] of sections.entries()) {
      signal.throwIfAborted();
      const {head, tail} = svgParts(m.doc, serializer.serializeToString(section), w, h);
      const img = await svgImage(head + tail);
      const {c, g} = canvas(w, h);
      paint(g, img);
      long.g.drawImage(c, 0, h * i);
      files.push(new File([await encode(c, 'png')], batchName(batch, i + 2, 'png'), {type: 'image/png'}));
      onProgress?.(i + 1, total);
    }
    const longFile = new File([await encode(long.c, 'jpg', 0.92)], batchName(batch, 1, 'jpg'), {type: 'image/jpeg'});
    onProgress?.(total, total);
    return [longFile, ...files];
  } finally {
    m.dispose();
  }
}

/** 카드 하나의 애니메이션을 시각 t 로 옮겨 계산된 값을 고정 스타일로 만든다(그림 안 CSS 애니메이션은 0초에 멈춰 그려지므로). */
function freezer(doc: Document, section: HTMLElement) {
  const win = doc.defaultView!;
  type Group = {el: HTMLElement; pseudo: string; props: Set<string>; anims: Animation[]; fx: boolean};
  const groups = new Map<string, Group>();
  const kebab = (p: string) => p.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
  let next = 0;
  for (const a of doc.getAnimations()) {
    const eff = a.effect as KeyframeEffect | null;
    const el = eff?.target as HTMLElement | null;
    if (!eff || !el || !section.contains(el)) continue;
    const pseudo = eff.pseudoElement ?? '';
    const key = (el.dataset.xf ??= `${section.dataset.card}-${next++}`) + pseudo;
    const g = groups.get(key) ?? {el, pseudo, props: new Set<string>(), anims: [], fx: !!el.closest('.fx')};
    for (const k of eff.getKeyframes()) for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) g.props.add(kebab(p));
    g.anims.push(a);
    a.pause();
    groups.set(key, g);
  }
  return (local: number, global: number) => {
    const rules: string[] = [];
    for (const g of groups.values()) {
      for (const a of g.anims) a.currentTime = (g.fx ? global : Math.max(0, local)) * 1000;
      const cs = win.getComputedStyle(g.el, g.pseudo || null);
      const decl = [...g.props].map(p => `${p}:${cs.getPropertyValue(p)}!important`).join(';');
      rules.push(`[data-xf="${g.el.dataset.xf}"]${g.pseudo}{${decl};animation:none!important}`);
    }
    return `<style>${rules.join('')}</style>`;
  };
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** 카드가 차례로 올라오며 넘어가는 세로 영상(카드당 3초). */
export async function exportCardVideo(page: CardPage, batch: string, signal: AbortSignal, onProgress?: ExportProgress): Promise<File> {
  const mime = videoMime();
  if (!mime) throw Error('VIDEO_UNSUPPORTED');
  const w = VIDEO_W, h = heightAt(w);
  const small = await shrinkPhotos(page, 1000);
  const m = await mount(renderCards(small, {mode: 'video', width: w}), signal, w);
  const frames: Blob[] = [];
  try {
    const serializer = new XMLSerializer();
    const sections = cardsIn(m.doc);
    const parts = sections.map(s => {
      const freeze = freezer(m.doc, s);
      const {head, tail} = svgParts(m.doc, '', w, h);
      return {freeze, head, body: serializer.serializeToString(s), tail};
    });
    const start = (k: number) => (k === 0 ? 0 : k * SECONDS_PER_CARD - TRANSITION);
    const seconds = sections.length * SECONDS_PER_CARD;
    const count = Math.round(seconds * FPS);
    const {c, g} = canvas(w, h);
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const t = i / FPS;
      // 지금 보이는 카드와, 넘어가는 중이면 다음 카드.
      let k = 0, offset = 0;
      for (let j = 1; j < sections.length; j++) if (t >= start(j)) { k = j - 1; offset = Math.min(1, (t - start(j)) / TRANSITION); }
      if (offset >= 1) { k += 1; offset = 0; }
      const y = Math.round(ease(offset) * h);
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      for (const [j, dy] of [[k, -y], [k + 1, h - y]] as const) {
        if (j >= parts.length || dy >= h || dy <= -h) continue;
        const p = parts[j];
        const img = await svgImage(p.head + p.freeze(t - start(j), t) + p.tail.replace('<main id="cards">', `<main id="cards">${p.body}`));
        g.drawImage(img, 0, dy);
      }
      frames.push(await encode(c, 'jpg', 0.88));
      onProgress?.(i + 1, count + 1);
    }
  } finally {
    m.dispose();
  }
  const blob = await record(frames, w, h, FPS, mime, signal);
  onProgress?.(1, 1);
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  return new File([blob], batchName(batch, 0, ext), {type: `video/${ext}`});
}
