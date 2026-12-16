import {localPhotoSource} from './edit-fields.ts';
import {renderSizeGuide,sizeGuideCss} from './size-guide-render.ts';
import {publicationCss} from './publication-render.ts';
import {campaignClass,campaignSection,campaignCss} from './campaign-render.ts';
import {productSection, productCss} from './product-render.ts';
import {beautyCss, beautySection} from './beauty-render.ts';
import type {
  AnglesBlock, Block, BuyBlock, DemoBlock, DetailPage, EmpathyBlock, FeatureBlock, FeaturesBlock, GalleryBlock, GlanceBlock,
  HeroBlock, OutroBlock, PageImage, ReviewsBlock, RichText, ScenesBlock, SpecBlock, StatsBlock, SwatchesBlock, Tone,
} from './schema.ts';
import {themes} from './themes.ts';
import {icon} from './icons.ts';
import {stageOf} from './flow.ts';
import {effectCss, effectLayer, drawsLayer} from './effects.ts';
import type {Issue} from './rules.ts';

// 데이터(DetailPage) → 860px 상세페이지 HTML.
// 레이아웃 수치는 보메로 18 기준 시안(2026-12-10 대표 전달)에서 그대로 가져왔다.
// 블록은 테마와 독립적이며, 같은 블록이 어떤 테마에서도 깨지지 않아야 한다.

import {editorialCss, splitIllustration} from './editorial.ts';

export type RenderOptions = {
  /** live: 모션 재생 / static: 쇼핑몰용 정지 이미지(모션 구간을 펼침) */
  mode?: 'live' | 'static';
  /** 검수 메모와 빈칸 안내를 보일지 (판매자 미리보기) */
  review?: boolean;
  /** 판매자가 채우지 않은 칸('판매자 입력', '가격 입력')을 그리지 않는다. 앱 미리보기·저장 이미지용 */
  hideEmpty?: boolean;
  /** 휴대폰에서 860px 페이지가 절반 이하로 줄어 보여도 읽히도록 본문·작은 글자를 키운다(앱 결과용) */
  readable?: boolean;
  issues?: Issue[];
  /** 글꼴 파일 위치. fonts.<weight> 에 data URL 을 넣으면 단일 파일이 된다 */
  fonts?: Partial<Record<400 | 500 | 700 | 800 | 900 | 'metric' | 'racing', string>>;
  /** 이미지 src 바꾸기 (상대경로 → data URL 등) */
  resolveImage?: (img: PageImage) => string;
  /** 영상 내보내기: 보는 기기의 '동작 줄이기' 설정과 상관없이 모션을 그린다(파일은 다른 사람이 본다) */
  forceMotion?: boolean;
};

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

/** [[강조 띠]], **강조색** → HTML */
export function rich(t: RichText): string {
  return esc(t).replace(/\[\[(.+?)\]\]/g, '<span class="mark">$1</span>').replace(/\*\*(.+?)\*\*/g, '<em>$1</em>');
}
const lines = (arr?: RichText[]) => (arr ?? []).map(rich).join('<br>');
const won = (n: number) => n.toLocaleString('ko-KR');
const slot = (label: string) => `<span class="slot">${esc(label)}</span>`;

type Ctx = {page: DetailPage; img: (id: string) => PageImage | undefined; src: (id: string) => string; opt: RenderOptions};

function toneOf(b: Block, i: number): Tone {
  if (b.tone) return b.tone;
  const dark: Block['type'][] = ['empathy', 'glance', 'features', 'scenes', 'outro'];
  if (b.type === 'hero') return b.variant === 'scene' ? 'dark' : 'light';
  if (b.type === 'buy') return 'dark';
  return dark.includes(b.type) ? 'dark' : i === 0 ? 'dark' : 'light';
}

const head = (b: Block, cls = 'h2', extraStyle = '') =>
  `${b.eyebrow ? `<p class="eyebrow">${esc(b.eyebrow)}</p>` : ''}${b.title?.length ? `<h2 class="${cls}"${extraStyle ? ` style="${extraStyle}"` : ''}>${lines(b.title)}</h2>` : ''}`;

function imgTag(c: Ctx, id: string, extra = '') {
  const im = c.img(id);
  if (!im) return '';
  const style = [im.focus ? `object-position:${im.focus}` : '', im.fit === 'contain' ? 'object-fit:contain' : ''].filter(Boolean).join(';');
  return `<img src="${esc(c.src(id))}" alt="${esc(im.alt)}"${style ? ` style="${style}"` : ''}${extra}>`;
}

function notesFor(c: Ctx, b: Block) {
  if (!c.opt.review) return '';
  const own = (c.opt.issues ?? []).filter(i => i.block === b.id || i.block === b.type);
  if (!own.length) return '';
  return own.map(i => `<div class="note ${i.level}"><b>${i.level === 'error' ? '수정 필요' : '판매자 확인'}</b><span>${esc(i.message)}</span></div>`).join('');
}

// ───────────── 블록 ─────────────


function hero(c: Ctx, b: HeroBlock) {
  const compact = (s: string) => s.replace(/[\s\[\]*]/g, '');
  const label = c.opt.readable && !compact((b.title ?? []).join('')).includes(compact(c.page.product.name))
    ? '<div class="product-line">' + esc(c.page.product.name) + '</div>' : '';
  if (b.variant === 'studio') {
    return `<div class="hero-copy">${label}<p class="eyebrow">${esc(b.eyebrow ?? '')}</p>
<h1 class="uline">${lines(b.title)}</h1>
${b.lead?.length ? `<p class="lead">${lines(b.lead)}</p>` : ''}</div>
${b.image ? `<div class="hero-shot studio">${imgTag(c, b.image)}${b.motion !== 'none' ? '<div class="sheen mot"></div>' : ''}</div>` : ''}
${b.badges?.length ? `<div class="chips">${b.badges.map(t => `<span class="chip"><i></i>${esc(t)}</span>`).join('')}</div>` : ''}`;
  }
  const fx = effectLayer(b.motion ?? 'zoom');
  return `<div class="hero-copy">${label}${b.eyebrow ? `<p class="eyebrow">${esc(b.eyebrow)}</p>` : ''}
<h1>${lines(b.title)}</h1>
${b.lead?.length ? `<p class="lead bar">${lines(b.lead)}</p>` : ''}
${b.badges?.length ? `<div class="badges">${b.badges.map(t => `<span class="badge"><i></i>${esc(t)}</span>`).join('')}</div>` : ''}</div>
<div class="hero-shot full${b.motion === 'none' ? '' : ' kb'}">${imgTag(c, b.image)}${fx}</div>`;
}

