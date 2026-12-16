import {publication} from './publication.ts';
import {isDisplay} from './display-editorial.ts';
import {renderDetailPage, type RenderOptions} from './render.ts';
import {seriesFrames} from './shoot.ts';
import {planEdition,storyFor} from './campaign-layout.ts';
import type {buildPlanRequest} from './ai-plan.ts';
import type {Block,DetailPage} from './schema.ts';

const WIDTH = 860;
const LONG_MAX_HEIGHT = 15000;
const XHTML = 'http://www.w3.org/1999/xhtml';

type ImageFormat = 'png' | 'jpg';
type VideoExtension = 'mp4' | 'webm';
type Mounted = {doc: Document; dispose: () => void};

export type ExportProgress = (done: number, total: number) => void;

/** 파일 이름에 상품명을 넣지 않는다. 같은 작업의 파일에는 같은 시각을 넘긴다. */
export function exportFileName(
  suffix: string,
  extension: ImageFormat | VideoExtension,
  date = new Date(),
): string {
  const stamp = date.toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const slug = suffix.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `aiadcast-detail-${stamp}-${slug || 'section'}.${extension}`;
}


export async function mount(html: string, signal: AbortSignal, width = WIDTH): Promise<Mounted> {
  signal.throwIfAborted();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:1200px;border:0;visibility:hidden`;
  const dispose = () => frame.remove();

  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        clearTimeout(timer);
        frame.removeEventListener('load', loaded);
        signal.removeEventListener('abort', aborted);
        if (error === undefined) resolve();
        else reject(error);
      };
      const loaded = () => finish();
      const aborted = () => finish(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
      const timer = setTimeout(() => finish(Error('EXPORT_LOAD_TIMEOUT')), 20000);
      frame.addEventListener('load', loaded, {once: true});
      signal.addEventListener('abort', aborted, {once: true});
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    signal.throwIfAborted();
    const doc = frame.contentDocument!;
    await Promise.all(Array.from(doc.images, img => img.decode().catch(() => undefined)));
    await doc.fonts.ready;
    signal.throwIfAborted();
    return {doc, dispose};
  } catch (error) {
    dispose();
    throw error;
  }
}

function sectionSvgParts(doc: Document, section: HTMLElement, w: number, h: number) {
  const serializer = new XMLSerializer();
  const styles = Array.from(doc.querySelectorAll('style'), el => serializer.serializeToString(el)).join('');
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><html xmlns="${XHTML}"><head>${styles}`;
  const tail = `</head><body xmlns="${XHTML}" class="${doc.body.className}" style="margin:0;background:transparent"><div id="page" class="page" style="margin:0">${serializer.serializeToString(section)}</div></body></html></foreignObject></svg>`;
  return {head, tail};
}

export async function svgImage(svg: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'sync';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  return img;
}

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', {alpha: false});
  if (!g) throw Error('NO_CANVAS');
  return {c, g};
}

export function paint(g: CanvasRenderingContext2D, img: CanvasImageSource, background = '#fff') {
  g.fillStyle = background;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.drawImage(img, 0, 0);
}

const imageMime = (format: ImageFormat) => format === 'png' ? 'image/png' : 'image/jpeg';

export function encode(c: HTMLCanvasElement, format: ImageFormat, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const mime = imageMime(format);
    c.toBlob(blob => {
      if (blob?.type === mime) resolve(blob);
      else reject(Error('ENCODE_FAILED'));
    }, mime, format === 'jpg' ? quality : undefined);
  });
}

const sectionId = (section: HTMLElement) => section.dataset.section?.replace(/^\d+-/, '');
const sectionsIn = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>('#page > section'));
const sectionHeight = (section: HTMLElement) => Math.max(1, Math.ceil(section.getBoundingClientRect().height));
const rasterHeight = (height: number, width: number) => Math.ceil(height * width / WIDTH);

function findSection(doc: Document, blockId: string): HTMLElement {
  const section = sectionsIn(doc).find(el => sectionId(el) === blockId);
  if (!section) throw Error('SECTION_NOT_FOUND');
  return section;
}

