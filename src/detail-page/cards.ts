import {effectCss, effectLayer, type EffectId} from './effects.ts';

// 카드형 상세페이지 (대표 시안 2026-12-11).
// 사진은 다시 그리지 않고 원본 그대로, 자르거나 확대하지 않는다(contain).
// 움직임은 제목이 올라오고 강조 띠가 그어지는 것과 기존 분위기 효과뿐이다.
// 값(가격 등)은 판매자가 넣은 것만 쓰고, 넣지 않은 정보는 만들어 내지 않는다.

export const CARD_W = 360;
export const CARD_H = 640;

export type Mood = 'clean' | 'warm' | 'premium' | 'vivid';
/** capture: 글자가 많은 화면 캡처로 보임(기기 안 판별), keep: 판매자가 그대로 쓰기로 함 */
export type CardPhoto = {id: string; src: string; bg?: string; plain?: boolean; capture?: boolean; keep?: boolean};
/** grid: 성분·특징 2~4칸, checks: 체크 목록 2~3개, scenes: 고민·사용 상황 2~3칸 */
export type CardKind = 'hero' | 'detail' | 'grid' | 'checks' | 'scenes' | 'buy';
export const listKinds = ['grid', 'checks', 'scenes'] as const;
export type ListKind = typeof listKinds[number];
export type CardItem = {label: string; text?: string};
export const isListKind = (k: CardKind): k is ListKind => (listKinds as readonly string[]).includes(k);
export const listLimits: Record<ListKind, {min: number; max: number; label: string}> = {
  grid: {min: 2, max: 4, label: '성분·특징'},
  checks: {min: 2, max: 3, label: '체크 목록'},
  scenes: {min: 2, max: 3, label: '고민·사용 상황'},
};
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
  items?: CardItem[];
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
  /** AI가 찾은 맞춤법 의심(입력 표기 → 제안). 판매자가 고치기를 누를 때만 바뀐다. */
  spelling?: {text: string; suggestion: string}[];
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
/** 자동 구성 최대 구역 수(AI와 같음). 미리보기에서 직접 추가하면 maxCards 까지. */
export const draftMaxCards = 6;
export const maxCards = 8;
export const maxPhotos = 10;
// 예전에 저장한 페이지의 기본 문구(지금은 기본 문구를 만들지 않고 비워 둔다).
const legacyTitles = ['자세히 보면', '이런 점도 좋아요', '구석구석 꼼꼼하게'];
const legacyHighlights = ['가까이에서 확인하세요', '직접 보면 알 수 있어요', '하나하나 살펴보세요', '새롭게 만나보세요'];

