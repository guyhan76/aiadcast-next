import type {Block, Category, DetailPage, Fact, PageImage} from './schema.ts';
import {defaultThemeFor} from './themes.ts';
import {pickActionFx, pickHeroMotion} from './motion.ts';
import {textUnits} from './rules.ts';

// 판매자 입력만으로 만드는 무료 초안.
// AI 기획(유료) 없이도 같은 블록·테마·규칙으로 페이지를 세우고, 판매자가 구역별로 고쳐 쓰게 한다.
// 판매자가 쓴 문장만 옮겨 담고, 없는 내용은 지어내지 않는다(빈 칸은 검수에서 '판매자 확인'으로 표시).

export type DraftInput = {
  name: string;
  category: Category;
  /** 한 줄에 하나씩, 상품의 장점·특징 */
  points: string[];
  /** text: 글자가 들어간 상세 이미지(캡처). 자르지 않고 상세 이미지 구역에 통째로 넣는다. */
  photos: {src: string; role: PageImage['role']; alt?: string; text?: boolean}[];
  facts?: {label: string; value: string | null}[];
  price?: number | null;
  delivery?: string | null;
  badge?: string | null;
  url?: string | null;
  event?: string | null;
};

/** 낱말 단위로 줄을 나눈다. 한 줄 폭은 rules.ts 의 textUnits 기준(한글 1자 = 1). 넘치는 낱말은 마지막 줄에서 잘린다. */
export function wrapUnits(text: string, limit: number, maxLines = 2): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (textUnits(next) <= limit) { line = next; continue; }
    if (line) out.push(line);
    if (out.length >= maxLines) return out;
    line = word;
    while (textUnits(line) > limit) line = line.slice(0, -1);
  }
  if (line && out.length < maxLines) out.push(line);
  return out;
}
/** 한 문장을 짧은 제목과 설명으로 나눈다. 조사·연결 어미에서 끊고, 설명이 낱말 하나만 남지 않게 한다. */
export function splitPoint(text: string, limit: number): [string, string] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (textUnits(words.join(' ')) <= limit) return [words.join(' '), ''];
  const fits = [];
  for (let i = 1; i < words.length; i++) if (textUnits(words.slice(0, i).join(' ')) <= limit) fits.push(i);
  if (!fits.length) return [wrapUnits(text, limit, 1)[0] ?? '', text];
  const ok = fits.filter(i => words.length - i >= 2);
  const pool = ok.length ? ok : fits;
  const ends = (re: RegExp) => pool.filter(i => re.test(words[i - 1]));
  const clause = ends(/(?:라|고|서|며|면|는데|니까)$/), particle = ends(/(?:이|가|은|는|도|로|에|의|와|과|을|를)$/);
  const cut = (clause.length ? clause : particle.length ? particle : pool).at(-1)!;
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}
const picks = ['가까이 보기', '다른 각도', '디테일', '함께 보기'];

export function newPageId() {
  return 'dp-' + (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/[^a-z0-9]/gi, '').slice(0, 20);
}

export function draftFromInput(input: DraftInput, projectId = newPageId()): DetailPage {
  const images: PageImage[] = input.photos.map((p, i) => ({id: `p${i + 1}`, src: p.src, role: p.role, alt: p.alt?.trim() || `${input.name} 사진 ${i + 1}`, ...(p.text ? {text: true} : {})}));
  // 글자가 있는 사진은 네모 칸에 잘라 넣지 않는다(대표 확인 2026-12-13): 상세 이미지 구역에 원래 비율 그대로.
  const clean = images.filter(i => !i.text);
  const textImages = images.filter(i => i.text);
  const scene = clean.find(i => i.role === 'scene');
  const products = clean.filter(i => i.role !== 'scene');
  const heroImage = scene ?? products[0];
  const points = input.points.map(s => s.trim()).filter(Boolean).slice(0, 6);
  const text = [...points, ...(input.facts ?? []).map(f => `${f.label} ${f.value ?? ''}`)].join(' ');
  const facts: Fact[] = (input.facts ?? []).filter(f => f.label.trim()).map((f, i) => ({key: `f${i + 1}`, label: f.label.trim(), value: f.value?.trim() || null, source: '판매자 입력'}));

  // 사진이 적으면 페이지를 짧게 (2026-12-12 ChatGPT·Gemini 비평): 같은 사진은 한 번씩, 빈 후기·억지 구역은 넣지 않는다.
  const blocks: Block[] = [];
  blocks.push({
    id: 'hero', type: 'hero', variant: scene ? 'scene' : 'studio', image: heroImage?.id ?? '',
    title: wrapUnits(input.name, 10, 3), lead: points[0] ? wrapUnits(points[0], 28, 2) : [],
    motion: heroImage ? pickHeroMotion(scene ? 'scene' : 'studio', input.category, text, input.name) : 'none',
  });
  const others = clean.filter(i => i.id !== heroImage?.id);
  const rest = points.slice(1).length ? points.slice(1) : points.slice(0, 1);
  const featureCount = Math.min(3, others.length, rest.length);
  if (featureCount > 0) blocks.push({
    id: 'features', type: 'features', eyebrow: 'POINT', title: [`${wrapUnits(input.name, 12, 1)[0] ?? ''}`, '[[선택하는 이유]]'],
    items: others.slice(0, featureCount).map((im, i) => { const [t, body] = splitPoint(rest[i], 12); return {image: im.id, title: t, body: wrapUnits(body, 28, 2)}; }),
  });
  else if (points.length >= 3) blocks.push({
    id: 'glance', type: 'glance', eyebrow: 'POINT', title: ['한눈에 보는', '[[핵심 포인트]]'],
    points: points.slice(0, 3).map(p => { const [t, ...more] = wrapUnits(p, 8, 4); return {title: t, sub: wrapUnits(more.join(' '), 12, 2)}; }),
  });
  const gallery = others.slice(featureCount, featureCount + 4);
  if (gallery.length >= 2) blocks.push({
    id: 'gallery', type: 'gallery', eyebrow: 'GALLERY', title: ['구석구석', '[[확인해 보세요]]'],
    tiles: gallery.map((im, i) => ({image: im.id, title: picks[i]})),
  });
  // 첫 상세 이미지 위에만 짧은 머리말(앱이 만든 구역과 판매자 이미지 사이를 잇는다).
  textImages.forEach((im, i) => blocks.push({id: `panel-${i + 1}`, type: 'panel', image: im.id, ...(i === 0 ? {eyebrow: 'DETAIL', title: ['상세 정보']} : {})}));
  if (facts.length) blocks.push({id: 'spec', type: 'spec', eyebrow: 'SPEC', title: ['상품 정보']});
  blocks.push({id: 'buy', type: 'buy', title: ['구매 안내']});
  const fx = pickActionFx([input.event ?? '', input.badge ?? '', text].join(' '), input.event ?? '');
  blocks.push({id: 'outro', type: 'outro', title: wrapUnits(input.name, 12, 2), ...(fx ? {fx} : {})});

  return {
    version: 1, projectId, theme: defaultThemeFor[input.category] ?? 'paper-mint', images, blocks,
    product: {
      id: projectId, name: input.name, category: input.category, facts, reviews: [],
      offer: {price: input.price ?? null, delivery: input.delivery ?? null, badge: input.badge ?? null, url: input.url ?? null, policies: [{label: '교환·반품', value: null}]},
    },
  };
}