export async function rasterSection(doc: Document, section: HTMLElement, signal: AbortSignal, width = WIDTH) {
  signal.throwIfAborted();
  const h = sectionHeight(section);
  const {head, tail} = sectionSvgParts(doc, section, WIDTH, h);
  const outH = rasterHeight(h, width);
  const scaled = width === WIDTH ? head : head.replace('width="'+WIDTH+'" height="'+h+'"',
    'width="'+width+'" height="'+outH+'" viewBox="0 0 '+WIDTH+' '+h+'" preserveAspectRatio="none"');
  // After rounding CSS pixels to 1080 px, the last scanline can reveal the
  // dark page behind a pale guide. Extend the section colour to the canvas edge.
  const guide=section.querySelector('.size-guide');
  const paper=section.querySelector('.pub');
  const bg=paper||guide ? doc.defaultView?.getComputedStyle(paper??section).backgroundColor : undefined;
  const img = await svgImage(scaled + (paper?'<style>#page,.folio{background:transparent}</style>':guide?'<style>#page{background:transparent}</style>':'') + tail);
  signal.throwIfAborted();
  const {c, g} = canvas(width, outH);
  paint(g, img, bg);
  return c;
}

/** 정지 모드에서 구역별 이미지와, 캔버스 한도 안에 있으면 전체 이미지를 만든다. */
export async function exportImages(
  page: DetailPage,
  format: ImageFormat,
  signal: AbortSignal,
  onProgress?: ExportProgress,
  fonts?: RenderOptions['fonts'],
): Promise<File[]> {
  const date = new Date();
  const m = await mount(renderDetailPage(page, {mode: 'static', fonts, hideEmpty: true, readable: true}), signal);
  try {
    const {doc} = m;
    const root = doc.getElementById('page')!;
    const sections = sectionsIn(doc).filter(section=>section.offsetHeight>0);
    const hd = page.beautyStyle || page.productCampaign;
    const width = hd ? 1080 : WIDTH;
    // For extended campaigns, fit the actual exported sections, including each
    // section's rounding to whole pixels. Use the same edges for both neighbours.
    const extended = page.campaign && (page.images.length > 6 || !!page.campaign.frames);
    const edges = [0];
    if (extended) {
      for (const section of sections) {
        edges.push(edges[edges.length - 1] + rasterHeight(sectionHeight(section), width));
      }
    }
    const height = extended ? edges[sections.length] : rasterHeight(root.offsetHeight, width);
    const limit = hd ? 16384 : LONG_MAX_HEIGHT;
    // Keep long exports within the device pixel budget. Section files always stay full size.
    const preferredWidth = height*width>16_000_000 && hd ? WIDTH : width;
    // A ten-shot campaign plus specs may exceed the height cap even at 860px.
    // Fit the composite to the same cap, retaining every full-resolution section.
    const longWidth = extended && height > 0
      ? Math.min(preferredWidth, Math.floor(limit * width / height)) : preferredWidth;
    const longHeight = extended ? Math.round(height * longWidth / width) : rasterHeight(root.offsetHeight, longWidth);
    const tops = extended ? edges.map(y => Math.round(y * longWidth / width))
      : [...sections.map(s => Math.round((s.offsetTop - root.offsetTop) * longWidth / WIDTH)), longHeight];
    const long = longHeight > 0 && longHeight <= limit ? canvas(longWidth, longHeight) : null;
    if (long) {
      long.g.fillStyle = '#fff';
      long.g.fillRect(0, 0, longWidth, longHeight);
    }

    for (const image of Array.from(doc.images)) {
      if (!image.naturalWidth) throw Error('EXPORT_IMAGE_UNAVAILABLE');
    }
    const files: File[] = [];
    const type = imageMime(format);
    for (const [i, section] of sections.entries()) {
      const c = await rasterSection(doc, section, signal, width);
      const order = String(i + 1).padStart(2, '0');
      const name = exportFileName(`${order}-${sectionId(section) ?? 'section'}`, format, date);
      files.push(new File([await encode(c, format)], name, {type}));
      if(long){
        long.g.drawImage(c, 0, tops[i], longWidth, tops[i + 1] - tops[i]);
      }
      c.width=1;
      onProgress?.(i + 1, sections.length);
    }
    signal.throwIfAborted();
    if (long) {
      files.unshift(new File([await encode(long.c, format, hd ? 0.94 : 0.88)], exportFileName('00-full', format, date), {type}));
    }
    signal.throwIfAborted();
    return files;
  } finally {
    m.dispose();
  }
}

