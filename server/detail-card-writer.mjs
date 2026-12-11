import {bannedPatterns} from '../src/detail-page/rules.ts';

// 카드형 상세페이지 AI 문구(기존 AI 기획 경로, 같은 5크레딧·같은 모델).
// 판매자가 적은 사실만 쓰도록 프롬프트로 지시하고, 서버가 결과를 다시 검사한다:
// 숫자는 입력에 있는 것만, 금지 표현 없음, 글자 수, 사진 ID, 근거 문장이 입력에 실제로 있는지.
// 프롬프트는 대표 협업 방침에 따라 ChatGPT·Gemini 교차 검토 뒤 확정한다(v1 초안).

export const CARD_COPY_VERSION = 'cards-v1';
const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/u;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MOODS = ['clean', 'warm', 'premium', 'vivid'];
export const CARD_LIMITS = {title: 14, highlight: 16, sub: 40, badge: 16, note: 30};

const units = s => Array.from(s).length;
function cleanText(value, field, max, {optional = false} = {}) {
  if (value == null || value === '') {
    if (optional) return '';
    throw new TypeError(`${field}: 비워 둘 수 없습니다.`);
  }
  if (typeof value !== 'string' || units(value) > max || /[\u0000-\u0008\u000b-\u001f\u007f<>]/u.test(value)) throw new TypeError(`${field}: ${max}자 이내 문자열이어야 합니다.`);
  return value.trim();
}
function photo(value, i) {
  if (!value || typeof value !== 'object') throw new TypeError(`photos.${i}: 객체여야 합니다.`);
  const header = /^data:image\/jpeg;base64,/u.exec(value.src ?? '');
  if (!header) throw new TypeError(`photos.${i}: JPEG 데이터만 받습니다.`);
  const body = value.src.slice(header[0].length);
  const buf = Buffer.from(body, 'base64');
  if (!body || buf.toString('base64') !== body || buf.length > MAX_PHOTO_BYTES || buf.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new TypeError(`photos.${i}: 사진 데이터가 올바르지 않습니다.`);
  return {id: `p${i + 1}`, src: value.src, bytes: buf.length};
}

/** 클라이언트 요청 정규화. 사진은 1~10장, 합계 12MB 이하. */
export function normalizeCardRequest(body) {
  if (!body || typeof body !== 'object' || body.mode !== 'cards') throw new TypeError('mode: cards 요청이 아닙니다.');
  if (typeof body.requestId !== 'string' || !REQUEST_ID.test(body.requestId)) throw new TypeError('requestId');
  if (!Array.isArray(body.photos) || body.photos.length < 1 || body.photos.length > 10) throw new TypeError('photos: 1~10장');
  const photos = body.photos.map(photo);
  if (photos.reduce((n, p) => n + p.bytes, 0) > 12 * 1024 * 1024) throw new TypeError('photos: 합계가 큽니다.');
  return {
    mode: 'cards', version: CARD_COPY_VERSION, requestId: body.requestId,
    name: cleanText(body.name, 'name', 80),
    description: cleanText(body.description, 'description', 1500, {optional: true}),
    request: cleanText(body.request, 'request', 600, {optional: true}),
    photos: photos.map(({id, src}) => ({id, src})),
  };
}

export const CARD_DEVELOPER_PROMPT = `너는 한국 이커머스 상세페이지 카피라이터다. 판매자가 준 정보만으로 세로 카드형 상세페이지(카드 3~6장)의 문구를 쓴다.

[사실 규칙]
1. 가격·수치·기간·용량·인증·성능·보증·배송·할인 혜택은 입력에 적힌 것만 쓴다. 말을 바꿔 쓰는 것은 되지만 숫자나 조건을 새로 만들지 않는다. 숫자는 입력에 적힌 모양 그대로(아라비아 숫자) 쓴다.
2. 사진에서는 모양·색·구성처럼 눈으로 확인되는 것만 쓴다. 사진만 보고 소재·기능·효과를 단정하지 않는다.
3. 금지: 치료·완치·예방·특효 같은 의약 효능, 최고·1위·100%·유일·최초·완벽 같은 근거 없는 최상급이나 단정, 가짜 후기·인증.
4. 혜택에 조건이 있으면 조건을 note에 함께 쓴다(예: 제주 외 지역 무료배송).

[구성 규칙]
5. 카드 순서: hero 1장 → detail 1~4장 → buy 1장. 카드 한 장 = 메시지 하나.
6. hero는 3초 안에 무엇을, 왜 사야 하는지 보여 준다. 업종별 후킹: 뷰티=고민→변화, 식품=감각어+원산지, 생활·가전=불편→해결, 패션=착용 장면+핏, 서비스=걱정→안심.
7. detail은 입력의 특징을 하나씩 맡는다. 같은 내용을 두 번 쓰지 않는다. 입력에 특징이 적으면 카드를 줄인다(억지로 채우지 않는다).
8. buy는 혜택을 다시 짚고 행동을 부른다.

[문장 규칙]
9. title 14자, highlight 16자, sub 40자 이내. 해요체. 느낌표·이모지 금지.
10. title과 highlight는 이어 읽으면 한 문장이 되게 쓴다(예: "뚜껑은" / "한 손으로 딸깍").
11. 상품명은 hero나 buy 중 한 곳에서만 그대로 쓴다.

[사진·분위기]
12. 카드마다 가장 맞는 photoId를 고른다. 같은 사진은 되도록 다시 쓰지 않는다. 사진이 모자라면 대표 사진(p1)을 다시 쓴다.
13. 추가요청의 분위기를 따라 mood를 clean / warm / premium / vivid 중 고른다. 요청이 없으면 업종에 맞게 고른다.
14. 추가요청이 사실 규칙과 부딪히면 사실 규칙을 따른다.

[근거]
15. 카드마다 evidence에 그 문구의 근거가 된 입력 문장 일부를 그대로 옮긴다. 근거가 사진이면 "photo:p2"처럼 쓴다.`;

const cardSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'photoId', 'title', 'highlight', 'sub', 'evidence'],
  properties: {
    kind: {type: 'string', enum: ['hero', 'detail', 'buy']},
    photoId: {type: 'string'},
    title: {type: 'string'}, highlight: {type: 'string'}, sub: {type: 'string'},
    evidence: {type: 'array', items: {type: 'string'}},
  },
};
export const CARD_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['mood', 'cards', 'buy'],
  properties: {
    mood: {type: 'string', enum: MOODS},
    cards: {type: 'array', items: cardSchema},
    buy: {type: 'object', additionalProperties: false, required: ['price', 'badge', 'note'], properties: {price: {type: ['string', 'null']}, badge: {type: ['string', 'null']}, note: {type: ['string', 'null']}}},
  },
};