// ───────────── 4구간 시제품 (대표 요청서 2026-12-11) ─────────────
// ① 핵심 혜택 + 대표 이미지 ② 구매를 설득하는 특징 1개 ③ 같은 특징의 4~6초 무음 시연 ④ 확인된 규격·혜택 + 구매 유도.
// 원본 사진만 쓰고(생성 AI로 다시 그리지 않음), 제목·가격·규격은 모두 따로 고칠 수 있는 글자로 둔다.
// 360px 휴대폰에서 읽히도록 큰 글자 기준(typeScale: 'mobile')으로 만든다.

export type PrototypeInput = Omit<DraftInput, 'points'> & {
  /** ① 가장 큰 구매 이유 한 문장 */
  benefit: string;
  /** ②③ 설득할 특징 이름과 설명 */
  featureTitle: string;
  featureBody?: string;
  /** ③ 확대할 곳(사진 대비 %), 기본 가운데 */
  focus?: {x: number; y: number};
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function prototypeFromInput(input: PrototypeInput, projectId = newPageId()): DetailPage {
  const images: PageImage[] = input.photos.map((p, i) => ({id: `p${i + 1}`, src: p.src, role: p.role, alt: p.alt?.trim() || `${input.name} 사진 ${i + 1}`}));
  const originals = images.filter(i => i.role !== 'scene');
  const heroImage = originals[0] ?? images[0];
  const featureImage = originals[1] ?? heroImage;
  const facts: Fact[] = (input.facts ?? []).filter(f => f.label.trim()).map((f, i) => ({key: `f${i + 1}`, label: f.label.trim(), value: f.value?.trim() || null, source: '판매자 입력'}));
  const fx = clamp(input.focus?.x ?? 50, 5, 95), fy = clamp(input.focus?.y ?? 50, 5, 95);
  const featureTitle = input.featureTitle.trim() || '핵심 특징';
  const body = input.featureBody?.trim() ?? '';
  const blocks: Block[] = [];
  if (heroImage) blocks.push({
    id: 'hero', type: 'hero', variant: 'studio', image: heroImage.id, motion: 'none',
    title: wrapUnits(input.name, 9, 3), lead: wrapUnits(input.benefit, 20, 2),
    ...(input.badge?.trim() ? {badges: [input.badge.trim()]} : {}),
  });
  if (featureImage) {
    blocks.push({
      id: 'feature', type: 'features', eyebrow: 'POINT', title: wrapUnits(featureTitle, 11, 2),
      items: [{image: featureImage.id, title: wrapUnits(featureTitle, 8, 1)[0] ?? featureTitle, body: wrapUnits(body, 18, 2)}],
    });
    blocks.push({
      id: 'demo', type: 'demo', eyebrow: 'MOTION', title: ['직접 보면', `[[${wrapUnits(featureTitle, 9, 1)[0] ?? featureTitle}]]`],
      image: featureImage.id, focus: {x: fx, y: fy}, zoom: 1.8, seconds: 5,
      callouts: [{x: fx, y: fy, lx: fx > 50 ? clamp(fx - 40, 4, 60) : clamp(fx + 12, 10, 70), ly: fy > 30 ? clamp(fy - 18, 6, 94) : clamp(fy + 18, 6, 94), title: wrapUnits(featureTitle, 6, 1)[0] ?? featureTitle}],
    });
  }
  blocks.push({id: 'buy', type: 'buy', title: ['구매 안내'], facts: true});
  return {
    version: 1, projectId, theme: defaultThemeFor[input.category] ?? 'paper-mint', images, blocks, typeScale: 'mobile',
    product: {
      id: projectId, name: input.name, category: input.category, facts, reviews: [],
      offer: {price: input.price ?? null, delivery: input.delivery ?? null, badge: input.badge ?? null, url: input.url ?? null, policies: [{label: '교환·반품', value: null}]},
    },
  };
}