/** 상세설명을 한 줄·한 문장 단위로 나눈다. */
export function splitSentences(text: string): string[] {
  return text.split(/\n+|(?<=[.!?。])\s+|(?<=[다요]\.)/).map(x => x.trim().replace(/^(?:[-•·*]+|\d{1,2}[.)])\s*(?=\S)/, '')).filter(x => x.length > 1);
}
const PRICE = /(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/;
const strip = (x: string) => x.replace(/[.。!]+$/, '').trim();
const squash = (s: string) => s.replace(/\s+/g, '');

export type CopyUnit = {highlight?: string; sub?: string};
export type ListUnit = {kind: ListKind; title: string; items: CardItem[]};

// "주요 성분: 베타글루칸, 히알루론산, 감초 뿌리" 처럼 이름표와 쉼표 목록으로 적은 줄.
const LIST_LINE = /^([^:：]{1,14})[:：]\s*(.+)$/u;
function listKindOf(label: string): ListKind | undefined {
  if (/성분|원료|소재|재질|원재료/u.test(label)) return 'grid';
  if (/고민|추천|이런\s?분|사용\s?(?:상황|장면|시간)|언제/u.test(label)) return 'scenes';
  if (/특징|장점|포인트|체크|안심|인증|테스트/u.test(label)) return 'checks';
  return undefined;
}
function listUnit(line: string): ListUnit | undefined {
  const m = LIST_LINE.exec(line.trim());
  if (!m) return undefined;
  const kind = listKindOf(m[1]);
  if (!kind) return undefined;
  const items = m[2].split(/\s*[,，·/]\s*/u).map(strip).filter(Boolean);
  const {min, max} = listLimits[kind];
  if (items.length < min || items.length > max || items.some(x => x.length > 24)) return undefined;
  return {kind, title: m[1].trim(), items: items.map(label => ({label}))};
}

/** 상세설명을 문구 단위로 나눈다. 짧은 줄(18자 이내)은 강조 문구, 바로 뒤의 긴 줄은 그 설명. 목록 줄은 따로 모은다. */
export function copyUnits(description: string): {units: CopyUnit[]; lists: ListUnit[]} {
  const units: CopyUnit[] = [], lists: ListUnit[] = [];
  for (const raw of description.split(/\n+/)) {
    const list = listUnit(raw);
    if (list) { lists.push(list); continue; }
    for (const line of splitSentences(raw).filter(x => !PRICE.test(x))) {
      const t = strip(line), last = units[units.length - 1];
      if (t.length <= 18) units.push({highlight: t});
      else if (last && last.highlight && !last.sub) last.sub = t;
      else units.push({sub: t});
    }
  }
  return {units, lists};
}

/** 상세설명에 적었지만 아직 어느 구역에도 넣지 않은 문구. */
export function unusedUnits(page: CardPage): CopyUnit[] {
  const used = new Set(page.cards.flatMap(c => [c.highlight, c.sub, c.title]).map(x => squash(x ?? '')).filter(Boolean));
  return copyUnits(page.input?.description ?? '').units.filter(u => !(u.highlight && used.has(squash(u.highlight))) && !(u.sub && used.has(squash(u.sub))));
}

const SPEC = /^(?:\d+(?:[.,]\d+)?\s*(?:ml|mL|ML|l|L|g|kg|mg|oz|개입|개|입|매|팩|세트|박스|병|장|봉|포|정|캡슐|cm|mm|m|인분|ea|EA|구|켤레|벌|종)|\d+\s*[x×]\s*\d+\s*\S*)$/u;
/** 상품명에서 끝의 용량·수량을 떼어 작은 글자로 쓴다. "랑콤 제니피끄 세럼, 50ml, 1개" → 이름 "랑콤 제니피끄 세럼", 규격 "50ml · 1개". 애매하면 그대로 둔다. */
export function splitName(name: string): {main: string; spec: string} {
  const parts = name.trim().split(/\s*,\s*/u).filter(Boolean);
  const spec: string[] = [];
  while (parts.length > 1 && SPEC.test(parts[parts.length - 1])) spec.unshift(parts.pop()!);
  let main = parts.join(', ');
  if (!spec.length) {
    const words = main.split(/\s+/u);
    while (words.length > 1 && SPEC.test(words[words.length - 1])) spec.unshift(words.pop()!);
    main = words.join(' ');
  }
  return {main, spec: spec.join(' · ')};
}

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
 * 채울 문구가 없으면 기본 문구를 지어 넣지 않고 비워 둔다(미리보기에서 '문구 없음'으로 알려 준다).
 * 사진과 문구는 순서대로 짝지으므로, 미리보기의 '사진과 문구 맞추기'에서 고친다.
 */
export function draftCards(input: CardInput, id: string, now = new Date().toISOString()): CardPage {
  const name = input.name.trim();
  const description = input.description?.trim() ?? '';
  const request = input.request?.trim() ?? '';
  const all = `${description}\n${request}`;
  const priceMatch = PRICE.exec(description);
  const {units, lists} = copyUnits(description);
  const copy = (u: CopyUnit | undefined) => ({highlight: u?.highlight ?? '', sub: u?.sub ?? ''});
  const [main, ...rest] = input.photos;
  const cards: Card[] = [{id: 'hero', kind: 'hero', photo: main?.id, title: name, ...copy(units[0])}];
  const room = draftMaxCards - 2;
  const listCards = lists.slice(0, room);
  const details = Math.min(room - listCards.length, Math.max(rest.length, Math.min(2, units.length - 1)));
  for (let i = 0; i < details; i++) {
    const photo = rest[i] ?? input.photos[(i + 1) % input.photos.length];
    cards.push({id: `detail-${i + 1}`, kind: 'detail', photo: photo?.id, title: '', ...copy(units[i + 1])});
  }
  listCards.forEach((l, i) => cards.push({id: `${l.kind}-${i + 1}`, kind: l.kind, title: l.title, highlight: '', sub: '', items: l.items}));
  const perks = [/무료\s?배송/.test(all) ? '무료배송' : '', /당일\s?(?:출발|발송|배송)|오늘\s?출발/.test(all) ? '오늘 출발' : ''].filter(Boolean).join(' · ');
  cards.push({id: 'buy', kind: 'buy', photo: main?.id, title: name, highlight: '지금 만나보세요', sub: '', price: priceMatch ? formatPrice(priceMatch[1]) : '', badge: perks, note: ''});
  return {version: 1, id, name, mood: moodFromRequest(request), photos: input.photos, cards, createdAt: now, updatedAt: now, input: {description, request}};
}

/** 미리보기에서 새로 넣는 구역. 문구는 비워 두고 판매자가 채운다. */
export function newCard(kind: Exclude<CardKind, 'hero' | 'buy'>, photo?: string, unit?: CopyUnit): Card {
  const id = `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  if (isListKind(kind)) return {id, kind, title: '', highlight: '', sub: '', items: Array.from({length: listLimits[kind].min}, () => ({label: ''}))};
  return {id, kind, photo, title: '', highlight: unit?.highlight ?? '', sub: unit?.sub ?? ''};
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
.card{position:relative;width:${CARD_W}px;height:${CARD_H}px;overflow:hidden;background:var(--bg,${m.bg});color:${m.ink};display:flex;flex-direction:column}
.txt{position:relative;flex:none;padding:44px 24px 0 28px;z-index:3}
.t{font-size:34px;line-height:1.24;font-weight:850;word-break:keep-all;overflow-wrap:anywhere}
.t.long{font-size:30px}
.t{text-wrap:balance}
.foot{position:relative;z-index:3;margin:10px 24px 0 28px;font-size:12px;color:${m.soft};opacity:.85}
.spec{margin-top:8px;font-size:15px;font-weight:700;color:${m.soft};letter-spacing:0}
.hl{display:inline;padding:0 6px;margin-left:-6px;-webkit-box-decoration-break:clone;box-decoration-break:clone;color:${m.hlInk};background:linear-gradient(var(--acc),var(--acc)) 0 0/100% 100% no-repeat}
.sub{margin-top:14px;padding-left:12px;border-left:3px solid var(--acc);font-size:16px;line-height:1.55;color:${m.soft};font-weight:500;word-break:keep-all}
.ph{position:relative;flex:1 1 0;min-height:0;margin:20px 20px 24px;display:flex;align-items:center;justify-content:center;z-index:1}
.ph img{display:block;max-width:100%;max-height:100%;object-fit:contain}
.items{position:relative;z-index:3;flex:none;margin:22px 24px 0 28px;display:grid;gap:10px}
.items li{list-style:none}
.k-grid .items{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.k-grid .items li{background:${m.dark ? 'rgba(255,255,255,.08)' : '#fff'};border:1px solid ${m.dark ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.08)'};border-radius:14px;padding:16px 14px;min-height:96px}
.k-grid .items b{display:block;font-size:19px;line-height:1.3;font-weight:800;word-break:keep-all;overflow-wrap:anywhere}
.k-grid .items b:before{content:'';display:block;width:22px;height:4px;border-radius:2px;background:var(--acc);margin-bottom:10px}
.items small{display:block;margin-top:6px;font-size:14px;line-height:1.45;color:${m.soft};word-break:keep-all}
.k-checks .items li{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-bottom:1px solid ${m.dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.1)'}}
.k-checks .items li:before{content:'✓';flex:none;width:30px;height:30px;border-radius:50%;background:var(--acc);color:${m.hlInk};display:grid;place-items:center;font-size:17px;font-weight:900}
.k-checks .items b,.k-scenes .items b{display:block;font-size:20px;line-height:1.35;font-weight:800;word-break:keep-all}
.k-scenes .items li{border-left:4px solid var(--acc);background:${m.dark ? 'rgba(255,255,255,.07)' : '#fff'};border-radius:0 14px 14px 0;padding:14px 16px}
.k-grid .ph,.k-checks .ph,.k-scenes .ph{margin-top:16px}
/* 사진 없는 목록 구역: 항목을 남은 공간 가운데에 크게 둔다 */
.nophoto .items{margin-top:auto;margin-bottom:auto;padding-bottom:28px;gap:14px}
.nophoto.k-grid .items li{min-height:140px;padding:22px 16px}
.nophoto.k-grid .items b{font-size:21px}
.nophoto.k-scenes .items li{padding:22px 18px}
.nophoto.k-scenes .items b,.nophoto.k-checks .items b{font-size:22px}
.nophoto.k-checks .items li{padding:20px 0}
.card:not(.plain) .ph img{border-radius:18px;box-shadow:0 18px 40px rgba(0,0,0,${m.dark ? '.45' : '.16'})}
.price{position:relative;flex:none;padding:0 24px 36px 28px;z-index:3}
.k-buy .ph{margin-bottom:16px}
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
.anim .spec{animation:up .6s .3s cubic-bezier(.2,.8,.2,1) both}
.anim .items li{animation:up .55s cubic-bezier(.2,.8,.2,1) both}
.anim .items li:nth-child(1){animation-delay:.7s}.anim .items li:nth-child(2){animation-delay:.85s}.anim .items li:nth-child(3){animation-delay:1s}.anim .items li:nth-child(4){animation-delay:1.15s}
.anim .badge{animation:up .5s .9s both}.anim .won{animation:up .5s 1.05s both}.anim .note{animation:up .5s 1.2s both}
/* 미리보기: 화면에 들어올 때 움직인다(지원하지 않는 브라우저는 처음 한 번) */
@supports (animation-timeline: view()){
.scroll .card:not(:first-child) :is(.t,.hl,.sub,.ph,.badge,.won,.note,.spec,.items li){animation-timeline:view();animation-range:entry 30% entry 100%;animation-delay:0s}
}
.static .fx{display:none}
.edit .card{cursor:pointer}
.edit .card:after{content:'';position:absolute;inset:0;border:3px solid transparent;z-index:9;pointer-events:none}
.edit .card.sel:after{border-color:var(--acc)}
.edit .card.todo .txt:after{content:'눌러서 문구 넣기';display:inline-block;margin-top:10px;font-size:12px;font-weight:700;background:rgba(0,0,0,.6);color:#fff;border-radius:99px;padding:4px 10px}
`;

/** 문구가 비었거나 예전 기본 문구 그대로인 구역(미리보기에서 채우도록 안내). */
export function isDefaultText(card: Card): boolean {
  if (card.kind === 'buy') return card.highlight === '지금 만나보세요' && !card.price && !card.badge;
  if (isListKind(card.kind)) return !(card.items ?? []).some(i => i.label.trim());
  if (!card.highlight.trim() && !card.sub.trim()) return true;
  if (card.kind === 'hero') return card.highlight === '새롭게 만나보세요';
  return legacyTitles.includes(card.title) && legacyHighlights.includes(card.highlight);
}

function cardHtml(page: CardPage, card: Card, m: MoodStyle, seed: number, sel?: string, edit?: boolean): string {
  const photo = page.photos.find(p => p.id === card.photo);
  // 배경이 고른 단색 사진은 배경색을 이어 붙여 사진 경계가 보이지 않게 한다(밝은 분위기만).
  const plain = !!photo?.plain && !m.dark;
  const bg = plain && photo?.bg ? photo.bg : m.bg;
  const fxId = m.fx[card.kind];
  // 첫 화면·구매 안내의 상품명은 끝의 용량·수량을 떼어 작은 글자로 쓴다.
  const named = (card.kind === 'hero' || card.kind === 'buy') && card.title.trim() === page.name.trim() ? splitName(card.title) : {main: card.title.trim(), spec: ''};
  const title = named.main.trim();
  const lines = title ? `${esc(title)}<br>` : '';
  const hl = card.highlight.trim() ? `<span class="hl">${esc(card.highlight.trim())}</span>` : '';
  const long = Math.max(title.length, card.highlight.trim().length) > 13;
  const spec = named.spec ? `<p class="spec">${esc(named.spec)}</p>` : '';
  const sub = card.sub.trim() ? `<p class="sub">${esc(card.sub.trim())}</p>` : '';
  const items = isListKind(card.kind) ? (card.items ?? []).filter(i => i.label.trim()).slice(0, listLimits[card.kind].max) : [];
  // 성분 설명이 붙으면 원료 특성 안내를 작게 단다(화장품·식품 표시광고 관행).
  const foot = card.kind === 'grid' && /성분|원료|원재료/u.test(title) && items.some(i => i.text?.trim()) ? '<p class="foot">* 원료의 일반적인 특성이에요</p>' : '';
  const list = items.length ? `<ul class="items">${items.map(i => `<li><div><b>${esc(i.label.trim())}</b>${i.text?.trim() ? `<small>${esc(i.text.trim())}</small>` : ''}</div></li>`).join('')}</ul>${foot}` : '';
  const price = card.kind === 'buy' && (card.price || card.badge || card.note)
    ? `<div class="price">${card.badge ? `<span class="badge">${esc(card.badge)}</span>` : ''}${card.price ? `<p class="won">${esc(card.price)}</p>` : ''}${card.note ? `<p class="note">${esc(card.note)}</p>` : ''}</div>`
    : '';
  const cls = ['card', `k-${card.kind}`, photo ? '' : 'nophoto', plain ? 'plain' : '', sel === card.id ? 'sel' : '', edit && isDefaultText(card) ? 'todo' : ''].filter(Boolean).join(' ');
  const head = lines || hl ? `<p class="t${long ? ' long' : ''}">${lines}${hl}</p>` : '';
  return `<section class="${cls}" data-card="${esc(card.id)}" style="--bg:${bg}">${fxId ? effectLayer(fxId, seed) : ''}<div class="txt">${head}${spec}${sub}</div>${list}${photo ? `<div class="ph"><img src="${esc(photo.src)}" alt=""></div>` : ''}${price}</section>`;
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
    Array.isArray(p.photos) && Array.isArray(p.cards) && p.cards.every(c => typeof c.id === 'string' && ['hero', 'detail', 'buy', ...listKinds].includes(c.kind) && (c.items === undefined || Array.isArray(c.items)));
}