const empathy = (_c: Ctx, b: EmpathyBlock) => `${head(b)}
<div class="pains">${b.pains.map((p, i) => `<div class="pain slide mot" style="animation-delay:${0.1 + i * 0.4}s">${icon(p.icon)}<div>${esc(p.title)}<small>${esc(p.sub)}</small></div></div>`).join('')}</div>
<p class="answer rise mot" style="animation-delay:1.5s">${lines(b.answer)}</p>`;

const glance = (_c: Ctx, b: GlanceBlock) => `${head(b)}
<div class="summary">${b.points.map((p, i) => `<div class="rise mot" style="animation-delay:${0.2 + i * 0.5}s"><b>${String(i + 1).padStart(2, '0')}</b><strong>${esc(p.title)}</strong><span>${lines(p.sub)}</span></div>`).join('')}</div>`;

const features = (c: Ctx, b: FeaturesBlock) => `<div class="head">${head(b)}</div>
${b.items.map((it, i) => `<div class="feat"><div class="feat-img${it.wide ? ' wide' : ''}">${imgTag(c, it.image)}</div>
<div class="feat-body"><span class="num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(it.title)}${it.chip ? `<span class="chip">${esc(it.chip)}</span>` : ''}</h3><p>${lines(it.body)}</p></div></div>`).join('')}
${b.icons?.length ? `<div class="icons" style="grid-template-columns:repeat(${b.icons.length},1fr)">${b.icons.map(i => `<div>${icon(i.icon)}${lines(i.label)}</div>`).join('')}</div>` : ''}`;

function feature(c: Ctx, b: FeatureBlock) {
  const co = b.callouts ?? [];
  const svg = co.length ? `<svg class="callouts" viewBox="0 0 100 100" preserveAspectRatio="none">${co.map((p, i) =>
    `<path class="mot" style="animation-delay:${0.4 + i * 0.5}s" d="M${p.x} ${p.y} L${p.x} ${p.ly} L${p.lx} ${p.ly}"/>`).join('')}</svg>` : '';
  const dots = co.map(p => `<i class="dot" style="left:${p.x}%;top:${p.y}%"><i class="ring mot"></i></i>`).join('');
  const labels = co.map((p, i) => {
    const pos = p.lx <= p.x ? `right:${(100 - p.lx).toFixed(1)}%` : `left:${p.lx}%`;
    return `<div class="label mot" style="${pos};top:${p.ly}%;animation-delay:${1.2 + i * 0.4}s">${esc(p.title)}${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</div>`;
  }).join('');
  return `<span class="badge-num">${String(b.num).padStart(2, '0')}</span>${head(b)}
${b.lead?.length ? `<p class="lead">${lines(b.lead)}</p>` : ''}
<div class="figure"><div class="studio">${imgTag(c, b.image)}</div>${svg}${dots}${labels}</div>
${b.tiles?.length ? `<div class="wx" style="grid-template-columns:repeat(${b.tiles.length},1fr)">${b.tiles.map(t => `<div>${icon(t.icon)}${esc(t.title)}${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</div>`).join('')}</div>` : ''}`;
}

function scenes(c: Ctx, b: ScenesBlock) {
  const n = b.scenes.length, dur = n * 4;
  return `<div class="head">${head(b)}</div>
<div class="stage n${n}" style="--n:${n};--dur:${dur}s">${b.scenes.map((s, i) => `<div class="scene mot" style="animation-delay:${i * 4}s">${imgTag(c, s.image)}
<div class="cap"><b>${esc(s.tag)}</b><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p></div></div>`).join('')}
<div class="dots">${b.scenes.map((_, i) => `<i class="mot" style="--d:${i * 4}s"></i>`).join('')}</div></div>`;
}

function angles(c: Ctx, b: AnglesBlock) {
  const n = b.shots.length, step = 1.5, dur = n * step;
  return `<div class="head">${head(b)}</div>
<div class="turn" style="--dur:${dur}s">${b.shots.map((s, i) => `<div class="ang mot" style="animation-delay:${(i * step).toFixed(1)}s">${imgTag(c, s.image)}<p>${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}<b>${esc(s.label)}</b></p></div>`).join('')}</div>
<div class="angle-grid">${b.shots.map(s => `<figure>${imgTag(c, s.image)}<figcaption>${esc(s.label)}</figcaption></figure>`).join('')}</div>`;
}

const gallery = (c: Ctx, b: GalleryBlock) => `${head(b)}
<div class="${b.layout === 'duo' ? 'duo' : 'grid'}">${b.tiles.map(t => `<figure class="tile">${imgTag(c, t.image)}<figcaption>${esc(t.title)}${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</figcaption></figure>`).join('')}</div>`;

const swatches = (_c: Ctx, b: SwatchesBlock) => `${head(b)}
<div class="swatches" style="grid-template-columns:repeat(${b.colors.length},1fr)">${b.colors.map(s => `<div class="sw"><i style="background:${esc(s.hex)}"></i><p>${esc(s.name)}${s.sub ? `<small>${esc(s.sub)}</small>` : ''}</p></div>`).join('')}</div>`;

const stats = (c: Ctx, b: StatsBlock) => `${head(b)}
${b.lead?.length ? `<p class="lead">${lines(b.lead)}</p>` : ''}
${b.image ? `<div class="stats-shot">${imgTag(c, b.image)}</div>` : ''}
<div class="stats" style="grid-template-columns:repeat(${b.stats.length},1fr)">${b.stats.map((s, i) => `<div class="rise mot" style="animation-delay:${0.2 + i * 0.4}s"><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div>`;

function spec(c: Ctx, b: SpecBlock) {
  const rows = c.page.product.facts.filter(f => f.showInSpec !== false && (f.value != null || !c.opt.hideEmpty));
  return `${head({...b, title: b.title ?? ['상품 정보']}, 'h2 sm')}
<table class="spec">${rows.map(f => `<tr><th>${esc(f.label)}</th><td>${f.value != null ? esc(f.value) : slot('판매자 입력')}</td></tr>`).join('')}</table>`;
}

function reviews(c: Ctx, b: ReviewsBlock) {
  const verified = c.page.product.reviews.filter(r => r.orderId && r.body);
  const body = verified.length
    ? `<div class="reviews">${verified.slice(0, 3).map(r => `<div class="review"><b>${'★'.repeat(Math.max(0, Math.min(5, Math.round(r.rating))))}</b><p>${esc(r.body)}</p><small>${esc(r.author)} · ${esc(r.date)}</small></div>`).join('')}</div>`
    : `<div class="reviews-slot">${icon('chat')}실제 구매 후기가 쌓이면 이 자리에 표시됩니다.</div>`;
  return `${head({...b, title: b.title ?? ['구매 후기']}, 'h2 sm')}${body}`;
}

function buy(c: Ctx, b: BuyBlock) {
  const o = c.page.product.offer;
  const hide = !!c.opt.hideEmpty;
  const price = o.price != null ? `${won(o.price)}<span>원</span>` : hide ? '' : slot('가격 입력');
  // 확인된 값만 표에 싣는다. 비어 있으면 판매자 입력 칸으로 남긴다.
  const facts = b.facts ? c.page.product.facts.filter(f => f.showInSpec !== false && (f.value != null || !hide)) : [];
  const factRows = facts.map(f => `<div><dt>${esc(f.label)}</dt><dd>${f.value != null ? esc(f.value) : slot('판매자 입력')}</dd></div>`).join('');
  return `${effectLayer(b.fx, 13)}${head({...b, title: b.title ?? ['구매 안내']})}
${b.lead?.length ? `<p class="lead">${lines(b.lead)}</p>` : ''}
<div class="price-card"><div class="price-row">${price ? `<div class="price"><small>판매가</small><strong class="rise mot" style="animation-delay:.2s">${price}</strong></div>` : '<div></div>'}
${o.badge ? `<div class="pill pulse mot" style="animation-delay:1s">${icon('truck')}${esc(o.badge)}</div>` : ''}</div>
<dl class="policy">${factRows}${(!c.opt.readable || o.delivery !== o.badge) && (o.delivery || !hide) ? `<div><dt>배송</dt><dd>${o.delivery ? esc(o.delivery) : slot('판매자 입력')}</dd></div>` : ''}
${o.policies.filter(p => p.value != null || !hide).map(p => `<div><dt>${esc(p.label)}</dt><dd>${p.value != null ? esc(p.value) : slot('판매자 입력')}</dd></div>`).join('')}</dl></div>`;
}

// 기능 시연: 원본 사진을 그대로 두고 카메라만 움직인다(확대·이동). 설명 선과 라벨은 확대가 끝난 뒤 나타난다.
// 정지 화면(.static)에서는 확대 없이 전체 사진 + 설명 표시가 함께 보인다.
function demo(c: Ctx, b: DemoBlock) {
  if (b.illustration === 'pbp') return head(b) + splitIllustration;
  const co = (b.callouts ?? []).slice(0, 2);
  const sec = Math.min(6, Math.max(4, b.seconds ?? 5));
  const fx = Math.min(100, Math.max(0, b.focus.x)), fy = Math.min(100, Math.max(0, b.focus.y)), z = Math.min(2.5, Math.max(1.2, b.zoom));
  const svg = co.length ? `<svg class="callouts" viewBox="0 0 100 100" preserveAspectRatio="none">${co.map(p =>
    `<path class="mot" d="M${p.x} ${p.y} L${p.x} ${p.ly} L${p.lx} ${p.ly}"/>`).join('')}</svg>` : '';
  const dots = co.map(p => `<i class="dot" style="left:${p.x}%;top:${p.y}%"></i>`).join('');
  const labels = co.map(p => {
    const pos = p.lx <= p.x ? `right:${(100 - p.lx).toFixed(1)}%` : `left:${p.lx}%`;
    return `<div class="label mot" style="${pos};top:${p.ly}%">${esc(p.title)}${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</div>`;
  }).join('');
  return `${head(b)}
${b.lead?.length ? `<p class="lead">${lines(b.lead)}</p>` : ''}
<div class="demo-stage" style="--dur:${sec}s"><div class="demo-cam mot" style="transform-origin:${fx}% ${fy}%;--z:${z}">${imgTag(c, b.image)}</div>
<div class="demo-marks mot">${svg}${dots}${labels}</div><div class="demo-ring mot" style="left:${fx}%;top:${fy}%"></div></div>`;
}

function outro(c: Ctx, b: OutroBlock) {
  const brand = c.page.product.brandLine ?? c.page.product.name;
  const repeat = c.opt.readable && (b.title ?? []).join('').replace(/[\s\[\]*]/g, '') === brand.replace(/\s/g, '');
  return effectLayer(b.fx, 11) + '<h2>' + lines(b.title) + '</h2>' + (repeat ? '' : '<p>' + esc(brand) + '</p>');
}

const renderers: {[K in Block['type']]: (c: Ctx, b: Extract<Block, {type: K}>) => string} = {
  hero, empathy, glance, features, feature, demo, scenes, angles, gallery, swatches, stats, spec, reviews, buy, outro,
};

const sectionClass: Partial<Record<Block['type'], string>> = {
  hero: 'hero', features: 'features', scenes: 'seasons', angles: 'angles', outro: 'outro', feature: 'feature pad', demo: 'demo pad',
};
const motionBlocks = new Set<Block['type']>(['hero', 'scenes', 'angles', 'feature', 'demo', 'glance', 'stats', 'empathy', 'buy', 'outro']);

/** 모션 구간과 내보낼 길이(초). MP4·GIF 는 이 길이로 한 바퀴를 저장한다. */
export function motionOf(b: Block): {kind: string; seconds: number} | null {
  switch (b.type) {
    case 'hero': return b.motion === 'none' ? null : b.variant === 'studio' ? {kind: 'sheen', seconds: 4.5} : {kind: b.motion ?? 'zoom', seconds: 6};
    case 'scenes': return {kind: 'scenes', seconds: b.scenes.length * 4};
    case 'angles': return {kind: 'angles', seconds: b.shots.length * 1.5};
    case 'feature': return b.callouts?.length ? {kind: 'callouts', seconds: 3.2} : null;
    case 'demo': return {kind: 'demo', seconds: Math.min(6, Math.max(4, b.seconds ?? 5))};
    case 'glance': case 'stats': return {kind: 'rise', seconds: 2};
    case 'empathy': return {kind: 'reveal', seconds: 2.4};
    case 'buy': return drawsLayer(b.fx) ? {kind: `price+${b.fx}`, seconds: 6} : {kind: 'price', seconds: 2.2};
    case 'outro': return drawsLayer(b.fx) ? {kind: b.fx, seconds: 6} : null;
    default: return null;
  }
}

// ───────────── 스타일 ─────────────

export function detailTypefaces(page:DetailPage,f:NonNullable<RenderOptions['fonts']>){
  const faces = ([400, 500, 700, 800, 900] as const).filter(w => f[w]).map(w => `@font-face{font-family:P;src:url(${f[w]}) format("woff2");font-weight:${w}}`).join('');
  const type=page.campaign?.publication?([['metric','Metric','font-weight:200 800'],['racing','Racing','font-style:italic;font-weight:700']] as const)
    .map(([key,name,weight])=>f[key]?`@font-face{font-family:${name};src:url(${f[key]}) format("woff2");${weight}}`:'').join(''):'';
  return faces+type;
}

function css(page: DetailPage, opt: RenderOptions) {
  const t = themes[page.theme];
  return `${detailTypefaces(page,opt.fonts??{})}
:root{--ink:${t.ink};--ink2:${t.ink2};--paper:${t.paper};--studio:${t.studio};--acc:${t.accent};--on-acc:${t.onAccent};--acc2:${t.accent2};--lmark:${t.lightMark};--lmark-t:${t.lightMarkText};--leye:${t.lightEyebrow};--ltext:${t.lightText};--muted:${t.muted};--line:rgba(255,255,255,.14);--note:#7c5cff}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#2a2f38;font-family:P,"Pretendard","Apple SD Gothic Neo","Noto Sans KR",sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all}
.page{width:860px;margin:0 auto;background:var(--ink);overflow:hidden}
section{position:relative}
img{display:block;width:100%}
.pad{padding:96px 64px}
.dark{background:var(--ink);color:#fff}
.light{background:var(--paper);color:var(--ltext)}
.eyebrow{font-size:15px;font-weight:800;letter-spacing:.18em;color:var(--acc)}
.light .eyebrow{color:var(--leye)}
.h2{font-size:52px;font-weight:900;line-height:1.18;letter-spacing:-.02em;margin-top:16px}
.h2.sm{font-size:44px}
.mark{background:var(--acc);color:var(--on-acc);padding:0 14px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.light .mark{background:var(--lmark);color:var(--lmark-t)}
em{font-style:normal;color:var(--acc)}
.light em{color:var(--acc2)}
.lead{font-size:23px;line-height:1.65;font-weight:500;color:rgba(255,255,255,.78);margin-top:22px}
.light .lead{color:var(--muted)}
.lead.bar{border-left:5px solid var(--acc);padding-left:20px;margin-top:0}
.slot{display:inline-block;padding:2px 10px;border:1.5px dashed #9aa1ad;border-radius:6px;color:#6b7280;font-weight:600;font-size:.9em}
.dark .slot{border-color:#5b6475;color:#9aa3b5}
.note{display:flex;gap:10px;align-items:flex-start;margin-top:28px;padding:14px 18px;border:1.5px dashed var(--note);border-radius:12px;background:rgba(124,92,255,.10);color:#cfc3ff;font-size:22px;line-height:1.5;font-weight:500}
.note b{color:#fff;white-space:nowrap}
.light .note{color:#4b3bb0;background:rgba(124,92,255,.07)}.light .note b{color:#2d1f8a}
.note.error{border-color:#ff5c5c}
.features .note,.seasons .note,.angles .note,.hero .note{margin:28px 64px 0}

/* 후킹: 장면형 */
.hero.dark{padding-top:88px}
.hero-copy{position:relative;z-index:3;padding:0 64px}
.hero h1{font-size:76px;font-weight:900;line-height:1.12;letter-spacing:-.03em;margin:22px 0 30px}
.hero h1 .mark{padding:0 16px}
.badges{display:flex;gap:12px;margin-top:36px;flex-wrap:wrap}
.badge{display:flex;align-items:center;gap:8px;padding:11px 18px;border:1.5px solid var(--line);border-radius:999px;font-size:17px;font-weight:700;background:rgba(255,255,255,.04)}
.badge i{width:9px;height:9px;border-radius:50%;background:var(--acc)}
.hero-shot.full{position:relative;margin-top:28px;height:560px;overflow:hidden;isolation:isolate;-webkit-mask-image:linear-gradient(transparent 0,#000 22%,#000 78%,transparent 100%);mask-image:linear-gradient(transparent 0,#000 22%,#000 78%,transparent 100%)}
.hero-shot.full img{position:absolute;inset:-2px;width:calc(100% + 4px);height:calc(100% + 4px);object-fit:cover;backface-visibility:hidden;will-change:transform}
.hero-shot.kb img{animation:kb 9s ease-in-out infinite alternate}
${effectCss}
@keyframes kb{from{transform:scale(1.02)}to{transform:scale(1.1) translate(-1.5%,1%)}}
/* 후킹: 스튜디오형 */
.hero.light{padding:88px 0 40px;background:linear-gradient(var(--paper),var(--studio))}
.hero h1.uline{font-size:74px;letter-spacing:-.035em;margin:20px 0 0}
.hero h1.uline .mark{position:relative;z-index:0;background:none;color:inherit;padding:0}
.hero h1.uline .mark:after{content:"";position:absolute;left:-4px;right:-4px;bottom:6px;height:22px;background:var(--acc);z-index:-1}
.hero.light .lead{margin-top:22px}
.hero-shot.studio{position:relative;margin-top:30px}
.studio{-webkit-mask-image:radial-gradient(ellipse 72% 70% at 50% 52%,#000 62%,transparent 100%);mask-image:radial-gradient(ellipse 72% 70% at 50% 52%,#000 62%,transparent 100%)}
.sheen{position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.55) 50%,transparent 65%);background-size:260% 100%;mix-blend-mode:soft-light;animation:sheen 4.5s ease-in-out infinite}
@keyframes sheen{0%{background-position:130% 0}60%,100%{background-position:-30% 0}}
.chips{display:flex;gap:10px;justify-content:center;margin-top:8px;flex-wrap:wrap;padding:0 40px}
.chip{padding:11px 18px;border-radius:999px;background:#fff;border:1px solid rgba(0,0,0,.08);font-size:17px;font-weight:700;color:var(--ltext)}
.chips .chip i{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--acc2);margin-right:8px;vertical-align:1px}

/* 공감 */
section.empathy{background:var(--ink2)}
.pains{display:grid;gap:14px;margin:44px 0 40px}
.pain{display:flex;align-items:center;gap:22px;padding:26px 28px;border:1px solid var(--line);border-radius:18px;background:rgba(255,255,255,.03);font-size:24px;font-weight:700}
.pain svg{flex:none;width:46px;height:46px;stroke:var(--acc2);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.pain small{display:block;margin-top:4px;font-size:17px;font-weight:500;color:rgba(255,255,255,.6)}
.answer{font-size:30px;font-weight:800;line-height:1.5;text-align:center}

/* 한눈에 */
.summary{display:grid;grid-template-columns:repeat(3,1fr);margin-top:44px;border-top:1px solid var(--line)}
.summary div{padding:30px 18px 0;border-left:1px solid var(--line)}
.summary div:first-child{border-left:0;padding-left:0}
.summary b{display:block;font-size:44px;font-weight:900;color:var(--acc);line-height:1}
.summary strong{display:block;margin-top:16px;font-size:23px;font-weight:800}
.summary span{display:block;margin-top:8px;font-size:17px;color:rgba(255,255,255,.65);line-height:1.5}

/* 핵심 특징 3 */
.features{padding:96px 0 40px}
.features .head{padding:0 64px 56px}
.feat{margin-bottom:72px}
.feat-img{height:430px;overflow:hidden;position:relative;background:#ededed}
.feat-img img{height:100%;object-fit:cover}
.feat-img.wide{height:auto;background:none}.feat-img.wide img{height:auto}
.feat-body{padding:36px 64px 0;display:grid;grid-template-columns:110px 1fr;gap:8px 18px;align-items:baseline}
.num{font-size:64px;font-weight:900;color:var(--acc);line-height:1;grid-row:span 2}
.feat h3{font-size:36px;font-weight:800;letter-spacing:-.02em}
.feat p{font-size:21px;line-height:1.65;color:rgba(255,255,255,.75);font-weight:500}
.feat .chip{margin-left:10px;padding:4px 12px;border-radius:6px;background:color-mix(in srgb,var(--acc) 14%,transparent);border:0;color:var(--acc);font-size:15px;vertical-align:middle}
.icons{display:grid;margin:8px 64px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.icons div{padding:30px 8px;text-align:center;font-size:17px;font-weight:700;line-height:1.45}
.icons div+div{border-left:1px solid var(--line)}
.icons svg{display:block;width:44px;height:44px;margin:0 auto 14px;stroke:var(--acc);fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}

/* 기능 하나 + 콜아웃 */
.badge-num{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;background:var(--ltext);color:var(--acc);font-size:18px;font-weight:900;margin-bottom:18px}
.dark .badge-num{background:var(--acc);color:var(--on-acc)}
.feature .figure{position:relative;margin:44px -64px 0}
.dark .figure{background:var(--studio)}
.callouts{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.callouts path{fill:none;stroke:var(--ltext);stroke-width:1.3;vector-effect:non-scaling-stroke;stroke-dasharray:2400;stroke-dashoffset:2400;animation:draw 1.4s ease forwards}
.dot{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--ltext)}
.dot .ring{position:absolute;inset:-4px;border-radius:50%;border:1.5px solid var(--ltext);opacity:.35;animation:pulse 2s ease-out infinite}
@keyframes draw{to{stroke-dashoffset:0}}
@keyframes pulse{from{transform:scale(1)}to{transform:scale(2.4);opacity:0}}
.label{position:absolute;transform:translateY(-50%);color:var(--ltext);padding:9px 14px;border-radius:10px;background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.12);font-size:16px;font-weight:800;white-space:nowrap;opacity:0;animation:pop .5s ease forwards}
.label small{display:block;font-size:13px;font-weight:600;color:var(--muted);margin-top:2px}
@keyframes pop{to{opacity:1}}
.wx{display:grid;gap:12px;margin-top:40px}
.wx div{padding:24px 20px;border-radius:16px;background:#fff;border:1px solid rgba(0,0,0,.07);font-size:18px;font-weight:800;line-height:1.4;color:var(--ltext)}
.wx svg{display:block;width:38px;height:38px;margin-bottom:14px;stroke:var(--acc2);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.wx small{display:block;margin-top:6px;font-size:15px;font-weight:500;color:var(--muted)}

/* 사용 장면 (모션: 장면 전환) */
.seasons{padding:96px 0 0}
.seasons .head{padding:0 64px 44px}
.stage{position:relative;height:660px;overflow:hidden;isolation:isolate;-webkit-mask-image:linear-gradient(#000 94%,transparent);mask-image:linear-gradient(#000 94%,transparent)}
.scene{position:absolute;inset:-2px;opacity:0;animation:fade var(--dur) infinite;backface-visibility:hidden}
.scene img{height:100%;object-fit:cover;animation:kb var(--dur) ease-in-out infinite alternate;backface-visibility:hidden;will-change:transform}
.scene:first-child{opacity:1}
@keyframes fade{0%{opacity:0}6%{opacity:1}33%{opacity:1}39%{opacity:0}100%{opacity:0}}
.cap{position:absolute;left:0;right:0;bottom:0;padding:120px 64px 44px;background:linear-gradient(transparent,color-mix(in srgb,var(--ink) 92%,transparent))}
.cap b{display:inline-block;padding:6px 14px;border-radius:6px;background:var(--acc);color:var(--on-acc);font-size:15px;font-weight:800;letter-spacing:.12em}
.cap h3{margin:16px 0 8px;font-size:40px;font-weight:900;letter-spacing:-.02em}
.cap p{font-size:20px;color:rgba(255,255,255,.8);font-weight:500}
.dots{position:absolute;right:64px;bottom:52px;display:flex;gap:8px;z-index:3}
.dots i{width:28px;height:4px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden;position:relative}
.dots i:after{content:"";position:absolute;inset:0;background:var(--acc);transform:scaleX(0);transform-origin:left;animation:bar var(--dur) linear infinite;animation-delay:var(--d)}
@keyframes bar{0%{transform:scaleX(0)}33%{transform:scaleX(1)}33.1%,100%{transform:scaleX(0)}}

/* 각도 전환 */
.angles{padding:96px 0 0}
.angles .head{padding:0 64px}
.turn{position:relative;height:620px;margin-top:30px;background:radial-gradient(ellipse at 50% 55%,color-mix(in srgb,var(--paper) 40%,#fff),var(--studio) 70%)}
.ang{position:absolute;inset:0;opacity:0;animation:turn var(--dur) infinite}
.ang:first-child{opacity:1}
.ang img{height:100%;object-fit:contain}
@keyframes turn{0%{opacity:0}4%,16.6%{opacity:1}21%,100%{opacity:0}}
.ang p{position:absolute;left:64px;bottom:40px;font-size:15px;font-weight:800;letter-spacing:.14em;color:var(--muted)}
.ang p b{display:block;font-size:30px;letter-spacing:-.02em;color:var(--ltext);margin-top:4px}
.angle-grid{display:none}

/* 갤러리 */
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:48px}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:44px}
.tile{background:#fff;border-radius:18px;overflow:hidden}
.grid .tile img{aspect-ratio:1/1;object-fit:cover;background:var(--studio)}
.duo .tile img{aspect-ratio:4/5;object-fit:cover;background:var(--studio)}
.tile figcaption{padding:18px 22px 22px;font-size:19px;font-weight:700;color:var(--ltext)}
.tile figcaption small{display:block;margin-top:4px;font-size:15px;font-weight:500;color:var(--muted)}

/* 색상 */
.swatches{display:grid;gap:14px;margin-top:44px}
.sw{border-radius:18px;overflow:hidden;background:#fff;border:1px solid rgba(0,0,0,.07)}
.sw i{display:block;height:150px}
.sw p{padding:16px 18px;font-size:18px;font-weight:800;color:var(--ltext)}
.sw p small{display:block;margin-top:2px;font-size:14px;font-weight:600;color:var(--muted)}

/* 수치 */
.stats-shot{margin:44px -64px 0}
.stats{display:grid;margin-top:44px;border-top:1px solid rgba(0,0,0,.1)}
.dark .stats{border-color:var(--line)}
.stats div{padding:28px 12px 0;text-align:center}
.stats div+div{border-left:1px solid rgba(0,0,0,.1)}
.dark .stats div+div{border-color:var(--line)}
.stats b{display:block;font-size:44px;font-weight:900;letter-spacing:-.03em;line-height:1.1}
.dark .stats b{color:var(--acc)}
.stats span{display:block;margin-top:10px;font-size:17px;font-weight:700;color:var(--muted)}
.dark .stats span{color:rgba(255,255,255,.65)}

/* 상품 정보 · 후기 · 구매 */
.spec{width:100%;border-collapse:collapse;margin-top:44px;font-size:20px;background:#fff;border-radius:18px;overflow:hidden;color:var(--ltext)}
.spec th,.spec td{padding:22px 28px;text-align:left;border-bottom:1px solid #e6e7e3}
.spec tr:last-child th,.spec tr:last-child td{border-bottom:0}
.spec th{width:210px;color:#6b7280;font-weight:600;background:#fafaf8}
.spec td{font-weight:700}
.reviews-slot{margin-top:40px;padding:56px 32px;border:2px dashed #c3c7cf;border-radius:18px;text-align:center;color:#6b7280;font-size:20px;font-weight:600;line-height:1.6}
.reviews-slot svg{display:block;width:48px;height:48px;margin:0 auto 14px;stroke:#9aa1ad;fill:none;stroke-width:1.6}
.reviews{display:grid;gap:14px;margin-top:40px}
.review{padding:28px;border-radius:18px;background:#fff;color:var(--ltext)}
.review b{color:var(--acc2);font-size:20px}.review p{margin:10px 0;font-size:20px;line-height:1.6;font-weight:500}.review small{color:var(--muted);font-size:15px}
.price-card{margin-top:44px;padding:44px;border-radius:24px;background:linear-gradient(135deg,color-mix(in srgb,var(--ink2) 80%,#fff 6%),var(--ink));border:1px solid var(--line)}
.light .price-card{background:#fff;border-color:rgba(0,0,0,.07)}
.price-row{display:flex;align-items:flex-end;justify-content:space-between;gap:16px}
.price small{display:inline-block;padding:5px 14px;border-radius:6px;background:var(--acc);color:var(--on-acc);font-size:17px;font-weight:800}
.price strong{display:block;margin-top:12px;font-size:82px;font-weight:900;letter-spacing:-.03em;line-height:1}
.price strong span{font-size:44px;margin-left:4px}
.price strong .slot{font-size:30px}
.pill{display:flex;align-items:center;gap:10px;padding:14px 22px;border:2px solid var(--acc);border-radius:999px;color:var(--acc);font-size:22px;font-weight:800;white-space:nowrap}
.light .pill{border-color:var(--ltext);color:var(--ltext)}
.pill svg{width:28px;height:28px;stroke:currentColor;fill:none;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.policy{margin-top:34px;border-top:1px solid var(--line)}
.policy div{display:grid;grid-template-columns:150px 1fr;padding:20px 0;border-bottom:1px solid var(--line);font-size:19px}
.light .policy,.light .policy div{border-color:#e6e7e3}
.policy dt{color:rgba(255,255,255,.55);font-weight:600}
.light .policy dt{color:#6b7280}
.policy dd{font-weight:700}
.outro{padding:110px 64px 120px;text-align:center;background:radial-gradient(ellipse at 50% 120%,color-mix(in srgb,var(--acc) 18%,transparent),transparent 60%),var(--ink)}
.outro h2{font-size:58px;font-weight:900;line-height:1.2;letter-spacing:-.03em}
.outro h2 .mark{background:none;color:var(--acc);padding:0}
.outro p{margin-top:22px;font-size:20px;color:rgba(255,255,255,.6);letter-spacing:.14em;font-weight:700}

/* 단계별 짧은 모션 (0.4~0.8초, 한 번만) */
.rise{animation:rise .6s cubic-bezier(.2,.7,.2,1) backwards}
.slide{animation:slide .5s ease-out backwards}
.pulse{animation:pulse2 .8s ease-out backwards}
@keyframes rise{from{opacity:0;transform:translateY(28px)}}
@keyframes slide{from{opacity:0;transform:translateX(-36px)}}
@keyframes pulse2{0%{opacity:0;transform:scale(.8)}60%{opacity:1;transform:scale(1.08)}100%{transform:scale(1)}}
/* 웹 링크 하단 구매 버튼 (이미지 내보내기·정지 화면에는 없음) */
.cta-bar{position:fixed;left:50%;bottom:0;transform:translate(-50%,110%);width:860px;max-width:100%;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 28px calc(18px + env(safe-area-inset-bottom));background:color-mix(in srgb,var(--ink) 94%,transparent);backdrop-filter:blur(10px);color:#fff;z-index:50;transition:transform .5s ease}
.cta-bar.show{transform:translate(-50%,0)}
.cta-bar b{font-size:30px;font-weight:900;letter-spacing:-.02em}.cta-bar small{display:block;font-size:15px;color:rgba(255,255,255,.65);font-weight:600}
.cta-bar a{padding:18px 34px;border-radius:999px;background:var(--acc);color:var(--on-acc);font-size:22px;font-weight:900;text-decoration:none;white-space:nowrap}
.static .cta-bar{display:none}
/* 모션 접근성: 화면 밖이면 멈춤, 움직임 줄이기면 정지 화면 */
.mo:not(.run) .mot,.mo:not(.run) .mot *,.mo:not(.run) .kb img,.mo:not(.run) .scene img{animation-play-state:paused}
${opt.forceMotion ? '' : `@media (prefers-reduced-motion:reduce){.page *{animation:none!important}.cta-bar{transition:none}.callouts path{stroke-dashoffset:0}.label{opacity:1}.fx,.sheen{display:none}}`}
/* 정지 이미지 내보내기 */
.static *{animation:none!important}
.static .callouts path{stroke-dashoffset:0}.static .label{opacity:1}
.static .fx,.static .sheen,.static .ring,.static .dots{display:none}
.static .hero-shot.kb img{transform:scale(1.02)}
.static .stage{height:auto;-webkit-mask-image:none;mask-image:none}
.static .scene{position:relative;inset:auto;opacity:1;height:560px}
.static .turn{display:none}
.static .angle-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:30px 64px 0}
.angle-grid figure{border-radius:18px;overflow:hidden;background:var(--studio)}
.angle-grid img{aspect-ratio:1/1;object-fit:contain}
.angle-grid figcaption{padding:14px 18px;background:#fff;font-size:17px;font-weight:800;color:var(--ltext)}
.angles.dark .ang p b{color:#fff}
/* 기능 시연: 전체 → 확대해 짚기 → 다시 전체 + 설명 표시. 마지막 장면 = 정지 대체 이미지 */
.demo-stage{position:relative;margin:44px -64px 0;overflow:hidden;background:var(--studio)}
.demo-cam{will-change:transform;animation:demoCam var(--dur) ease-in-out infinite}
.demo-cam img{width:100%;display:block}
@keyframes demoCam{0%,10%{transform:scale(1)}38%,52%{transform:scale(var(--z))}68%,100%{transform:scale(1)}}
.demo-marks{position:absolute;inset:0;opacity:0;animation:demoMarks var(--dur) linear infinite}
@keyframes demoMarks{0%,66%{opacity:0}74%,96%{opacity:1}100%{opacity:0}}
.demo .callouts path{stroke-dasharray:none;stroke-dashoffset:0;animation:none}
.demo .label{opacity:1;animation:none}
.demo-ring{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border:4px solid var(--acc2);border-radius:50%;opacity:0;animation:demoRing var(--dur) ease-out infinite}
@keyframes demoRing{0%,6%{opacity:0;transform:scale(.6)}14%{opacity:1;transform:scale(1)}30%{opacity:0;transform:scale(1.3)}100%{opacity:0}}
.static .demo-cam{transform:none}.static .demo-marks{opacity:1}.static .demo-ring{display:none}
${opt.forceMotion ? '' : `@media (prefers-reduced-motion:reduce){.demo-marks{opacity:1}.demo-ring{display:none}}`}
/* 360px 휴대폰 기준 큰 글자: 860px 페이지가 0.42배로 줄어도 최소 약 12px, 본문 약 14px */
.rd .eyebrow{font-size:19px}
.rd .lead{font-size:28px;line-height:1.6}
.rd .badge,.rd .chip{font-size:21px}
.rd .pain small,.rd .summary span,.rd .stats span,.rd .icons div{font-size:22px}
.rd .feat p{font-size:26px;line-height:1.6}
.rd .wx div{font-size:23px}.rd .wx small,.rd .tile figcaption small,.rd .sw p small{font-size:20px}
.rd .tile figcaption,.rd .angle-grid figcaption,.rd .sw p{font-size:23px}
.rd .label{font-size:20px}.rd .label small{font-size:17px}
.rd .policy div{grid-template-columns:170px 1fr;font-size:24px}
.rd .spec{font-size:24px}.rd .spec th{width:200px}
.rd .price small{font-size:20px}.rd .pill{font-size:22px}
.m360 .eyebrow{font-size:28px}
.m360 .hero h1,.m360 .hero h1.uline{font-size:82px}
.m360 .h2,.m360 .h2.sm{font-size:64px}
.m360 .lead{font-size:34px;line-height:1.55}
.m360 .badge,.m360 .chip{font-size:30px;padding:14px 24px}
.m360 .feat-body{grid-template-columns:120px 1fr}
.m360 .num{font-size:72px}
.m360 .feat h3{font-size:50px}
.m360 .feat p{font-size:34px;line-height:1.55}
.m360 .feat .chip{font-size:28px}
.m360 .label{font-size:32px;padding:12px 18px}.m360 .label small{font-size:28px}
.m360 .price small{font-size:28px}.m360 .pill{font-size:30px}
.m360 .policy div{grid-template-columns:220px 1fr;font-size:32px}
.m360 .note{font-size:28px}
.m360 .cta-bar small{font-size:28px}.m360 .cta-bar b{font-size:36px}.m360 .cta-bar a{font-size:30px}`;
}

// ───────────── 페이지 ─────────────

export function renderDetailPage(page: DetailPage, opt: RenderOptions = {}): string {
  // 지원하지 않는 구역(예: 이전 시험판의 상세 이미지 구역)은 건너뛴다.
  page = {...page, blocks: page.blocks.filter(b => b.type in renderers)};
  const byId = new Map(page.images.map(i => [i.id, i]));
  const baseContext: Ctx = {
    page, opt,
    img: id => byId.get(id),
    src: id => { const im = byId.get(id); return im ? (opt.resolveImage ? opt.resolveImage(im) : im.src) : ''; },
  };
  const sections = page.blocks.map((b, i) => {
    const local=b.photoEdits && localPhotoSource(b);
    const ctx:Ctx=local ? {...baseContext,src:id=>local(id)??baseContext.src(id)} : baseContext;
    const tone = toneOf(b, i);
    const base = sectionClass[b.type] ?? 'pad';
    const mo = b.type==='hero' && (page.productCampaign || page.campaign) && b.variant==='studio' && b.motion!=='none'
      ? {kind:'zoom',seconds:6} : motionBlocks.has(b.type) ? motionOf(b) : null;
    const styleBlock = page.campaign ? campaignSection : page.beautyStyle ? beautySection : page.productCampaign ? productSection : undefined;
    const styled = b.type==='spec' && b.sizeGuide ? renderSizeGuide(b,esc) : styleBlock?.(page,b,{
      escape:esc, rich, image:id=>imgTag(ctx,id),
      effect:b.type==='hero'?effectLayer(b.motion??'zoom'):b.type==='outro'||b.type==='buy'?effectLayer(b.fx,13):'',
    });
    if(styled==='' && !opt.review)return '';
    const part=b.type==='spec'?b.presentation??'details':b.type;
    const cls = b.type==='spec' && b.sizeGuide && !page.productCampaign && !page.campaign ? 'pad light'
      : styled!==undefined && page.campaign ? campaignClass(page)+(mo?' mo':'')
      : styled!==undefined && page.productCampaign && !page.beautyStyle
      ? ['prd','prd-'+page.product.category,'prd-'+part,mo?'mo':''].map(esc).join(' ') : styled!==undefined ? ['bty',esc(page.beautyStyle!), 'b-'+esc(part), mo?'mo':'',
      part==='formula'||part==='empathy'?'b-'+esc(page.beautyStyle!)+'-contrast':''].join(' ') : [base, tone, b.type === 'empathy' ? 'empathy' : '', mo ? 'mo' : '', (b.type === 'buy' || b.type === 'outro') && drawsLayer(b.fx) ? 'has-fx' : ''].filter(Boolean).join(' ');
    const padTop = styled===undefined && ['spec', 'reviews'].includes(b.type) && i > 0 && toneOf(page.blocks[i - 1], i - 1) === tone ? ' style="padding-top:24px"' : '';
    const inner = styled ?? (renderers[b.type] as (c: Ctx, b: Block) => string)(ctx, b);
    return `<section${b.type === 'buy' ? ' id="buy"' : ''} class="${cls}" data-section="${String(i + 1).padStart(2, '0')}-${esc(b.id)}" data-stage="${stageOf[b.type]}"${mo ? ` data-motion="${mo.kind}" data-seconds="${mo.seconds}"` : ''}${padTop}>\n${inner}\n${notesFor(ctx, b)}</section>`;
  }).join('\n');
  const o = page.product.offer;
  const buyIdx = page.blocks.findIndex(b => b.type === 'buy');
  const cta = buyIdx >= 0 && opt.mode !== 'static'
    ? `<div class="cta-bar" id="cta"><div><small>${esc(page.product.name)}</small><b>${o.price != null ? `${won(o.price)}원` : '구매 안내'}</b></div><a href="${o.url ? esc(o.url) : '#buy'}"${o.url ? ' target="_blank" rel="noopener"' : ''}>구매하기</a></div>`
    : '';
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=860">
<title>${esc(page.product.name)} 상세페이지</title>
<style>${css(page, opt)}${editorialCss}${page.campaign?campaignCss:page.beautyStyle?beautyCss:page.productCampaign?productCss:''}${page.blocks.some(b=>b.type==='spec' && b.sizeGuide)?sizeGuideCss:''}${page.campaign?.publication?publicationCss:''}</style></head>
<body class="${[opt.mode === 'static' ? 'static' : '', page.typeScale === 'mobile' ? 'm360' : '', opt.readable ? 'rd ' + esc(page.theme) : ''].filter(Boolean).join(' ')}"><div class="page" id="page">
${sections}
</div>
${cta}
<script>
(function(){var q=new URLSearchParams(location.search);if(q.has('static'))document.body.classList.add('static');
var s=document.querySelectorAll('.mo');if(!('IntersectionObserver' in window)){s.forEach(function(e){e.classList.add('run')});return}
var io=new IntersectionObserver(function(es){es.forEach(function(e){e.target.classList.toggle('run',e.isIntersecting)})},{threshold:.15});
s.forEach(function(e){io.observe(e)});
var cta=document.getElementById('cta'),hero=document.querySelector('section[data-stage="hook"]'),buy=document.querySelector('section[data-stage="action"]');
if(cta&&hero&&buy){var vis={};var o2=new IntersectionObserver(function(es){es.forEach(function(e){vis[e.target===hero?'h':'b']=e.isIntersecting});cta.classList.toggle('show',!vis.h&&!vis.b)},{threshold:0});o2.observe(hero);o2.observe(buy);}
document.body.dataset.layout=JSON.stringify([].map.call(document.querySelectorAll('section[data-section]'),function(e){return [e.dataset.section,e.offsetTop,e.offsetHeight]}));})();
</script></body></html>`;
}
