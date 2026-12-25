import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizeCardRequest, normalizeCardCopy} from '../server/detail-card-writer.mjs';
import {createDetailPagePlanner} from '../server/detail-page-planner.mjs';

const jpg = 'data:image/jpeg;base64,' + (await sharp({create: {width: 8, height: 8, channels: 3, background: '#fff'}}).jpeg().toBuffer()).toString('base64');
const body = {mode: 'cards', requestId: 'req-cards-0001', name: '스테인리스 보온 텀블러 500ml', description: '이중 진공 구조라서 아침에 담은 커피가 오후까지 따뜻해요. 뚜껑은 원터치예요. 가격 29,800원', request: '고급스럽게. 무료배송이에요.', photos: [{src: jpg}, {src: jpg}]};
const good = {
  mood: 'premium',
  cards: [
    {kind: 'hero', photoId: 'p1', title: '출근길 커피,', highlight: '오후까지 따뜻하게', sub: '이중 진공 구조로 아침에 담은 온도를 지켜요', evidence: ['아침에 담은 커피가 오후까지 따뜻해요']},
    {kind: 'detail', photoId: 'p2', title: '뚜껑은', highlight: '한 손으로 딸깍', sub: '원터치 뚜껑이에요', evidence: ['뚜껑은 원터치예요']},
    {kind: 'buy', photoId: 'p1', title: '매일 쓰는 컵이니까', highlight: '하나쯤은 제대로', sub: '', evidence: ['가격 29,800원']},
  ],
  buy: {price: '29,800원', badge: '무료배송', note: null},
};

test('카드 요청 정규화: 사진은 JPEG 1~10장', () => {
  const r = normalizeCardRequest(body);
  assert.deepEqual(r.photos.map(p => p.id), ['p1', 'p2']);
  assert.throws(() => normalizeCardRequest({...body, photos: []}));
  assert.throws(() => normalizeCardRequest({...body, photos: Array(11).fill({src: jpg})}));
  assert.throws(() => normalizeCardRequest({...body, photos: [{src: 'data:image/png;base64,AAAA'}]}));
});

test('검수: 입력에 없는 숫자·근거·금지 표현·글자 수·사진 ID를 걸러 낸다', () => {
  const r = normalizeCardRequest(body);
  assert.ok(normalizeCardCopy(r, good).page);
  const bad = structuredClone(good);
  bad.cards[0].sub = '12시간 보온되는 최고의 텀블러예요';
  bad.cards[1].photoId = 'p9';
  bad.cards[1].evidence = ['세계 최초 특허'];
  bad.cards[2].highlight = '아주아주아주아주아주아주 긴 강조 문구예요';
  const {issues, page} = normalizeCardCopy(r, bad);
  assert.equal(page, undefined);
  assert.ok(issues.some(x => x.includes('입력에 없는 값 12')));
  assert.ok(issues.some(x => x.includes('근거 없는 최상급')));
  assert.ok(issues.some(x => x.includes('없는 사진 p9')));
  assert.ok(issues.some(x => x.includes('입력에 없는 근거')));
  assert.ok(issues.some(x => x.includes('16자를 넘습니다')));
});

test('검수 v2: 메모 옮기기·가격 중복·한글 수·반올림·배지 중복·요 끝 강조 문구', () => {
  const r = normalizeCardRequest(body);
  const bad = structuredClone(good);
  bad.cards[0].sub = '당도는 따로 안 적었어요';
  bad.cards[1].highlight = '한 손으로 열어요';
  bad.cards[1].sub = '다섯 가지 색상이에요';
  bad.cards[2].sub = '29,800원에 만나요';
  bad.buy = {price: '3만 원', badge: '무료배송', note: '무료배송'};
  const issues = normalizeCardCopy(r, bad).issues.join('\n');
  assert.match(issues, /판매자 메모/);
  assert.match(issues, /짧은 구로/);
  assert.match(issues, /입력에 없는 값 5/);
  assert.match(issues, /buy\.price 에만/);
  assert.match(issues, /입력에 없는 값 30000/);
  assert.match(issues, /배지와 안내가 같은/);
  // 원문과 같은 값을 고유어로 쓰는 것은 통과한다(3가지 → 세 가지).
  const r3 = normalizeCardRequest({...body, description: body.description + ' 색상은 3가지예요.'});
  const ok = structuredClone(good); ok.cards[1].sub = '세 가지 색상 중에 골라요';
  assert.ok(normalizeCardCopy(r3, ok).page, normalizeCardCopy(r3, ok).issues.join());
  // 사진 2장이면 카드는 4장까지.
  const many = structuredClone(good); many.cards.splice(1, 0, {...good.cards[1], photoId: 'p1'}, {...good.cards[1]}, {...good.cards[1], photoId: 'p1'});
  assert.match(normalizeCardCopy(r, many).issues.join(), /2~4장/);
});

