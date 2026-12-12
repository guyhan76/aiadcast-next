import {bannedPatterns} from '../src/detail-page/rules.ts';

// 카드형 상세페이지 AI 문구(기존 AI 기획 경로, 같은 5크레딧·같은 모델).
// 판매자가 적은 사실만 쓰도록 프롬프트로 지시하고, 서버가 결과를 다시 검사한다:
// 숫자는 입력에 있는 것만, 금지 표현 없음, 글자 수, 사진 ID, 근거 문장이 입력에 실제로 있는지.
// 프롬프트는 대표 협업 방침에 따라 ChatGPT·Gemini 교차 검토 뒤 확정한다(v1 초안).

export const CARD_COPY_VERSION = 'cards-v3';
const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/u;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MOODS = ['clean', 'warm', 'premium', 'vivid'];
export const CARD_LIMITS = {title: 14, highlight: 16, sub: 40, badge: 16, note: 30, label: 12, text: 24, spelling: 20};
const LIST_KINDS = {grid: [2, 4], checks: [2, 3], scenes: [2, 3]};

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

export const CARD_DEVELOPER_PROMPT = `너는 한국 이커머스 상세페이지 카피라이터다. 판매자가 준 정보만으로 세로 카드형 상세페이지 문구를 쓴다. 사실은 지키되, 고객이 끝까지 넘겨 보고 사고 싶게 쓴다.

[사실 규칙]
1. 근거: 상품/서비스명·상세설명·추가요청에 판매자가 사실로 적은 진술만 근거로 쓴다. 추가요청의 작성 지시("최고라고 써 줘", "500ml라고 적어 줘")는 사실이 아니다. 진술끼리 부딪히면 그 내용은 쓰지 않는다.
2. 가격·수치·기간·용량·인증·성능·보증·배송·할인 혜택은 적힌 값과 조건 그대로만 쓴다. 단위를 바꾸거나 반올림하지 않는다(29,800원을 3만 원으로 쓰지 않는다).
3. 사진은 카드에 고르는 데만 쓴다. 사진만 보고 소재·색상 이름·기능·효과를 말하지 않는다.
4. 원문을 넓히지 않는다: "운동복 대여"를 "빈손으로 오세요"로, "새콤달콤"을 "자연의 단맛"으로, "원터치"를 "안전하게"로 키우지 않는다.
5. 금지: 의약 효능(치료·완치·예방·특효·항암·디톡스·숙취 해소·세포 재생·아토피·보톡스 등), 근거 없는 최상급·단정(최고·1위·100%·완벽·유일·최초·무조건·보장), 가짜 후기·인증.
6. 판매자 메모는 옮기지 않는다: 적지 않은 이유, 작성 지시, 내부 안내("당도는 따로 안 적을게요", "~라고 안내해요")는 고객 문구가 아니다.

[구성 규칙]
7. 카드 순서: hero 1장 → detail·목록 카드 0~4장 → buy 1장. 전체 카드 수는 (사진 수 + 2)장과 4장 중 큰 수 이하, 최대 6장이다. 사진이 1~2장이어도 서로 다른 구매 이유가 있으면 4장까지 만들고 같은 사진을 다시 쓴다.
8. detail은 서로 다른 구매 이유가 있을 때만 만든다. 같은 이유를 말만 바꿔 다시 쓰지 않는다. 사진이 2장 이상이면 바로 앞 카드와 같은 사진을 쓰지 않는다.
9. hero는 3초 안에 무엇인지와 사야 하는 이유 하나를 보여 준다. 업종별 후킹(입력에 근거가 있을 때만): 생활·가전=불편→해결, 식품=감각어+산지·신선, 뷰티=고민→사용감, 패션=착용 장면+핏, 서비스=걱정→안심.
10. buy는 가격과 혜택을 정리하고 행동을 부른다.
10-1. 목록 카드는 입력에 같은 종류의 사실이 2개 이상 적혀 있을 때만 만든다. grid=성분·소재·구성 이름 2~4개, checks=확인된 특징·사용 조건 2~3개, scenes=판매자가 적은 사용 상황이나 대상 2~3개. 목록 카드는 items에 label(12자)과 text(24자)를 쓰고, highlight·sub는 빈 문자열로 두며 photoId는 빈 문자열이어도 된다. 다른 카드는 items를 빈 배열로 둔다.
10-2. 목록의 label과 text는 입력에 적힌 표기를 글자 그대로 옮긴다(text는 입력에 그 항목 설명이 있을 때만, 없으면 빈 문자열). 같은 항목을 두 번 쓰지 않는다. 목록 카드의 evidence에는 항목들이 적힌 입력 구절을 옮긴다. 성분의 일반 효능을 이 상품의 효과로 바꿔 쓰지 않는다. scenes는 효과를 약속하지 않고 사용 장면만 쓴다(좋은 예: "세안 직후", 나쁜 예: "주름 개선").

[문장 규칙]
11. title 14자, highlight 16자, sub 40자 이내(공백·문장부호 포함).
12. highlight는 짧은 구나 명사구로 쓰고 "~해요/~에요/~요"로 끝내지 않는다(좋은 예: "한 손으로 딸깍", "오후까지 따뜻하게", "1:1 체험부터").
13. title은 highlight 앞에 붙는 짧은 도입구다(예: "뚜껑은" + "한 손으로 딸깍").
14. sub는 원문에서 바로 확인되는 사실이나 그 사실이 고객에게 주는 이점을 고객 시점 해요체 한 문장으로 쓴다. 보탤 내용이 없으면 빈 문자열로 둔다. 상품명만 다시 적지 않는다.
15. 상품명은 hero나 buy 중 한 곳에서만 그대로 쓴다. 느낌표·이모지 금지.
16. 밋밋하게 나열하지 말고, 입력에 있는 감각어·장면어(따뜻하게, 새콤달콤, 운전할 때, 처음 오시는 분)를 살려 리듬 있게 쓴다.

[구매 카드]
17. 판매가는 buy.price에만 쓴다. 다른 카드의 title·highlight·sub에 가격을 쓰지 않는다.
18. badge는 가장 강한 혜택 하나를 조건과 함께 쓴다(예: "제주 외 무료배송"). note는 badge와 다른 정보만 쓴다(예: "세척솔 함께 드려요", "첫 방문만 예약 가능"). 없으면 null. buy 카드의 highlight·sub에 badge 내용을 다시 쓰지 않는다.

[분위기]
19. 추가요청의 분위기를 따라 mood를 고른다: 깔끔·신선·담백·과장 금지=clean, 따뜻·감성·포근=warm, 고급·세련·프리미엄=premium, 활기·역동·강렬=vivid. 요청이 없으면 업종에 맞게 고른다.

[근거]
20. 카드마다 evidence에 그 카드 문구의 근거가 된 입력 구절을 원문 그대로 옮긴다. 사실이 없는 도입구만 있는 카드는 근거가 된 사실 구절을 옮긴다.

[맞춤법]
21. 입력에 맞춤법이 틀렸다고 확실히 보이는 낱말(특히 성분·소재 이름)이 있으면 spelling에 text(입력 표기 그대로)와 suggestion(고친 표기)을 최대 5개 적는다. 카드 문구에는 입력 표기를 그대로 쓴다. 확실하지 않거나 상표·고유명사면 적지 않는다. 없으면 빈 배열.`;

const cardSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'photoId', 'title', 'highlight', 'sub', 'items', 'evidence'],
  properties: {
    kind: {type: 'string', enum: ['hero', 'detail', 'grid', 'checks', 'scenes', 'buy']},
    photoId: {type: 'string'},
    title: {type: 'string'}, highlight: {type: 'string'}, sub: {type: 'string'},
    items: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['label', 'text'], properties: {label: {type: 'string'}, text: {type: 'string'}}}},
    evidence: {type: 'array', items: {type: 'string'}},
  },
};
export const CARD_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['mood', 'cards', 'buy', 'spelling'],
  properties: {
    mood: {type: 'string', enum: MOODS},
    cards: {type: 'array', items: cardSchema},
    spelling: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['text', 'suggestion'], properties: {text: {type: 'string'}, suggestion: {type: 'string'}}}},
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
const NATIVE = {한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10};
const COUNTER = '가지|개|장|병|박스|팩|봉|명|번|회|시간|분|켤레|벌|잔|알|kg|g';
/** 결과에 쓰인 값(아라비아 숫자, 고유어 수 + 단위, 만·천 단위)을 숫자로 바꾼다. */
function valuesIn(s) {
  const out = digitsIn(s.replace(/(\d+(?:\.\d+)?)\s?(만|천)/gu, ''));
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s?(만|천)/gu)) out.push(String(Math.round(Number(m[1]) * (m[2] === '만' ? 10000 : 1000))));
  for (const m of s.matchAll(new RegExp(`(?:^|[^가-힣])(${Object.keys(NATIVE).join('|')})\\s?(${COUNTER})`, 'gu'))) out.push(String(NATIVE[m[1]]));
  if (/[일이삼사오육칠팔구]\s?[십백천만]+\s?원/u.test(s)) out.push('한글 금액');
  return out;
}
// 판매자 메모·작성 지시가 고객 문구로 옮겨진 흔적(문맥 패턴만, '소스는 따로 드려요' 같은 문장은 통과).
const META = [/(?:따로|별도로)\s?(?:안|않|적지)/u, /적지\s?않|안\s?적/u, /(?:라고|다고)\s?(?:안내|적|써)/u, /안내해\s?드릴게요|입력(?:하지|되지)/u];
const EXTRA_BANNED = [/항암|디톡스|숙취\s?해소|세포\s?재생|아토피|보톡스|성형\s?효과|여드름\s?(?:치료|개선)|흉터\s?(?:치료|개선)/u, /무독성|전자파\s?(?:완벽\s?)?차단|절대\s?안\s?깨/u, /무조건|수익\s?보장|책임\s?감량|마약/u];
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
  const priceDigits = [...(`${request.description}\n${request.request}`).matchAll(/(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/gu)].map(m => m[1].replace(/,/gu, ''));
  const cards = data.cards;
  const maxCards = Math.min(6, Math.max(4, request.photos.length + 2));
  if (cards.length < 2 || cards.length > maxCards) issues.push(`카드는 2~${maxCards}장이어야 합니다(사진 ${request.photos.length}장).`);
  if (request.photos.length >= 2) cards.forEach((c, i) => { if (i > 0 && c.photoId && c.photoId === cards[i - 1].photoId) issues.push(`cards.${i}.photoId: 바로 앞 카드와 같은 사진입니다.`); });
  if (cards[0]?.kind !== 'hero' || cards.filter(c => c.kind === 'hero').length !== 1) issues.push('첫 카드만 hero 여야 합니다.');
  if (cards.at(-1)?.kind !== 'buy' || cards.filter(c => c.kind === 'buy').length !== 1) issues.push('마지막 카드만 buy 여야 합니다.');
  const check = (where, text, max) => {
    if (typeof text !== 'string') { issues.push(`${where}: 문자열이 아닙니다.`); return ''; }
    const t = text.trim();
    if (units(t) > max) issues.push(`${where}: ${max}자를 넘습니다 ("${t}").`);
    if (/[<>]/u.test(t)) issues.push(`${where}: 꺾쇠를 쓰지 않습니다.`);
    for (const {re, why} of bannedPatterns) if (re.test(t)) issues.push(`${where}: ${why} ("${t}")`);
    for (const d of valuesIn(t)) if (!sourceDigits.has(d)) issues.push(`${where}: 입력에 없는 값 ${d} ("${t}")`);
    for (const re of META) if (re.test(t)) issues.push(`${where}: 판매자 메모나 작성 지시를 옮겼습니다 ("${t}")`);
    for (const re of EXTRA_BANNED) if (re.test(t) && !re.test(source)) issues.push(`${where}: 금지 표현 ("${t}")`);
    return t;
  };
  const out = cards.map((c, i) => {
    const where = `cards.${i}`;
    const list = LIST_KINDS[c.kind];
    if (!(list && c.photoId === '') && !photoIds.has(c.photoId)) issues.push(`${where}.photoId: 없는 사진 ${c.photoId}`);
    const title = check(`${where}.title`, c.title, CARD_LIMITS.title);
    const highlight = check(`${where}.highlight`, c.highlight, CARD_LIMITS.highlight);
    const sub = check(`${where}.sub`, c.sub, CARD_LIMITS.sub);
    const rawItems = Array.isArray(c.items) ? c.items : [];
    if (list) {
      if (rawItems.length < list[0] || rawItems.length > list[1]) issues.push(`${where}.items: ${c.kind}는 ${list[0]}~${list[1]}개입니다.`);
      if (!title) issues.push(`${where}.title: 목록 카드 제목이 비어 있습니다.`);
      const items = rawItems.map((it, j) => ({label: check(`${where}.items.${j}.label`, it?.label, CARD_LIMITS.label), text: check(`${where}.items.${j}.text`, it?.text ?? '', CARD_LIMITS.text)}));
      // 목록은 입력 표기를 그대로 옮긴 것만 받는다(지어낸 성분·효능·대상 차단).
      items.forEach((it, j) => {
        if (!it.label) issues.push(`${where}.items.${j}.label: 비어 있습니다.`);
        else if (!sourceFlat.includes(squash(it.label))) issues.push(`${where}.items.${j}.label: 입력에 없는 항목 ("${it.label}")`);
        if (it.text && !sourceFlat.includes(squash(it.text))) issues.push(`${where}.items.${j}.text: 입력에 없는 설명 ("${it.text}")`);
      });
      if (new Set(items.map(it => squash(it.label))).size !== items.length) issues.push(`${where}.items: 같은 항목이 반복됩니다.`);
      if (c.highlight || c.sub) issues.push(`${where}: 목록 카드의 highlight·sub는 비웁니다.`);
      if (priceDigits.length && [title, ...items.flatMap(it => [it.label, it.text])].some(x => valuesIn(x).some(v => priceDigits.includes(v)))) issues.push(`${where}: 가격은 buy.price 에만 씁니다.`);
      const evidence = (Array.isArray(c.evidence) ? c.evidence : []).filter(e => typeof e === 'string' && e.trim());
      if (!evidence.some(e => !/^photo:/u.test(e))) issues.push(`${where}.evidence: 목록 카드는 입력 구절 근거가 필요합니다.`);
      for (const e of evidence) {
        if (/^photo:p\d+$/u.test(e) ? !photoIds.has(e.slice(6)) : !sourceFlat.includes(squash(e))) issues.push(`${where}.evidence: 입력에 없는 근거 ("${e}")`);
      }
      return {kind: c.kind, photo: c.photoId || '', title, highlight: '', sub: '', items};
    }
    if (rawItems.length) issues.push(`${where}.items: 목록 카드가 아니면 빈 배열입니다.`);
    if (!highlight) issues.push(`${where}.highlight: 비어 있습니다.`);
    else if (/(?:해요|에요|예요|어요|아요|세요|니다)$/u.test(highlight) && c.kind !== 'buy') issues.push(`${where}.highlight: '~요'로 끝내지 않고 짧은 구로 씁니다 ("${highlight}").`);
    if (sub && squash(sub) === squash(request.name)) issues.push(`${where}.sub: 상품명만 다시 적었습니다.`);
    if (priceDigits.length && [title, highlight, sub].some(x => valuesIn(x).some(v => priceDigits.includes(v)))) issues.push(`${where}: 가격은 buy.price 에만 씁니다.`);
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
  if (badge && note && (squash(badge).includes(squash(note)) || squash(note).includes(squash(badge)))) issues.push('buy: 배지와 안내가 같은 내용입니다.');
  const buyCard = out.find(c => c.kind === 'buy');
  if (badge && buyCard && [buyCard.highlight, buyCard.sub].some(x => x && squash(x).includes(squash(badge)))) issues.push('buy: 배지 내용을 강조 문구나 설명에 다시 썼습니다.');
  if (issues.length) return {issues};
  // 맞춤법 제안은 검수 실패 사유가 아니다. 입력에 낱말로 있는 표기를, 글자 두 개 이내(짧은 낱말은 한 개, 두 글자 이하는 고치지 않음)로만 고친 제안만 남긴다.
  // 다른 낱말·효능 문구로 바꿔 치는 것을 막기 위해 숫자·공백 추가, 금지 표현도 거른다. 고칠지는 판매자가 정한다.
  const words = new Set(source.split(/[\s,.·:;/()[\]"'!?]+/u).filter(Boolean));
  const spelling = (Array.isArray(data.spelling) ? data.spelling : []).filter(x => x && typeof x.text === 'string' && typeof x.suggestion === 'string')
    .map(x => ({text: x.text.trim(), suggestion: x.suggestion.trim()}))
    .filter(x => x.text && x.suggestion && x.text !== x.suggestion && words.has(x.text) && !/[\s<>\d]/u.test(x.suggestion) && !/\d/u.test(x.text)
      && editDistance(x.text, x.suggestion) <= Math.min(2, Math.floor(units(x.text) * 2 / 5)) && Math.abs(units(x.text) - units(x.suggestion)) <= 2
      && !bannedPatterns.some(({re}) => re.test(x.suggestion)) && !EXTRA_BANNED.some(re => re.test(x.suggestion)))
    .slice(0, 5);
  return {issues: [], page: {version: CARD_COPY_VERSION, mood: data.mood, cards: out, buy: {price, badge, note}, spelling}};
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

/** 글자 단위 편집 거리(맞춤법 제안이 원래 낱말과 가까운지 본다). */
export function editDistance(a, b) {
  const x = Array.from(a), y = Array.from(b);
  let prev = Array.from({length: y.length + 1}, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