export function exportJpgs(page: DetailPage, signal: AbortSignal, onProgress?: ExportProgress, fonts?: RenderOptions['fonts']): Promise<File[]> {
  return exportImages(page, 'jpg', signal, onProgress, fonts);
}

export function motionSections(page: DetailPage): string[] {
  return page.blocks.filter(block => {
    switch (block.type) {
      case 'scenes': case 'demo': return true;
      case 'hero': return Boolean(block.image && (block.variant === 'scene' || page.productCampaign || page.campaign) && block.motion !== 'none');
      case 'buy':
      case 'outro': return Boolean(block.fx && block.fx!=='none');
      default: return false;
    }
  }).map(block => block.id);
}

export function videoMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return undefined;
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find(mime => MediaRecorder.isTypeSupported(mime));
}

/**
 * 그림(SVG 이미지) 안에서는 CSS 애니메이션이 시간 0에 멈춘 채로 그려진다(Chrome).
 * 그래서 실제 문서에서 애니메이션을 시각 t로 옮긴 뒤 계산된 값(transform·opacity 등)을 읽어 고정 스타일로 넣는다.
 * 가상 요소(::before/::after) 애니메이션도 같은 방식으로 고정한다.
 */
function frameFreezer(doc: Document, section: HTMLElement) {
  const win = doc.defaultView!;
  type Group = {el: Element; pseudo: string; props: Set<string>; anims: Animation[]};
  const groups = new Map<string, Group>();
  let next = 0;
  const kebab = (p: string) => p.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
  for (const a of doc.getAnimations()) {
    const eff = a.effect as KeyframeEffect | null;
    const el = eff?.target;
    if (!eff || !el || !section.contains(el)) continue;
    const pseudo = eff.pseudoElement ?? '';
    const marker = (el as HTMLElement).dataset.xf ??= String(next++);
    const key = marker + pseudo;
    const g = groups.get(key) ?? {el, pseudo, props: new Set<string>(), anims: []};
    for (const k of eff.getKeyframes()) for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) g.props.add(kebab(p));
    g.anims.push(a);
    groups.set(key, g);
  }
  for (const g of groups.values()) for (const a of g.anims) a.pause();
  return (t: number) => {
    const rules: string[] = [];
    for (const g of groups.values()) {
      for (const a of g.anims) a.currentTime = t * 1000;
      const cs = win.getComputedStyle(g.el, g.pseudo || null);
      const decl = [...g.props].map(p => `${p}:${cs.getPropertyValue(p)}!important`).join(';');
      rules.push(`[data-xf="${(g.el as HTMLElement).dataset.xf}"]${g.pseudo}{${decl};animation:none!important}`);
    }
    return `<style>${rules.join('')}</style>`;
  };
}

async function renderVideo(
  page: DetailPage,
  blockId: string,
  mime: string,
  signal: AbortSignal,
  onProgress?: ExportProgress,
  fps = 24,
  options: RenderOptions = {},
): Promise<Blob> {
  const m = await mount(renderDetailPage(page, {...options, mode: 'live', forceMotion: true}), signal);
  const blobs: Blob[] = [];
  let h: number;
  try {
    const section = findSection(m.doc, blockId);
    section.classList.add('run');
    const minimum = page.blocks.some(block => block.id === blockId && block.type === 'demo') ? 4 : 3;
    const seconds = Math.min(section.dataset.motion === 'scenes' ? 16 : 6, Math.max(minimum, Number(section.dataset.seconds) || 4));
    const frames = Math.round(seconds * fps);
    // H.264는 짝수 높이가 필요하다. 내림으로 마지막 줄을 자르지 않는다.
    h = Math.ceil(sectionHeight(section) / 2) * 2;
    const freeze = frameFreezer(m.doc, section);
    const {head, tail} = sectionSvgParts(m.doc, section, WIDTH, h);
    const {c, g} = canvas(WIDTH, h);

    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const img = await svgImage(head + freeze(i / fps) + tail);
      signal.throwIfAborted();
      paint(g, img, '#000');
      blobs.push(await encode(c, 'jpg', 0.86));
      onProgress?.(i + 1, frames + 1);
    }
  } finally {
    m.dispose();
  }
  onProgress?.(blobs.length + 1, blobs.length + 1);
  // Some WebViews advertise hardware AVC and emit no frames. Retry the same
  // rendered frames with software VP8; never repeat a generation or an abort.
  try {
    return await record(blobs, WIDTH, h, fps, mime, signal);
  } catch (error) {
    signal.throwIfAborted();
    const fallback = 'video/webm;codecs=vp8';
    if (mime === fallback || !MediaRecorder.isTypeSupported(fallback)) throw error;
    return record(blobs, WIDTH, h, fps, fallback, signal);
  }
}