test('기획기: 카드 요청은 카드 문구로, 첫 결과가 틀리면 한 번 고쳐 쓴다', async () => {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    const content = calls.length === 1 ? JSON.stringify({...good, cards: [{...good.cards[0], sub: '24시간 보온'}, ...good.cards.slice(1)]}) : JSON.stringify(good);
    return {ok: true, json: async () => ({usage: {prompt_tokens: 1000, completion_tokens: 200}, choices: [{message: {content}}]})};
  };
  const planner = createDetailPagePlanner('test-key', {fetchImpl});
  const req = planner.normalize(body);
  const out = await planner.plan(req);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, 'gpt-6.2-sol');
  assert.equal(calls[0].response_format.json_schema.name, 'detail_cards_copy');
  assert.equal(out.page.cards[0].highlight, '오후까지 따뜻하게');
  assert.equal(out.costMicros, 2 * (1000 * 2 + 200 * 10));
  // 기존 기획 요청은 그대로 기존 경로를 쓴다.
  assert.throws(() => planner.normalize({requestId: 'x'}));
});

test('검수 v3: 목록 구역 항목 수·근거, 맞춤법 제안은 입력에 있는 표기만', () => {
  const b = {...body, description: '주요 성분: 베타글쿠칸, 히알루론산, 판테놀\n민감성 피부 사용 가능\n가격 29,800원'};
  const r = normalizeCardRequest(b);
  const copy = structuredClone(good);
  copy.cards[0].evidence = ['민감성 피부 사용 가능']; copy.cards[0].sub = ''; copy.cards[0].highlight = '민감성 피부도';
  copy.cards[1] = {kind: 'grid', photoId: '', title: '주요 성분', highlight: '', sub: '', items: [{label: '베타글쿠칸', text: ''}, {label: '히알루론산', text: ''}, {label: '판테놀', text: ''}], evidence: ['주요 성분: 베타글쿠칸, 히알루론산, 판테놀']};
  copy.spelling = [{text: '베타글쿠칸', suggestion: '베타글루칸'}, {text: '없는표기', suggestion: '고친표기'}, {text: '판테놀', suggestion: '판테놀 5%'}, {text: '판테놀', suggestion: '레티놀'}, {text: '히알루론산', suggestion: '주름개선성분'}, {text: '루론', suggestion: '루로'}];
  const out = normalizeCardCopy(r, copy);
  assert.ok(out.page, out.issues.join('\n'));
  assert.deepEqual(out.page.cards[1].items.map(i => i.label), ['베타글쿠칸', '히알루론산', '판테놀']);
  assert.equal(out.page.cards[1].photo, '');
  assert.deepEqual(out.page.spelling, [{text: '베타글쿠칸', suggestion: '베타글루칸'}], '입력에 없는 표기·새 숫자·다른 낱말·낱말 일부는 버린다');
  const made = structuredClone(copy); made.cards[1].items[2] = {label: '레티놀', text: ''};
  assert.match(normalizeCardCopy(r, made).issues.join(), /입력에 없는 항목/);
  const dup = structuredClone(copy); dup.cards[1].items[2] = {label: '히알루론산', text: ''};
  assert.match(normalizeCardCopy(r, dup).issues.join(), /같은 항목/);
  const noEv = structuredClone(copy); noEv.cards[1].evidence = [];
  assert.match(normalizeCardCopy(r, noEv).issues.join(), /입력 구절 근거/);
  const hl = structuredClone(copy); hl.cards[1].highlight = '피부 장벽';
  assert.match(normalizeCardCopy(r, hl).issues.join(), /highlight·sub는 비웁니다/);
  const few = structuredClone(copy); few.cards[1].items = [{label: '판테놀', text: ''}];
  assert.match(normalizeCardCopy(r, few).issues.join(), /grid는 2~4개/);
  const claim = structuredClone(copy); claim.cards[1].items[0].text = '피부 진정';
  assert.ok(normalizeCardCopy(r, claim).issues.length);
  const stray = structuredClone(good); stray.cards[1].items = [{label: 'x', text: ''}];
  assert.match(normalizeCardCopy(normalizeCardRequest(body), stray).issues.join(), /목록 카드가 아니면/);
});
