import {effectCss, effectLayer, type EffectId} from './effects.ts';

// 카드형 상세페이지 (대표 시안 2026-12-11).
// 사진은 다시 그리지 않고 원본 그대로, 자르거나 확대하지 않는다(contain).
// 움직임은 제목이 올라오고 강조 띠가 그어지는 것과 기존 분위기 효과뿐이다.
// 값(가격 등)은 판매자가 넣은 것만 쓰고, 넣지 않은 정보는 만들어 내지 않는다.

export const CARD_W = 360;
export const CARD_H = 640;

export type Mood = 'clean' | 'warm' | 'premium' | 'vivid';
export type CardPhoto = {id: string; src: string; bg?: string; plain?: boolean};
export type CardKind = 'hero' | 'detail' | 'buy';
export type Card = {
  id: string;
  kind: CardKind;
  photo?: string;
  title: string;
  highlight: string;
  sub: string;
  price?: string;
  badge?: string;
  note?: string;
};
export type CardPage = {
  version: 1;
  id: string;
  name: string;
  mood: Mood;
  photos: CardPhoto[];
  cards: Card[];
  createdAt: string;
  updatedAt: string;
  /** 다시 만들 때 입력 화면을 채우기 위한 원문 */
  input?: {description: string; request: string};
};
export type CardInput = {name: string; description?: string; request?: string; photos: CardPhoto[]};

type MoodStyle = {label: string; dark: boolean; bg: string; ink: string; soft: string; acc: string; hlInk: string; fx: Partial<Record<CardKind, EffectId>>};
export const moods: Record<Mood, MoodStyle> = {
  clean: {label: '깔끔하게', dark: false, bg: '#f4f4f2', ink: '#111827', soft: '#374151', acc: '#ffd23f', hlInk: '#111827', fx: {hero: 'sweep', buy: 'sparkle'}},
  warm: {label: '따뜻하게', dark: false, bg: '#f7efe4', ink: '#2b1d14', soft: '#5b4636', acc: '#f4a261', hlInk: '#2b1d14', fx: {hero: 'sunbeam', buy: 'bokeh'}},
  premium: {label: '고급스럽게', dark: true, bg: '#0f172a', ink: '#ffffff', soft: '#cbd5e1', acc: '#d8b36a', hlInk: '#111827', fx: {hero: 'motes', buy: 'sweep'}},
  vivid: {label: '활기차게', dark: true, bg: '#121212', ink: '#ffffff', soft: '#d4d4d4', acc: '#c6ff3d', hlInk: '#111111', fx: {hero: 'speed', buy: 'sparkle'}},
};
export const moodIds = Object.keys(moods) as Mood[];

export const SECONDS_PER_CARD = 3;
export const maxCards = 6;
export const maxPhotos = 10;
export const newDetailCopy = (n: number) => ({title: detailTitles[n % 3], highlight: detailHighlights[n % 3]});

const detailTitles = ['자세히 보면', '이런 점도 좋아요', '구석구석 꼼꼼하게'];
const detailHighlights = ['가까이에서 확인하세요', '직접 보면 알 수 있어요', '하나하나 살펴보세요'];