async function makeVideo(
  page: DetailPage,
  blockId: string,
  mime: string,
  date: Date,
  signal: AbortSignal,
  onProgress?: ExportProgress,
  fps = 24,
  options: RenderOptions = {},
): Promise<File> {
  const blob = await renderVideo(page, blockId, mime, signal, onProgress, fps, options);
  signal.throwIfAborted();
  const ext = blob.type.startsWith('video/mp4') ? 'mp4' : 'webm';
  return new File([blob], exportFileName(blockId, ext, date), {type: `video/${ext}`});
}

export async function exportSectionVideo(
  page: DetailPage,
  blockId: string,
  signal: AbortSignal,
  onProgress?: ExportProgress,
  fps = 24,
  options: RenderOptions = {},
): Promise<File> {
  const mime = videoMime();
  if (!mime) throw Error('VIDEO_UNSUPPORTED');
  return makeVideo(page, blockId, mime, new Date(), signal, onProgress, fps, options);
}

export async function exportSectionMotion(
  page: DetailPage,
  blockId: string,
  signal: AbortSignal,
  onProgress?: ExportProgress,
): Promise<{video: File; still: File}> {
  const mime = videoMime();
  if (!mime) throw Error('VIDEO_UNSUPPORTED');

  const date = new Date();
  const m = await mount(renderDetailPage(page, {mode: 'static'}), signal);
  let stillBlob: Blob;
  try {
    const c = await rasterSection(m.doc, findSection(m.doc, blockId), signal);
    stillBlob = await encode(c, 'png');
  } finally {
    m.dispose();
  }

  const video = await makeVideo(page, blockId, mime, date, signal, onProgress);
  const stillName = video.name.replace(/\.(?:mp4|webm)$/, '-still.png');
  return {video, still: new File([stillBlob], stillName, {type: 'image/png'})};
}

/** 오디오 트랙 없이, 미리 그린 프레임을 캔버스에서 재생해 녹화한다. */
export async function record(
  frames: Blob[],
  w: number,
  h: number,
  fps: number,
  mime: string,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  const {c, g} = canvas(w, h);
  const ahead = new Map<number, Promise<ImageBitmap>>();
  const bitmap = (i: number): Promise<ImageBitmap> => {
    let pending = ahead.get(i);
    if (!pending) {
      pending = createImageBitmap(frames[i]);
      // 앞서 푸는 프레임은 실제 재생 시 건너뛸 수 있다.
      void pending.catch(() => undefined);
      ahead.set(i, pending);
    }
    return pending;
  };
  const release = (i: number) => {
    const pending = ahead.get(i);
    ahead.delete(i);
    void pending?.then(image => image.close(), () => undefined);
  };

  const stream = c.captureStream(fps);
  try {
    const rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 6_000_000});
    for (let i = 0; i < Math.min(4, frames.length); i++) bitmap(i);
    const first = await bitmap(0);
    signal.throwIfAborted();

    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      let finished = false;
      const cleanup = () => {
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        rec.ondataavailable = null;
        rec.onerror = null;
        rec.onstop = null;
      };
      const fail = (error: unknown) => {
        if (finished) return;
        cleanup();
        if (rec.state !== 'inactive') {
          try { rec.stop(); } catch { /* 정리 중 이미 종료된 경우 */ }
        }
        reject(error);
      };
      const abort = () => fail(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
      signal.addEventListener('abort', abort, {once: true});

      rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      rec.onerror = () => fail(Error('RECORDING_FAILED'));
      rec.onstop = () => {
        if (!chunks.length) return fail(Error('RECORDING_FAILED'));
        cleanup();
        resolve(new Blob(chunks, {type: rec.mimeType || mime}));
      };

      try {
        rec.start(250);
        g.drawImage(first, 0, 0);
      } catch (error) {
        fail(error);
        return;
      }

      const start = performance.now();
      const frameMs = 1000 / fps;
      let shown = 0;
      const tick = async () => {
        if (finished) return;
        try {
          const elapsed = performance.now() - start;
          const i = Math.min(frames.length - 1, Math.floor(elapsed / frameMs));
          if (i !== shown) {
            const image = await bitmap(i);
            if (finished) return;
            g.drawImage(image, 0, 0);
            for (const k of ahead.keys()) if (k < i) release(k);
            for (let k = i + 1; k < Math.min(i + 5, frames.length); k++) bitmap(k);
            shown = i;
          }
          if (elapsed >= frames.length * frameMs) rec.stop();
          else timer = setTimeout(() => void tick(), frameMs / 2);
        } catch (error) {
          fail(error);
        }
      };
      timer = setTimeout(() => void tick(), frameMs / 2);
    });
  } finally {
    stream.getTracks().forEach(track => track.stop());
    for (const i of ahead.keys()) release(i);
  }
}

