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
  photos: {src: string; role: PageImage['role']; alt?: string}[];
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
const picks = ['가까이 보기', '다른 각도', '디테일', '함께 보기'];

export function newPageId() {
  return 'dp-' + (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/[^a-z0-9]/gi, '').slice(0, 20);
}

export function draftFromInput(input: DraftInput, projectId = newPageId()): DetailPage {
  const images: PageImage[] = input.photos.map((p, i) => ({id: `p${i + 1}`, src: p.src, role: p.role, alt: p.alt?.trim() || `${input.name} 사진 ${i + 1}`}));
  const scene = images.find(i => i.role === 'scene');
  const products = images.filter(i => i.role !== 'scene');
  const heroImage = scene ?? products[0];
  const points = input.points.map(s => s.trim()).filter(Boolean).slice(0, 6);
  const text = [...points, ...(input.facts ?? []).map(f => `${f.label} ${f.value ?? ''}`)].join(' ');
  const facts: Fact[] = (input.facts ?? []).filter(f => f.label.trim()).map((f, i) => ({key: `f${i + 1}`, label: f.label.trim(), value: f.value?.trim() || null, source: '판매자 입력'}));

  const blocks: Block[] = [];
  if (heroImage) blocks.push({
    id: 'hero', type: 'hero', variant: scene ? 'scene' : 'studio', image: heroImage.id,
    title: wrapUnits(input.name, 10, 3), lead: points[0] ? wrapUnits(points[0], 28, 2) : [],
    motion: pickHeroMotion(scene ? 'scene' : 'studio', input.category, text, input.name),
  });
  // '한눈에' 구역은 정확히 3개 포인트일 때만 (rules.ts 밀도 규칙)
  if (points.length >= 3) blocks.push({
    id: 'glance', type: 'glance', eyebrow: 'POINT', title: ['한눈에 보는', '[[핵심 포인트]]'],
    points: points.slice(0, 3).map(p => { const [t, ...rest] = wrapUnits(p, 8, 4); return {title: t, sub: wrapUnits(rest.join(' '), 12, 2)}; }),
  });
  if (products.length >= 2) blocks.push({
    id: 'features', type: 'features', eyebrow: 'DETAIL', title: ['자세히', '[[살펴보기]]'],
    items: products.slice(0, 3).map((im, i) => { const [t, ...rest] = points[i] ? wrapUnits(points[i], 12, 4) : [picks[i]]; return {image: im.id, title: t, body: wrapUnits(rest.join(' '), 28, 2)}; }),
  });
  const gallery = images.filter(i => i.id !== heroImage?.id).slice(0, 4);
  if (gallery.length >= 2) blocks.push({
    id: 'gallery', type: 'gallery', eyebrow: 'GALLERY', title: ['구석구석', '[[확인해 보세요]]'],
    tiles: gallery.map((im, i) => ({image: im.id, title: picks[i]})),
  });
  blocks.push({id: 'spec', type: 'spec', eyebrow: 'SPEC', title: ['상품 정보']});
  blocks.push({id: 'reviews', type: 'reviews', eyebrow: 'REVIEW', title: ['구매 후기']});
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