/** 상세설명을 한 줄·한 문장 단위로 나눈다. */
export function splitSentences(text: string): string[] {
  return text.split(/\n+|(?<=[.!?。])\s+|(?<=[다요]\.)/).map(x => x.trim().replace(/^[-•·*\d.)\s]+(?=\S)/, '')).filter(x => x.length > 1);
}
const PRICE = /(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/;
const strip = (x: string) => x.replace(/[.。!]+$/, '').trim();

/** 추가요청의 낱말로 분위기를 고른다. */
export function moodFromRequest(text: string): Mood {
  if (/고급|프리미엄|럭셔리|블랙|세련/.test(text)) return 'premium';
  if (/따뜻|감성|포근|아늑|내추럴|자연/.test(text)) return 'warm';
  if (/활기|역동|스포츠|강렬|힙|트렌디|비비드/.test(text)) return 'vivid';
  return 'clean';
}

/**
 * 자동 구성(무료, AI 호출 없음). 문구는 판매자가 적은 이름·상세설명·추가요청에서만 가져온다.
 * 짧은 문장은 강조 문구로, 긴 문장은 설명으로 쓴다. 가격·배송 혜택도 적힌 것만 넣는다.
 */
export function draftCards(input: CardInput, id: string, now = new Date().toISOString()): CardPage {
  const name = input.name.trim();
  const description = input.description?.trim() ?? '';
  const request = input.request?.trim() ?? '';
  const all = `${description}\n${request}`;
  const priceMatch = PRICE.exec(description);
  const lines = splitSentences(description).filter(x => !PRICE.test(x));
  // 짧은 줄(18자 이내)은 큰 강조 문구, 바로 뒤의 긴 줄은 그 카드의 설명이 된다.
  const units: {highlight?: string; sub?: string}[] = [];
  for (const raw of lines) {
    const t = strip(raw), last = units[units.length - 1];
    if (t.length <= 18) units.push({highlight: t});
    else if (last && last.highlight && !last.sub) last.sub = t;
    else units.push({sub: t});
  }
  const copy = (u: {highlight?: string; sub?: string} | undefined, fallback: string) => ({highlight: u?.highlight ?? fallback, sub: u?.sub ?? ''});
  const [main, ...rest] = input.photos;
  const cards: Card[] = [{id: 'hero', kind: 'hero', photo: main?.id, title: name, ...copy(units[0], '새롭게 만나보세요')}];
  const details = Math.min(maxCards - 2, Math.max(rest.length, input.photos.length > 1 ? units.length - 1 : Math.min(1, units.length - 1)));
  for (let i = 0; i < details; i++) {
    const photo = rest[i] ?? input.photos[(i + 1) % input.photos.length];
    cards.push({id: `detail-${i + 1}`, kind: 'detail', photo: photo?.id, title: detailTitles[i % 3], ...copy(units[i + 1], detailHighlights[i % 3])});
  }
  const perks = [/무료\s?배송/.test(all) ? '무료배송' : '', /당일\s?(?:출발|발송|배송)|오늘\s?출발/.test(all) ? '오늘 출발' : ''].filter(Boolean).join(' · ');
  cards.push({id: 'buy', kind: 'buy', photo: main?.id, title: name, highlight: '지금 만나보세요', sub: '', price: priceMatch ? formatPrice(priceMatch[1]) : '', badge: perks, note: ''});
  return {version: 1, id, name, mood: moodFromRequest(request), photos: input.photos, cards, createdAt: now, updatedAt: now, input: {description, request}};
}

/** "29800", "29,800원" → "29,800원". 숫자가 아니면 적은 그대로 둔다. */
export function formatPrice(v: string): string {
  const digits = v.replace(/[,\s원]/g, '');
  if (!/^\d+$/.test(digits)) return v.trim();
  return Number(digits).toLocaleString('ko-KR') + '원';
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

export type CardRenderMode = 'live' | 'video' | 'static';
export type CardRenderOptions = {mode?: CardRenderMode; width?: number; edit?: boolean};

const css = (m: MoodStyle) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:${m.bg}}
body{font-family:'Noto Sans KR Variable','Noto Sans KR','Noto Sans CJK KR','Apple SD Gothic Neo',sans-serif;letter-spacing:-.02em;-webkit-font-smoothing:antialiased;--acc:${m.acc};width:${CARD_W}px}
#cards{display:block}
.card{position:relative;width:${CARD_W}px;height:${CARD_H}px;overflow:hidden;background:var(--bg,${m.bg});color:${m.ink}}
.txt{position:absolute;left:28px;right:24px;top:44px;z-index:3}
.t{font-size:34px;line-height:1.24;font-weight:850;word-break:keep-all;overflow-wrap:anywhere}
.hl{display:inline;padding:0 6px;margin-left:-6px;-webkit-box-decoration-break:clone;box-decoration-break:clone;color:${m.hlInk};background:linear-gradient(var(--acc),var(--acc)) 0 0/100% 100% no-repeat}
.sub{margin-top:14px;padding-left:12px;border-left:3px solid var(--acc);font-size:16px;line-height:1.55;color:${m.soft};font-weight:500;word-break:keep-all}
.ph{position:absolute;left:20px;right:20px;top:206px;bottom:24px;display:flex;align-items:flex-end;justify-content:center;z-index:1}
.ph img{display:block;max-width:100%;max-height:100%;object-fit:contain}
.card:not(.plain) .ph img{border-radius:18px;box-shadow:0 18px 40px rgba(0,0,0,${m.dark ? '.45' : '.16'})}
.k-buy .ph{top:190px;bottom:150px}
.price{position:absolute;left:28px;right:24px;bottom:36px;z-index:3}
.badge{display:inline-block;background:${m.dark ? m.acc : '#111827'};color:${m.dark ? m.hlInk : '#fff'};font-size:14px;font-weight:700;border-radius:99px;padding:6px 12px;margin-bottom:8px}
.won{font-size:34px;font-weight:900;line-height:1.2}
.note{font-size:14px;color:${m.soft};margin-top:4px}
.fx{z-index:2}
${effectCss}
/* 움직임: 시간 기준(영상) */
@keyframes up{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes wipe{from{background-size:0 100%;color:${m.ink}}to{background-size:100% 100%;color:${m.hlInk}}}
@keyframes settle{from{opacity:0;transform:translateY(28px)}to{opacity:1;transform:none}}
.anim .t{animation:up .6s .1s cubic-bezier(.2,.8,.2,1) both}
.anim .hl{animation:wipe .55s .55s cubic-bezier(.2,.8,.2,1) both}
.anim .sub{animation:up .6s .9s cubic-bezier(.2,.8,.2,1) both}
.anim .ph{animation:settle 1s .1s cubic-bezier(.2,.8,.2,1) both}
.anim .badge{animation:up .5s .9s both}.anim .won{animation:up .5s 1.05s both}.anim .note{animation:up .5s 1.2s both}
/* 미리보기: 화면에 들어올 때 움직인다(지원하지 않는 브라우저는 처음 한 번) */
@supports (animation-timeline: view()){
.scroll .card:not(:first-child) :is(.t,.hl,.sub,.ph,.badge,.won,.note){animation-timeline:view();animation-range:entry 30% entry 100%;animation-delay:0s}
}
.static .fx{display:none}
.edit .card{cursor:pointer}
.edit .card:after{content:'';position:absolute;inset:0;border:3px solid transparent;z-index:9;pointer-events:none}
.edit .card.sel:after{border-color:var(--acc)}
.edit .card.todo .txt:after{content:'눌러서 문구 고치기';display:inline-block;margin-top:10px;font-size:12px;font-weight:700;background:rgba(0,0,0,.6);color:#fff;border-radius:99px;padding:4px 10px}
`;

/** 기본 문장 그대로인 카드(미리보기에서 고치도록 안내). */
export function isDefaultText(card: Card): boolean {
  if (card.kind === 'hero') return card.highlight === '새롭게 만나보세요';
  if (card.kind === 'buy') return card.highlight === '지금 만나보세요' && !card.price && !card.badge;
  return detailTitles.includes(card.title) && detailHighlights.includes(card.highlight);
}

function cardHtml(page: CardPage, card: Card, m: MoodStyle, seed: number, sel?: string, edit?: boolean): string {
  const photo = page.photos.find(p => p.id === card.photo);
  // 배경이 고른 단색 사진은 배경색을 이어 붙여 사진 경계가 보이지 않게 한다(밝은 분위기만).
  const plain = !!photo?.plain && !m.dark;
  const bg = plain && photo?.bg ? photo.bg : m.bg;
  const fxId = m.fx[card.kind];
  const lines = card.title.trim() ? `${esc(card.title.trim())}<br>` : '';
  const hl = card.highlight.trim() ? `<span class="hl">${esc(card.highlight.trim())}</span>` : '';
  const sub = card.sub.trim() ? `<p class="sub">${esc(card.sub.trim())}</p>` : '';
  const price = card.kind === 'buy' && (card.price || card.badge || card.note)
    ? `<div class="price">${card.badge ? `<span class="badge">${esc(card.badge)}</span>` : ''}${card.price ? `<p class="won">${esc(card.price)}</p>` : ''}${card.note ? `<p class="note">${esc(card.note)}</p>` : ''}</div>`
    : '';
  const cls = ['card', `k-${card.kind}`, plain ? 'plain' : '', sel === card.id ? 'sel' : '', edit && isDefaultText(card) ? 'todo' : ''].filter(Boolean).join(' ');
  return `<section class="${cls}" data-card="${esc(card.id)}" style="--bg:${bg}">${photo ? `<div class="ph"><img src="${esc(photo.src)}" alt=""></div>` : ''}${fxId ? effectLayer(fxId, seed) : ''}<div class="txt"><p class="t">${lines}${hl}</p>${sub}</div>${price}</section>`;
}

/** 카드 묶음 문서. width 를 주면 그 폭으로 확대해 그린다(내보내기 860px·영상 720px). */
export function renderCards(page: CardPage, opt: CardRenderOptions & {selected?: string} = {}): string {
  const m = moods[page.mood] ?? moods.clean;
  const mode = opt.mode ?? 'live';
  const zoom = opt.width ? opt.width / CARD_W : 1;
  const body = ['dc', mode === 'static' ? 'static' : 'anim', mode === 'live' ? 'scroll' : '', opt.edit ? 'edit' : ''].filter(Boolean).join(' ');
  const cards = page.cards.map((c, i) => cardHtml(page, c, m, 3 + i * 2, opt.selected, opt.edit)).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css(m)}${zoom !== 1 ? `body{zoom:${zoom}}` : ''}</style></head><body class="${body}"><main id="cards">${cards}</main></body></html>`;
}

export function videoSeconds(page: CardPage): number {
  return page.cards.length * SECONDS_PER_CARD;
}

/** 카드 묶음이 저장해도 되는 모양인지 확인한다(저장소에서 읽은 값 검사). */
export function isCardPage(v: unknown): v is CardPage {
  const p = v as CardPage;
  return !!p && p.version === 1 && typeof p.id === 'string' && typeof p.name === 'string' && p.mood in moods &&
    Array.isArray(p.photos) && Array.isArray(p.cards) && p.cards.every(c => typeof c.id === 'string' && ['hero', 'detail', 'buy'].includes(c.kind));
}