// One small proof, made with the same section renderer and generated photos
// as download. This travels in the existing editorial call, never to storage.
// WebViews without SVG foreignObject support can still use the reviewed photos.
export async function layoutProof(input:Awaited<ReturnType<typeof buildPlanRequest>>,signal:AbortSignal,fonts:RenderOptions['fonts']) {
  const d=input.campaign?.direction;
  if(!d?.concept || input.photos.length!==d.shots.length || input.photos.some(p=>p.role!=='scene' || p.text))return;
  const frames=seriesFrames(d);
  if(!frames)return;
  const story=storyFor(d.category,d.makeName?d.subject:d.item,d.story);
  const blocks:Block[]=[{id:'hero',type:'hero',variant:'scene',image:input.photos[0].id,title:[d.concept.headline]}];
  for(const [i,shot] of d.shots.entries())if(i>0){
    blocks.push({type:'empathy',id:'frame-'+i,image:input.photos[i].id,title:[shot.label],answer:shot.benefit?[shot.benefit]:[],pains:[]});
  }
  if(input.facts.length)blocks.push({type:'spec',id:'spec',title:['상품 정보']});
  blocks.push({type:'buy',id:'buy',title:[d.item]});
  const page:DetailPage={projectId:input.requestId,version:1,productCampaign:true,theme:'ivory-gold',
    product:{id:input.requestId,name:d.item,category:d.category,brandLine:d.brand,facts:input.facts,offer:{...input.offer,policies:[]},reviews:[]},
    campaign:{editorial:true,publication:publication(d),display:isDisplay(d),look:d.look,palette:d.palette,roles:d.shots.map(s=>s.role),frames,edition:planEdition(story,d.shots)},
    images:input.photos.map(p=>({...p,alt:p.alt??''})),blocks};
  let mounted:Mounted|undefined;
  try{
    mounted=await mount(renderDetailPage(page,{mode:'static',fonts,hideEmpty:true,readable:true}),signal);
    const doc=mounted.doc;
    const sections=sectionsIn(doc);
    const width=220;
    const total=sections.reduce((n,s)=>n+rasterHeight(sectionHeight(s),width),0);
    const columns=Math.max(1,Math.ceil(total/1840));
    if(columns>4)return;
    const {c,g}=canvas(columns*width,Math.ceil(total/columns));
    g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
    let cursor=0;
    for(const s of sections){
      const part=await rasterSection(doc,s,signal,width);
      // Slice a single continuous page top to bottom, then left to right.
      for(let offset=0;offset<part.height;){
        const y=cursor%c.height, h=Math.min(part.height-offset,c.height-y);
        g.drawImage(part,0,offset,width,h,Math.floor(cursor/c.height)*width,y,width,h);
        cursor+=h;offset+=h;
      }
      part.width=part.height=1;
    }
    const data=c.toDataURL('image/jpeg',.78);
    return data.startsWith('data:image/jpeg;base64,') && data.length<=480000 ? data : undefined;
  }catch{
    signal.throwIfAborted();
    return;
  }finally{mounted?.dispose();}
}