export function cardCopyPayload(request, repair) {
  const content = [{type: 'text', text: JSON.stringify({상품서비스명: request.name, 상세설명: request.description || null, 추가요청: request.request || null, 사진: request.photos.map(p => p.id)})}];
  for (const p of request.photos) {
    content.push({type: 'text', text: `photoId ${p.id}`});
    content.push({type: 'image_url', image_url: {url: p.src, detail: 'low'}});
  }
  if (repair) content.push({type: 'text', text: JSON.stringify({이전결과: repair.raw, 고칠점: repair.issues})});
  return {
    messages: [
      {role: 'developer', content: CARD_DEVELOPER_PROMPT + (repair ? '\n\n마지막 데이터의 고칠 점을 모두 고쳐 전체 JSON을 다시 제출한다.' : '')},
      {role: 'user', content},
    ],
    response_format: {type: 'json_schema', json_schema: {name: 'detail_cards_copy', strict: true, schema: CARD_SCHEMA}},
  };
}

const digitsIn = s => (s.match(/\d[\d,.]*/gu) ?? []).map(x => x.replace(/[,.]+$/u, '').replace(/,/gu, ''));
const squash = s => s.replace(/\s+/gu, '');

/** 모델 결과를 검사해 화면용 카드 묶음으로 바꾼다. 문제가 있으면 issues 만 돌려준다. */
export function normalizeCardCopy(request, raw) {
  const issues = [];
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return {issues: ['JSON 형식이 아닙니다.']}; }
  if (!data || !Array.isArray(data.cards) || !MOODS.includes(data.mood)) return {issues: ['형식이 맞지 않습니다.']};
  const source = `${request.name}\n${request.description}\n${request.request}`;
  const sourceDigits = new Set(digitsIn(source));
  const sourceFlat = squash(source);
  const photoIds = new Set(request.photos.map(p => p.id));
  const cards = data.cards;
  if (cards.length < 2 || cards.length > 6) issues.push('카드는 2~6장이어야 합니다.');
  if (cards[0]?.kind !== 'hero' || cards.filter(c => c.kind === 'hero').length !== 1) issues.push('첫 카드만 hero 여야 합니다.');
  if (cards.at(-1)?.kind !== 'buy' || cards.filter(c => c.kind === 'buy').length !== 1) issues.push('마지막 카드만 buy 여야 합니다.');
  const check = (where, text, max) => {
    if (typeof text !== 'string') { issues.push(`${where}: 문자열이 아닙니다.`); return ''; }
    const t = text.trim();
    if (units(t) > max) issues.push(`${where}: ${max}자를 넘습니다 ("${t}").`);
    if (/[<>]/u.test(t)) issues.push(`${where}: 꺾쇠를 쓰지 않습니다.`);
    for (const {re, why} of bannedPatterns) if (re.test(t)) issues.push(`${where}: ${why} ("${t}")`);
    for (const d of digitsIn(t)) if (!sourceDigits.has(d)) issues.push(`${where}: 입력에 없는 숫자 ${d} ("${t}")`);
    return t;
  };
  const out = cards.map((c, i) => {
    const where = `cards.${i}`;
    if (!photoIds.has(c.photoId)) issues.push(`${where}.photoId: 없는 사진 ${c.photoId}`);
    const title = check(`${where}.title`, c.title, CARD_LIMITS.title);
    const highlight = check(`${where}.highlight`, c.highlight, CARD_LIMITS.highlight);
    const sub = check(`${where}.sub`, c.sub, CARD_LIMITS.sub);
    if (!highlight) issues.push(`${where}.highlight: 비어 있습니다.`);
    for (const e of Array.isArray(c.evidence) ? c.evidence : []) {
      if (typeof e === 'string' && !/^photo:p\d+$/u.test(e) && !sourceFlat.includes(squash(e))) issues.push(`${where}.evidence: 입력에 없는 근거 ("${e}")`);
    }
    return {kind: c.kind, photo: c.photoId, title, highlight, sub};
  });
  const buy = data.buy ?? {};
  const price = buy.price ? check('buy.price', buy.price, 20) : '';
  const badge = buy.badge ? check('buy.badge', buy.badge, CARD_LIMITS.badge) : '';
  const note = buy.note ? check('buy.note', buy.note, CARD_LIMITS.note) : '';
  if (price && !digitsIn(price).length) issues.push('buy.price: 숫자가 없습니다.');
  if (issues.length) return {issues};
  return {issues: [], page: {version: CARD_COPY_VERSION, mood: data.mood, cards: out, buy: {price, badge, note}}};
}

export async function runCardCopy(request, {apiKey, fetchImpl = globalThis.fetch, timeoutMs = 120_000, call: callModel}) {
  let raw = await callModel(cardCopyPayload(request), {apiKey, fetchImpl, timeoutMs});
  let result = normalizeCardCopy(request, raw);
  if (!result.page) {
    raw = await callModel(cardCopyPayload(request, {raw: String(raw).slice(0, 8000), issues: result.issues.slice(0, 20)}), {apiKey, fetchImpl, timeoutMs});
    result = normalizeCardCopy(request, raw);
  }
  return {raw, result};
}
