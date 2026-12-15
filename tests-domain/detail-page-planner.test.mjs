import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {validatePage} from '../src/detail-page/rules.ts';
import {
  DETAIL_PAGE_MODEL, normalizeDetailPageRequest, detailPagePlanPayload,
  normalizeDetailPagePlan, detailPageRepairPayload, referenceExtractPayload, mergeReference, runDetailPagePlan, REFERENCE_SOURCE, referenceClaims,
} from '../server/detail-page-planner.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
const monitorInput = () => ({
  requestId: 'monitor_49_request', productName: '49인치 모니터', category: 'tech',
  description: '커브드 화면\n높이 조절',
  photos: [{id: 'front', src: 'img/front.png', role: 'original'}, {id: 'side', src: './img/side.png', role: 'original'}],
  facts: [
    {key: 'size', label: '화면 크기', value: '49인치', source: '판매자 입력'},
    {key: 'refresh', label: '주사율', value: '165Hz'},
    {key: 'response', label: '응답 속도', value: null},
  ],
  offer: {price: 620000, delivery: null, policies: []},
});

const sceneMonitorInput = () => {
  const input = monitorInput();
  input.photos[1].role = 'cutout';
  input.photos.push(...['desk', 'work', 'game'].map(id => ({id, src: `img/${id}.png`, role: 'scene'})));
  return input;
};

// Handwritten fixture for flow A, not a record of a live model call.
const monitorCopy = () => ({blocks: {
  hero: {eyebrow: 'DESK SETUP', title: ['넓게 펼치는', '[[나의 작업대]]'], lead: ['49인치 커브드 화면에 작업 창을 펼쳐 보세요.'], badges: ['49인치', '165Hz']},
  empathy: {eyebrow: 'DAILY WORK', title: ['창을 펼칠 자리가', '아쉬웠나요?'], items: [
    {icon: 'split', title: '창을 겹쳐 띄운 책상', body: ['보고 싶은 창이 자꾸 뒤로 숨어서']},
    {icon: 'plug', title: '모니터마다 늘어나는 선', body: ['책상 뒤가 늘 복잡해서']},
    {icon: 'arrows', title: '기기를 오가는 작업', body: ['화면을 다시 띄우는 게 번거로워서']},
  ], answer: ['넓은 화면에', '**작업 창을 펼쳐 보세요.**']},
  features: {eyebrow: 'KEY POINTS', title: ['책상 위의 변화'], items: [
    {title: '커브드 화면', chip: 'CURVED', body: ['하루의 작업을 눈앞에 펼쳐 보세요.']},
    {title: '높이 조절', chip: null, body: ['앉은 자리에 맞춰 높이를 조절하세요.']},
  ], icons: [{icon: 'monitor', label: ['커브드', '화면']}, {icon: 'arrows', label: ['높이 조절']}]},
  stats: {eyebrow: 'KEY SPECS', title: ['숫자로 보는 화면'], stats: [{value: '49인치', label: '화면 크기'}, {value: '165Hz', label: '주사율'}]},
  scenes: {eyebrow: 'AT YOUR DESK', title: ['하루의 화면들'], items: [
    {tag: 'DESK', title: '하루를 여는 책상', body: ['커피를 놓고 작업을 시작하는 자리']},
    {tag: 'WORK', title: '일에 몰두하는 시간', body: ['문서와 메모를 펼쳐 두는 오후']},
    {tag: 'GAME', title: '일과가 끝나면', body: ['좋아하는 게임을 켜는 시간']},
  ]},
  gallery: {eyebrow: 'DETAIL', title: ['사진으로 살펴보기'], items: [{title: '상품 사진', body: []}, {title: '제품 사진', body: []}]},
  spec: {eyebrow: 'SPEC', title: ['상품 정보']}, reviews: {eyebrow: null, title: ['후기 안내']},
  buy: {eyebrow: 'ORDER', title: ['책상에 놓기 전에']}, outro: {eyebrow: null, title: ['오늘의 작업을,', '[[넓게 펼쳐 보세요.]]']},
}});

function assertStrict(schema) {
  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort());
    for (const value of Object.values(schema.properties)) assertStrict(value);
  }
  if (schema.type === 'array') assertStrict(schema.items);
}

function getBrief(payload) {
  return JSON.parse(payload.messages[1].content[0].text);
}

function minimalCopy(payload) {
  return {blocks: Object.fromEntries(getBrief(payload).slots.map(slot => {
    const block = {eyebrow: null, title: ['상품 사진']};
    if (['hero', 'feature'].includes(slot.type)) block.lead = [];
    if (slot.type === 'hero') block.badges = [];
    if (slot.type === 'empathy') block.answer = ['사진으로 살펴보세요'];
    if (slot.type === 'features') block.icons = [];
    if (slot.type === 'stats') block.stats = slot.statsFacts.map(({label, value}) => ({label, value}));
    if (slot.itemCount) block.items = Array.from({length: slot.itemCount}, () => ({
      title: '상품 사진', body: ['empathy', 'scenes'].includes(slot.type) ? ['사진으로 확인하세요'] : [],
      ...(slot.type === 'empathy' ? {icon: 'box'} : {}),
      ...(slot.type === 'features' ? {chip: null} : {}),
      ...(slot.type === 'scenes' ? {tag: 'SCENE'} : {}),
    }));
    if (slot.visionCallouts) block.callouts = [];
    return [slot.id, block];
  }))};
}

const baseCopy = request => minimalCopy(detailPagePlanPayload(request));
const blockOf = (page, type) => page.blocks.find(block => block.type === type);

function assertError(request, model, code) {
  const result = normalizeDetailPagePlan(request, model);
  assert.equal(result.page, null);
  assert.ok(result.issues.some(issue => issue.level === 'error' && issue.code === code), JSON.stringify(result.issues));
  return result.issues;
}

function assertPage(result) {
  assert.ok(result.page, JSON.stringify(result.issues));
  assert.deepEqual(result.issues.filter(issue => issue.level === 'error'), []);
  return result.page;
}

 test('rejects invalid IDs, categories, descriptions, image sources, prices and duplicate IDs', () => {
  const cases = [
    [{requestId: 'bad id'}, /requestId/], [{category: 'toString'}, /category/],
    [{description: ['1', '2', '3', '4', '5', '6', '7']}, /description/], [{photos: []}, /photos/],
    [{photos: [{id: 'p', src: '../private.png'}]}, /src/],
    [{photos: [{id: 'p', src: 'https://example.com/a.jpg'}]}, /src/],
    [{photos: [{id: 'p', src: 'data:image/png;base64,AAAA'}]}, /MIME/],
    [{photos: [{id: 'p', src: 'a.png', role: 'other'}]}, /role/],
    [{photos: [{id: 'p', src: 'a.png'}, {id: 'p', src: 'b.png'}]}, /중복/],
    [{offer: {price: 1200.5}}, /offer.price/], [{brandColor: '#xyz'}, /brandColor/],
    [{facts: [{key: 'x', label: '주사율'}, {key: 'x', label: '응답 속도'}]}, /중복/],
  ];
  for (const [override, expected] of cases) {
    assert.throws(() => normalizeDetailPageRequest({...monitorInput(), ...override}), expected);
  }
});

test('uses the fixed model and strict schema; only attached photos go to vision', () => {
  const input = monitorInput();
  input.photos[0].src = PNG;
  const request = normalizeDetailPageRequest(input);
  const payload = detailPagePlanPayload(request);
  assert.equal(DETAIL_PAGE_MODEL, 'gpt-5.5');
  assert.equal(payload.model, DETAIL_PAGE_MODEL);
  assert.equal(payload.max_completion_tokens, 6000);
  assert.equal(payload.response_format.type, 'json_schema');
  const {strict, schema} = payload.response_format.json_schema;
  assert.equal(strict, true);
  assertStrict(schema);
  assert.deepEqual(Object.keys(schema.properties), ['blocks']);
  const props = schema.properties.blocks.properties;
  // 사진 2장: 첫 화면에 쓴 사진은 기능 구역에 다시 쓰지 않아 기능 구역은 1개, 콜아웃은 요청하지 않는다.
  assert.deepEqual(Object.keys(props['feature-1'].properties), ['eyebrow', 'title', 'lead']);
  assert.equal(props['feature-2'], undefined);
  for (const block of Object.values(props)) assert.deepEqual(block.properties.eyebrow.type, ['string', 'null']);
  assert.equal(props.hero.properties.badges.maxItems, 3);
  assert.equal(props.glance.properties.items.minItems, 3);
  assert.equal(props.glance.properties.items.maxItems, 3);
  for (const type of ['buy', 'outro']) assert.equal(props[type].properties.title.minItems, 1);
  const content = payload.messages[1].content;
  assert.equal(JSON.parse(content[1].text).photoId, 'front');
  assert.deepEqual(content[2], {type: 'image_url', image_url: {url: PNG, detail: 'low'}});
  assert.equal(JSON.parse(content[3].text).attached, false);
  assert.equal(content.length, 4);
  assert.equal(getBrief(payload).theme, 'night-violet');
  assert.equal(getBrief(payload).flow, 'B');
  assert.equal(Object.hasOwn(getBrief(payload), 'allowedCopy'), false);
  assert.match(payload.messages[0].content, /description·확인된 사양에 없는 기능·소재·효능을 새로 주장하지 말 것/u);
  assert.match(payload.messages[0].content, /톤 예시/u);
  assert.match(payload.messages[0].content, /비가 와도,/u);
  assert.match(payload.messages[0].content, /모니터 두 대,/u);
});

test('flow A monitor fixture renders creative copy and the new fields without replacing seller slots', () => {
  const request = normalizeDetailPageRequest(sceneMonitorInput());
  const payload = detailPagePlanPayload(request);
  const {flow, slots} = getBrief(payload);
  assert.equal(flow, 'A');
  assert.deepEqual(slots.map(slot => slot.type), ['hero', 'features', 'stats', 'empathy', 'scenes', 'gallery', 'spec', 'buy', 'outro']);
  assert.deepEqual(slots.find(slot => slot.type === 'gallery').refs, ['front', 'side']);
  const {schema} = payload.response_format.json_schema;
  assertStrict(schema);
  const props = schema.properties.blocks.properties;
  const schemaSource = readFileSync(new URL('../src/detail-page/schema.ts', import.meta.url), 'utf8');
  const iconSource = /export type IconName\s*=([^;]+);/u.exec(schemaSource)[1];
  const iconNames = [...iconSource.matchAll(/'([^']+)'/gu)].map(match => match[1]);
  assert.deepEqual(props.empathy.properties.items.items.properties.icon.enum, iconNames);
  assert.deepEqual(props.features.properties.icons.items.properties.icon.enum, iconNames);
  assert.deepEqual(props.features.properties.items.items.properties.chip.type, ['string', 'null']);
  const result = normalizeDetailPagePlan(request, monitorCopy());
  const page = assertPage(result);
  assert.deepEqual(result.issues, validatePage(page));
  assert.ok(result.issues.some(issue => issue.code === 'slot.fact'));
  assert.deepEqual(page.product.reviews, []);
  assert.equal(blockOf(page, 'hero').image, 'desk');
  assert.equal(blockOf(page, 'hero').eyebrow, 'DESK SETUP');
  assert.deepEqual(blockOf(page, 'hero').badges, ['49인치', '165Hz']);
  assert.equal(blockOf(page, 'empathy').pains[0].icon, 'split');
  assert.equal(blockOf(page, 'empathy').answer.length, 2);
  assert.equal(blockOf(page, 'features').items[0].chip, 'CURVED');
  assert.equal(Object.hasOwn(blockOf(page, 'features').items[1], 'chip'), false);
  assert.equal(blockOf(page, 'features').icons[0].icon, 'monitor');
  assert.equal(blockOf(page, 'scenes').scenes[1].tag, 'WORK');
  assert.equal(blockOf(page, 'stats').image, 'side');
  assert.deepEqual(blockOf(page, 'stats').stats, monitorCopy().blocks.stats.stats);
  assert.equal(Object.hasOwn(blockOf(page, 'outro'), 'eyebrow'), false);
});

test('model metadata cannot override seller facts, offer, photos, theme or block layout', () => {
  const request = normalizeDetailPageRequest(monitorInput());
  const model = baseCopy(request);
  model.product = {facts: [{key: 'fake', value: '1000Hz'}], offer: {price: 1}, reviews: [{orderId: 'fake'}]};
  model.facts = model.product.facts;
  model.offer = model.product.offer;
  model.images = [{id: 'fake', src: 'fake.png'}];
  model.theme = 'ivory-gold';
  Object.assign(model.blocks.hero, {type: 'buy', image: 'fake', variant: 'scene'});
  const page = assertPage(normalizeDetailPagePlan(request, model));
  assert.deepEqual(page.product.facts, request.facts);
  assert.deepEqual(page.product.offer, request.offer);
  assert.deepEqual(page.product.reviews, []);
  assert.deepEqual(page.images, request.photos);
  assert.equal(page.theme, 'night-violet');
  assert.equal(page.blocks[0].type, 'hero');
  assert.equal(page.blocks[0].variant, 'studio');
  assert.equal(page.blocks[0].image, 'front');
  // 사진 2장·숫자 2개: 숫자·사진 모음·후기 구역은 만들지 않는다(2026-12-12 비평 반영).
  for (const type of ['stats', 'gallery', 'angles', 'reviews']) assert.equal(blockOf(page, type), undefined, type);
  assert.equal(blockOf(page, 'feature').image, 'side');
});

test('banned wording, fabricated numbers and broken markup still fail and reach repair', () => {
  const request = normalizeDetailPageRequest(monitorInput());
  const model = baseCopy(request);
  model.blocks.hero.title = ['최고의 모니터'];
  model.blocks['feature-1'].lead = ['240Hz', '[[화면'];
  const issues = assertError(request, JSON.stringify(model), 'banned');
  for (const code of ['fact.unsupported', 'markup']) {
    assert.ok(issues.some(issue => issue.level === 'error' && issue.code === code), code);
  }
  const repair = detailPageRepairPayload(request, model, issues);
  assert.equal(repair.model, 'gpt-5.5');
  assert.equal(repair.max_completion_tokens, 6000);
  assert.deepEqual(repair.response_format, detailPagePlanPayload(request).response_format);
  const feedback = JSON.parse(repair.messages[1].content.at(-1).text);
  assert.deepEqual(JSON.parse(feedback.previous), model);
  assert.ok(feedback.errors.some(issue => issue.code === 'banned'));
  assert.ok(feedback.errors.every(issue => !issue.code.startsWith('slot.')));
});

test('checks new shapes, required titles, line counts and display widths at assembly', () => {
  const request = normalizeDetailPageRequest(sceneMonitorInput());
  const cases = [
    ['plan.shape', b => { delete b.hero.eyebrow; }],
    ['plan.shape', b => { b.hero.eyebrow = 'Rain Run'; }],
    ['plan.shape', b => { b.hero.badges = ['가', '나', '다', '라']; }],
    ['copy.width', b => { b.hero.badges = ['[[가나다라마바사아자차카타파]]']; }],
    ['plan.shape', b => { b.empathy.items[0].icon = 'unknown'; }],
    ['plan.shape', b => { b.empathy.answer = []; }],
    ['plan.shape', b => { delete b.features.items[0].chip; }],
    ['plan.shape', b => { b.features.icons = Array(6).fill({icon: 'monitor', label: ['화면']}); }],
    ['copy.width', b => { b.features.icons[0].label = ['가나다라마바사']; }],
    ['plan.shape', b => { b.scenes.items[0].tag = 'WORK DAY'; }],
    ['copy.width', b => { b.stats.stats[0].label = '가나다라마바사아자'; }],
    ['stats.value', b => { b.stats.stats[0].value = '165Hz'; }],
    ['plan.shape', b => { b.stats.stats.pop(); }],
    ['plan.shape', b => { delete b.buy.title; }],
    ['plan.shape', b => { b.outro.title = []; }],
  ];
  for (const [code, mutate] of cases) {
    const model = monitorCopy();
    mutate(model.blocks);
    assertError(request, model, code);
  }
  const studio = normalizeDetailPageRequest(monitorInput());
  const model = baseCopy(studio);
  model.blocks.glance.items.pop();
  assertError(studio, model, 'plan.shape');
});

test('stats follow the benefit blocks (glance or features), cap at four and require two numeric facts in tech or beauty', () => {
  const input = monitorInput();
  input.facts[0].value = '49인치 (125cm)';
  input.facts.push(...['1500R', '3년', '2개'].map((value, i) => ({key: `extra-${i}`, label: '사양', value})));
  const slotsFor = override => getBrief(detailPagePlanPayload(normalizeDetailPageRequest({...input, ...override}))).slots;
  const slots = slotsFor({});
  const index = slots.findIndex(slot => slot.type === 'stats');
  assert.ok(['glance', 'features'].includes(slots[index - 1].type));
  assert.equal(slots[index + 1].type, 'empathy');
  assert.deepEqual(slots[index].statsFacts.map(fact => fact.value), ['49인치', '165Hz', '1500R', '3년']);
  assert.equal(slotsFor({category: 'sports'}).some(slot => slot.type === 'stats'), false);
  assert.equal(slotsFor({facts: [input.facts[0], {key: 'color-ink', label: '색상', value: '#123456'}]}).some(slot => slot.type === 'stats'), false);
  assert.ok(slotsFor({category: 'beauty'}).some(slot => slot.type === 'stats'));
  const sceneOnly = slotsFor({photos: [{id: 'desk', src: 'desk.jpg', role: 'scene'}]});
  assert.equal(Object.hasOwn(sceneOnly.find(slot => slot.type === 'stats'), 'image'), false);
});

test('beauty claims need matching evidence and are not repeated from the product name', () => {
  const input = {
    requestId: 'beauty_cream', productName: '데일리 크림', category: 'beauty',
    description: ['데일리 크림', '아침에 바르는 크림'], photos: [{id: 'jar', src: 'jar.jpg'}],
    facts: [],
  };
  // 판매자 입력의 제한 표현은 빼지 않고 알린다: 동의 없이는 멈춘다.
  assert.throws(() => normalizeDetailPageRequest({...input, productName: 'V라인 데일리 크림'}), error => error.code === 'AD_CLAIMS_NEED_CONSENT');
  assert.throws(() => normalizeDetailPageRequest({...input, facts: [{key: 'seller-note', label: '판매자 메모', value: '주름 개선'}]}), error => error.code === 'AD_CLAIMS_NEED_CONSENT');
  const request = normalizeDetailPageRequest(input);
  assert.deepEqual(getBrief(detailPagePlanPayload(request)).forbiddenBeautyClaims, ['실 리프팅', '안면 거상', 'V라인', '주름 개선', '미백']);
  for (const title of [['실 리프팅'], ['안면 거상'], ['[[Ｖ]]-라인'], ['주름', '**개선**'], ['미백']]) {
    const model = baseCopy(request);
    model.blocks.hero.title = title;
    assertError(request, model, 'beauty.claim');
  }
  const proof = {key: 'functional-certification-wrinkle', label: '기능성 인증', value: '주름 개선', source: '식약처 보고번호: SAMPLE-ABC'};
  const certified = normalizeDetailPageRequest({...input, facts: [proof]});
  const model = baseCopy(certified);
  model.blocks.hero.badges = ['주름 개선'];
  assertPage(normalizeDetailPagePlan(certified, model));
  for (const override of [
    {facts: [{...proof, source: '판매자 입력'}]},
    {facts: [{...proof, value: '미백'}]},
  ]) {
    assertError(normalizeDetailPageRequest({...input, ...override}), model, 'beauty.claim');
  }
  model.blocks.hero.badges = ['미백'];
  assertError(certified, model, 'beauty.claim');
});

test('photo-only input accepts situational copy and leaves seller values unfilled', () => {
  const request = normalizeDetailPageRequest({requestId: 'vomero_min', productName: '보메로', category: 'sports', photos: [{id: 'shoe', src: 'shoe.jpg'}]});
  const payload = detailPagePlanPayload(request);
  assert.equal(getBrief(payload).theme, 'night-lime');
  assert.equal(getBrief(payload).flow, 'B');
  assert.deepEqual(getBrief(payload).slots.map(slot => slot.type), ['hero', 'glance', 'empathy', 'feature', 'spec', 'buy', 'outro']);
  const model = minimalCopy(payload);
  model.blocks.hero.title = ['비가 와도,', '[[오늘의 러닝을]]'];
  const result = normalizeDetailPagePlan(request, model);
  const page = assertPage(result);
  assert.deepEqual(blockOf(page, 'hero').title, model.blocks.hero.title);
  assert.equal(page.product.offer.price, null);
  assert.equal(page.product.offer.delivery, null);
  assert.deepEqual(page.product.facts, []);
  assert.ok(result.issues.some(issue => issue.code === 'slot.price'));
});

test('photo-only pages stay short: each photo at most twice, angles from four photos, no callouts', () => {
  const four = monitorInput();
  four.photos.push({id: 'back', src: 'img/back.png'}, {id: 'port', src: 'img/port.png'});
  const slots = getBrief(detailPagePlanPayload(normalizeDetailPageRequest(four))).slots;
  assert.deepEqual(slots.map(slot => slot.type), ['hero', 'glance', 'empathy', 'feature', 'feature', 'angles', 'spec', 'buy', 'outro']);
  assert.deepEqual(slots.filter(slot => slot.type === 'feature').map(slot => slot.image), ['side', 'back']);
  assert.ok(slots.every(slot => !slot.visionCallouts));
  const uses = new Map();
  for (const slot of slots) for (const id of [slot.image, ...(slot.refs ?? [])].filter(Boolean)) uses.set(id, (uses.get(id) ?? 0) + 1);
  assert.ok([...uses.values()].every(n => n <= 2), JSON.stringify([...uses]));
});

test('malformed or incomplete responses return errors instead of partial pages', () => {
  const request = normalizeDetailPageRequest(monitorInput());
  for (const model of ['{', null, {blocks: {}}, {blocks: null}]) assertError(request, model, 'plan.shape');
});

test('mood effects: event text picks a closing effect, sellers can override or turn it off', () => {
  const plain = assertPage(normalizeDetailPagePlan(normalizeDetailPageRequest(sceneMonitorInput()), monitorCopy()));
  assert.equal(Object.hasOwn(blockOf(plain, 'outro'), 'fx'), false);
  const xmas = normalizeDetailPageRequest({...sceneMonitorInput(), event: '크리스마스 특가'});
  const page = assertPage(normalizeDetailPagePlan(xmas, monitorCopy()));
  assert.equal(blockOf(page, 'outro').fx, 'lights');
  assert.equal(getBrief(detailPagePlanPayload(xmas)).slots.find(slot => slot.type === 'outro').fx, 'lights');
  const chosen = normalizeDetailPageRequest({...sceneMonitorInput(), event: '크리스마스 특가', effects: {hero: 'neon', action: 'none'}});
  const custom = assertPage(normalizeDetailPagePlan(chosen, monitorCopy()));
  assert.equal(blockOf(custom, 'hero').motion, 'neon');
  assert.equal(Object.hasOwn(blockOf(custom, 'outro'), 'fx'), false);
  assert.throws(() => normalizeDetailPageRequest({...sceneMonitorInput(), effects: {hero: 'confetti'}}));
  assert.throws(() => normalizeDetailPageRequest({...sceneMonitorInput(), effects: {action: 'rain'}}));
});

test('photos with text are reference material: read first, never placed in the page', () => {
  const input = monitorInput();
  input.photos.push({id: 'cap1', src: PNG, text: true}, {id: 'cap2', src: 'img/cap2.png', text: true});
  const request = normalizeDetailPageRequest(input);
  // Only attached reference photos are read, in high detail.
  const reference = referenceExtractPayload(request);
  const images = reference.messages[1].content.filter(part => part.type === 'image_url');
  assert.deepEqual(images.map(part => part.image_url.detail), ['high']);
  assert.equal(referenceExtractPayload(normalizeDetailPageRequest(monitorInput())), null);
  // The plan never sees or places a reference photo.
  const payload = detailPagePlanPayload(request);
  for (const slot of getBrief(payload).slots) for (const id of [slot.image, ...(slot.refs ?? [])].filter(Boolean)) assert.ok(!id.startsWith('cap'), slot.id);
  assert.ok(!JSON.stringify(payload.messages[1].content).includes('cap1'));
  const page = assertPage(normalizeDetailPagePlan(request, minimalCopy(payload)));
  assert.deepEqual(page.images.map(im => im.id), ['front', 'side']);
  assert.throws(() => normalizeDetailPageRequest({...monitorInput(), photos: [{id: 'p', src: 'a.png', text: 'yes'}]}), /text/);
  const many = monitorInput();
  many.photos = [{id: 'shot', src: PNG}, ...Array.from({length: 10}, (_, i) => ({id: `c${i}`, src: PNG, text: true}))];
  assert.equal(referenceExtractPayload(normalizeDetailPageRequest(many)).messages[1].content.filter(part => part.type === 'image_url').length, 8);
});

test('reference text becomes description and seller-image facts after checks', () => {
  const input = {requestId: 'serum_ref_01', productName: '보습 세럼 50ml', category: 'beauty', description: '촉촉하게 마무리돼요',
    photos: [{id: 'bottle', src: 'img/bottle.png'}, {id: 'cap1', src: PNG, text: true}],
    facts: [{key: 'size', label: '용량', value: '50ml'}], offer: {price: 59000, policies: []}};
  const request = normalizeDetailPageRequest(input);
  const merged = mergeReference(request, JSON.stringify({
    points: ['촉촉하게 마무리돼요', '민감한 피부도 쓸 수 있어요', '업계 최고의 세럼', '미백 효과'],
    facts: [
      {label: '피부 두께(24일)', value: '+58%', photoId: 'cap1'}, {label: '피부 치밀도', value: '+32%', photoId: 'cap1'},
      {label: '보습', value: '+30%', photoId: 'cap1'}, {label: '주름', value: '-16%', photoId: 'cap1'}, {label: '용량', value: '30ml', photoId: 'cap1'},
      {label: '수상', value: 'No.1', photoId: 'cap1'}, {label: '성분', value: '히알루론산', photoId: 'bottle'},
    ],
  }));
  assert.deepEqual(merged.description, ['촉촉하게 마무리돼요', '민감한 피부도 쓸 수 있어요']);
  assert.deepEqual(merged.facts.slice(1).map(({label, value, source}) => [label, value, source]), [
    ['피부 두께(24일)', '+58%', REFERENCE_SOURCE], ['피부 치밀도', '+32%', REFERENCE_SOURCE], ['보습', '+30%', REFERENCE_SOURCE],
  ]);
  assert.equal(merged.facts[0].value, '50ml');
  assert.equal(mergeReference(request, '{'), request);
  // Seller-image numbers are confirmed facts, so the numbers section and copy may use them.
  const slots = getBrief(detailPagePlanPayload(merged)).slots;
  assert.deepEqual(slots.find(slot => slot.type === 'stats').statsFacts.map(f => f.value), ['50ml', '+58%', '+32%', '+30%']);
});

test('the plan run reads reference photos once before planning', async () => {
  const input = monitorInput();
  input.photos.push({id: 'cap1', src: PNG, text: true});
  const request = normalizeDetailPageRequest(input);
  const bodies = [];
  const reply = content => ({ok: true, json: async () => ({usage: {prompt_tokens: 1000, completion_tokens: 100}, choices: [{message: {content: JSON.stringify(content)}}]})});
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.response_format.json_schema.name === 'detail_page_reference') return reply({points: ['책상 위 선이 줄어요'], facts: [{label: '밝기', value: '400nit', photoId: 'cap1'}]});
    const merged = mergeReference(request, {points: ['책상 위 선이 줄어요'], facts: [{label: '밝기', value: '400nit', photoId: 'cap1'}]});
    return reply(minimalCopy(detailPagePlanPayload(merged)));
  };
  const result = await runDetailPagePlan(request, {apiKey: 'test', fetchImpl});
  assert.deepEqual(bodies.map(body => body.response_format.json_schema.name), ['detail_page_reference', 'detail_page_copy']);
  assert.ok(result.page.product.facts.some(fact => fact.label === '밝기' && fact.source === REFERENCE_SOURCE));
  assert.ok(!result.page.images.some(im => im.id === 'cap1'));
});

const claimInput = () => ({
  ...monitorInput(), productName: '아시아 No.1 49인치 모니터',
  description: ['커브드 화면', '업계 최고의 화질', '높이 조절'],
  facts: [{key: 'size', label: '화면 크기', value: '49인치'}, {key: 'award', label: '수상', value: '판매 1위'}],
  offer: {price: 620000, delivery: '무료배송', badge: '100% 만족', policies: [{label: '교환', value: '7일 이내'}]},
  event: '최초 공개',
});

test('seller ad claims are never dropped: without consent the request stops with the list, with consent everything is kept', () => {
  assert.throws(() => normalizeDetailPageRequest(claimInput()), error => {
    assert.equal(error.code, 'AD_CLAIMS_NEED_CONSENT');
    assert.deepEqual(error.claims.map(c => [c.where, c.phrase]), [['상품명', 'No.1'], ['상세설명', '최고의'], ['상품 정보', '1위'], ['구매 안내', '100%'], ['추가요청', '최초']]);
    return true;
  });
  const request = normalizeDetailPageRequest({...claimInput(), adConsent: true});
  assert.equal(request.productName, '아시아 No.1 49인치 모니터');
  assert.deepEqual(request.description, ['커브드 화면', '업계 최고의 화질', '높이 조절']);
  assert.deepEqual(request.facts.map(fact => fact.key), ['size', 'award']);
  assert.equal(request.offer.badge, '100% 만족');
  assert.equal(request.event, '최초 공개');
  // 동의하면 판매자 표현을 살리라는 규칙을 보내고, 검수도 그 표현을 막지 않는다.
  const payload = detailPagePlanPayload(request);
  assert.match(payload.messages[0].content, /sellerAcceptedClaims/);
  assert.equal(getBrief(payload).sellerAcceptedClaims, true);
  const copy = baseCopy(request);
  copy.blocks.hero.title = ['업계 최고의 화질'];
  const result = normalizeDetailPagePlan(request, JSON.stringify(copy));
  assert.ok(result.page, JSON.stringify(result.issues));
  assert.ok(!result.issues.some(issue => issue.code === 'banned'));
  // 동의 없는 요청은 여전히 막는다.
  assert.equal(normalizeDetailPagePlan(normalizeDetailPageRequest(monitorInput()), JSON.stringify(copy)).page, null);
});

test('check-only reads reference photos, reports claims without charging, and the plan reuses what it read', async () => {
  const input = {...claimInput(), photos: [...monitorInput().photos, {id: 'cap1', src: PNG, text: true}]};
  const read = {points: ['업계 1위 판매량'], facts: [{label: '밝기', value: '400nit', photoId: 'cap1'}, {label: '방수', value: '완전 방수', photoId: 'cap1'}]};
  const reply = content => ({ok: true, json: async () => ({usage: {prompt_tokens: 1000, completion_tokens: 100}, choices: [{message: {content: JSON.stringify(content)}}]})});
  const names = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    names.push(body.response_format.json_schema.name);
    return reply(read);
  };
  const check = normalizeDetailPageRequest({...input, checkOnly: true});
  await assert.rejects(runDetailPagePlan(check, {apiKey: 'test', fetchImpl}), error => {
    assert.equal(error.code, 'AD_CHECK_DONE');
    assert.ok(error.costMicros > 0);
    const where = Object.fromEntries(error.check.claims.map(c => [c.phrase, c.where]));
    assert.equal(where['No.1'], '상품명');
    assert.equal(where['완전 방수'], `참고 이미지 (사진 ${input.photos.length})`);
    assert.deepEqual(error.check.reference, read);
    return true;
  });
  assert.deepEqual(names, ['detail_page_reference']);
  assert.deepEqual(referenceClaims(check, read).map(c => c.phrase), ['1위', '완전 방수']);
  // 주름 기능성 심사가 없는 화장품은 사진 속 주름 수치도 알린다.
  const beauty = normalizeDetailPageRequest({requestId: 'beauty_ref_01', productName: '세럼', category: 'beauty', photos: [{id: 'b1', src: PNG}, {id: 'cap1', src: PNG, text: true}]});
  assert.deepEqual(referenceClaims(beauty, {points: [], facts: [{label: '주름', value: '-16%', photoId: 'cap1'}]}).map(c => [c.where, c.phrase]), [['참고 이미지 (사진 2)', '주름 -16%']]);
  // 동의하고 읽은 내용을 넘기면 다시 읽지 않고, 표현을 빼지 않고 합친다.
  const planned = normalizeDetailPageRequest({...input, adConsent: true, reference: read});
  const merged = mergeReference(planned, read);
  assert.ok(merged.description.includes('업계 1위 판매량'));
  assert.ok(merged.facts.some(f => f.value === '완전 방수'));
  names.length = 0;
  const copyFetch = async (_url, init) => { names.push(JSON.parse(init.body).response_format.json_schema.name); return reply(minimalCopy(detailPagePlanPayload(merged))); };
  const result = await runDetailPagePlan(planned, {apiKey: 'test', fetchImpl: copyFetch});
  assert.deepEqual(names, ['detail_page_copy']);
  assert.ok(result.page.product.facts.some(f => f.value === '완전 방수'));
  // 동의 없이 참고 이미지에 광고 표현이 있으면 기획 전에 멈춘다.
  const noConsent = normalizeDetailPageRequest({...monitorInput(), photos: input.photos, reference: read});
  await assert.rejects(runDetailPagePlan(noConsent, {apiKey: 'test', fetchImpl: copyFetch}), error => error.code === 'AD_CLAIMS_NEED_CONSENT' && error.check.claims.length === 2);
});

function storyboardCopy(req) {
  const payload = detailPagePlanPayload(req);
  assertStrict(payload.response_format.json_schema.schema);
  const m = minimalCopy(payload);
  for (const s of getBrief(payload).slots) {
    if (s.pick) m.blocks[s.id].items.forEach((it,i) => it.photoId = s.refs[i]);
  }
  return m;
}
test('versioned input retains long seller copy and uses each photo once for 0 to 4 completed scenes', () => {
  const sellerRequest = '가'.repeat(430) + ' 인물 금지';
  for(let n=0;n<=4;n++) for(let p=1;p<=10;p++) {
    const photos = Array.from({length:n+p},(_,i) => ({id:'ph'+i, src:'img/photo.png', role:i<p?'original':'scene'}));
    const q = normalizeDetailPageRequest({...monitorInput(),category:'detail2/tech',photos,sellerRequest,sourceDescription:'가'.repeat(1410)+'\n마지막 줄'});
    const brief = getBrief(detailPagePlanPayload(q));
    assert.equal(brief.sellerPreferences, sellerRequest);
    assert.match(brief.sellerDescription,/마지막 줄$/);
    const refs = brief.slots.flatMap(s=>s.refs ?? (s.image?[s.image]:[]));
    assert.deepEqual([...refs].sort(),photos.map(p=>p.id).sort());
    assertPage(normalizeDetailPagePlan(q,storyboardCopy(q)));
  }
});
test('storyboard rejects duplicated, foreign or mismatched photo IDs, binds stats labels and numeric units', () => {
  const input = sceneMonitorInput();
  input.photos[3].alt = 'PBP 화면 분할'; input.photos[4].alt = 'HDR 색 표현';
  const req = normalizeDetailPageRequest({...input, category:'detail2/tech'});
  const model = storyboardCopy(req);
  model.blocks.stats.stats[0].label = '주사율';
  const result = assertPage(normalizeDetailPagePlan(req, model));
  assert.equal(blockOf(result,'stats').stats[0].label,'화면 크기');
  for (const id of ['work','wrong']) {
    model.blocks.scenes.items[1].photoId = id;
    assertError(req,model,'plan.shape');
  }
  model.blocks.scenes.items[1].photoId = 'game';
  model.blocks.scenes.items[1].title = 'PBP 화면 분할';
  assertError(req,model,'image.topic');
  model.blocks.scenes.items[1].photoId = 'work'; model.blocks.scenes.items[0].photoId = 'game';
  assertPage(normalizeDetailPagePlan(req,model));
  model.blocks.hero.title = ['165인치 49Hz'];
  assertError(req,model,'fact.unit');
});
test('preflight without captures is uncharged and makes no provider call',async()=>{
  const req = normalizeDetailPageRequest({...monitorInput(),category:'detail2/tech',checkOnly:true});
  let calls=0;
  await assert.rejects(runDetailPagePlan(req,{apiKey:'mock',fetchImpl:()=>{ calls++; throw Error(); }}),
    err=>err.code==='AD_CHECK_DONE' && err.costMicros===0);
  assert.equal(calls,0);
  assert.throws(()=>normalizeDetailPageRequest({...monitorInput(),category:'detail3/tech'}));
});
test('concrete product noun wins; exclusions and supported functions guide the shot list',async()=>{
  const {parseQuickInput,guessCategory}=await import('../src/detail-page/quick.ts');
  const {recommendedShots,storyboard,withDemonstration}=await import('../src/detail-page/storyboard.ts');
  for (const [input,want] of [['러닝화\n280g','sports'],['보메로 18\n부드러운 쿠션','sports'],['아이스크림 500g','food'],['세럼 30ml','beauty']]) assert.equal(guessCategory(input),want);
  assert.equal(parseQuickInput({name:'시계',description:'',request:'무료배송 제외',photos:[]}).delivery,null);
  const shipping = description => parseQuickInput({name:'텀블러',description,request:'',photos:[]}).delivery;
  assert.equal(shipping('제주 외 무료배송'), null);
  assert.equal(shipping('무료배송\n도서산간 배송비 별도'), null);
  assert.equal(shipping('무료배송과 당일 출발'), '무료배송 · 당일 출발');
  const readPrice = description => parseQuickInput({name:'텀블러',description,request:'',photos:[]}).price;
  assert.equal(readPrice('배송비: 3,000원\n판매가는 29,800원입니다.'), 29800);
  assert.equal(readPrice('할인 금액: 1,500원'), null);
  assert.deepEqual([0,1,2,3,4,5,10].map(n=>recommendedShots(n)),[0,4,3,2,1,0,0]);
  const plan = {name:'모니터', evidence:'PBP 지원', request:'분위기. '.repeat(83)+'얼굴 금지', category:'tech'};
  const cast = '30대후반 피부가 밝고 광채가 나는 호감형 한국 여성 모델을 적용시키고 30대~40대 타겟으로 화장품 기능을 부각시켜줘.';
  const [hero] = storyboard({name:'세럼',category:'beauty',request:cast,evidence:''},2);
  assert.equal(hero.label,'모델과 상품');
  assert.match(hero.brief,/30대후반.*한국 여성 모델/);
  assert.doesNotMatch(hero.brief,/단독 정물/);
  assert.equal(recommendedShots(8,cast),1);
  assert.equal(recommendedShots(8,'모델 없이 제작'),0);
  assert.equal(recommendedShots(6,'30대~40대 타깃'),0);
  const shots = storyboard(plan,4);
  assert.match(shots[1].label,/분할/);
  assert.equal(shots.every(s=>s.brief.includes('얼굴 금지')),true);
  const req = normalizeDetailPageRequest({...monitorInput(), category:'detail2/tech', sourceDescription:'PBP 지원'});
  const page = assertPage(normalizeDetailPagePlan(req,storyboardCopy(req)));
  assert.equal(blockOf(withDemonstration(page),'demo').illustration,'pbp');
  for (const deny of ['PBP 미지원','PBP 지원 안 함','PBP: no','PBP?']) {
    assert.equal(blockOf(withDemonstration({...page,sourceDescription:deny}),'demo'),undefined);
  }
});

test('beauty campaign plans on product photos alone and applies compatible catalog directions without accepting generated claims', async()=>{
  const {beautyCount,skillMenu}=await import('../src/detail-page/beauty-campaign.ts');
  const {storyboard}=await import('../src/detail-page/storyboard.ts');
  const sourceDescription='건조한 피부를 위한 세럼\n히알루론산: 수분 보습\n피부결: +1.3%';
  const input={requestId:'campaign_preflight',category:'detail2/beauty',productName:'수분 세럼',sourceDescription,beautyCampaign:true,
    photos:['set','single','detail'].map(id=>({id,src:PNG,role:'original'})),sellerRequest:'30대 초반 한국인 여성 모델'};
  const plan={category:'beauty',name:input.productName,request:input.sellerRequest,evidence:sourceDescription};
  assert.equal(beautyCount(sourceDescription,false),6);
  const roles=storyboard(plan,6).map(s=>s.label);
  assert.equal(new Set(roles).size,6);
  assert.ok(roles.every(r=>skillMenu(r).primary.length>0));
  const req=normalizeDetailPageRequest({...input,roles,checkOnly:true});
  const payload=referenceExtractPayload(req);
  assertStrict(payload.response_format.json_schema.schema);
  assert.equal(payload.messages[1].content.filter(x=>x.type==='image_url').length,3);
  let calls=0,reference;
  const mock={points:['가짜 효능'],facts:[{photoId:'single',label:'만족도',value:'99%'}],
    art:{cut0:{photoId:'single',primary:'high-key-portrait',accent:'studio-key-fill',visual:'은색 뚜껑을 따라 흐르는 푸른 반사광'},cut1:{photoId:'fake',primary:'billboard-3d',accent:'wrong',visual:'99% 문구를 추가해'}}};
  await assert.rejects(runDetailPagePlan(req,{apiKey:'mock',fetchImpl:async()=>{
    calls++;
    return {ok:true,json:async()=>({usage:{prompt_tokens:200,completion_tokens:100},choices:[{message:{content:JSON.stringify(mock)}}]})};
  }}),e=>{
    reference=e.check?.reference;
    return e.code==='AD_CHECK_DONE' && e.costMicros===4000;
  });
  assert.equal(calls,1);
  assert.deepEqual(reference.facts,[]);
  assert.deepEqual(reference.points,[]);
  assert.equal(reference.art[0].photoId,'single');
  assert.equal(reference.art[1].photoId,'set');
  const result=storyboard({...plan,art:reference.art},6);
  assert.match(result[0].brief,/Bright high-key portrait/);
  assert.match(result[0].brief,/Studio three-point lighting/);
  assert.match(result[0].brief,/은색 뚜껑을 따라 흐르는 푸른 반사광/);
  assert.equal(reference.art[1].visual,undefined);
  assert.equal(reference.art[1].role,roles[1]);
  const reversed=storyboard({...plan,art:[...reference.art].reverse()},6);
  assert.deepEqual(reversed,result);
  assert.ok(result.every(s=>s.brief.length<=540 && !s.brief.includes('billboard')));
  assert.ok(storyboard({...plan,request:'모델 없이 제품만'},6).every(s=>s.brief.includes('사람·손·얼굴 금지')));
  assert.throws(()=>normalizeDetailPageRequest({...input,roles:['unknown'],checkOnly:true}));
  assert.throws(()=>normalizeDetailPageRequest({...input,roles:[...roles,roles[0]],checkOnly:true}));
});

test('beauty page from originals, with no competitor layout: proof, formula, benefits, use and editable JPG action survive', async()=>{
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const {pictureFields,applyFields}=await import('../src/detail-page/edit-fields.ts');
  const {storyboard}=await import('../src/detail-page/storyboard.ts');
  const sourceDescription='건조한 피부를 위한 세럼\n히알루론산: 수분 보습\n피부결: +1.3%';
  const input={requestId:'campaign_details',category:'detail2/beauty',beautyCampaign:true,productName:'수분 세럼',
    sourceDescription, offer:{price:29000},facts:[{key:'acid',label:'히알루론산',value:'수분 보습'},{key:'skin',label:'피부결',value:'+1.3%'}]};
  const shots=storyboard({name:input.productName,request:'한국인 모델',category:'beauty',evidence:sourceDescription},6);
  for(const n of [1,3,5,10]){
    const photos=[...Array.from({length:n},(_,i)=>({id:'p'+i,role:'original',src:PNG})),
      ...shots.map((s,i)=>({id:'s'+i,role:'scene',src:PNG,alt:s.label}))];
    const req=normalizeDetailPageRequest({...input,photos});
    const payload=detailPagePlanPayload(req);
    const schema=payload.response_format.json_schema.schema.properties.blocks.properties;
    assert.equal(schema.hero.properties.title.maxItems,2);
    const normalized=normalizeDetailPagePlan(req,storyboardCopy(req));
    const page=assertPage(normalized);
    assert.equal(normalized.issues.some(issue=>issue.code.startsWith('flow.')),false);
    assert.equal(validatePage(page).some(issue=>issue.code.startsWith('flow.')),false);
    assert.ok(validatePage({...page,blocks:page.blocks.toReversed()}).some(issue=>issue.code==='flow.order'));
    assert.equal(blockOf(page,'hero').image,'s0');
    assert.equal(blockOf(page,'empathy').image,'s5');
    assert.equal(page.blocks.find(b=>b.presentation==='formula').image,'s4');
    const ids=page.blocks.flatMap(b=>pictureFields(b).map(f=>f.image)).filter(id=>id.startsWith('s'));
    assert.deepEqual(ids.sort(),['s0','s1','s2','s3','s4','s5']);
    const html=renderDetailPage(page,{mode:'static'});
    for(const snippet of ['지금 구매하기','29,000','+1.3%','히알루론산','b-actives','b-response'])assert.ok(html.includes(snippet),snippet);
    assert.equal(applyFields(blockOf(page,'buy'),{actionText:'구성 선택하기'}).actionText,'구성 선택하기');
  }
});

test('product editorial uses actual role menus and original-only references, including exclusions', async()=>{
  const {storyboard}=await import('../src/detail-page/storyboard.ts');
  const {productMenu}=await import('../src/detail-page/product-campaign.ts');
  const plan={name:'남성 러닝화',category:'sports',productCampaign:true,evidence:'경량 폼, 카본 플레이트, 고무 패치',request:''};
  for(const [category,name] of [['sports','러닝화'],['tech','모니터'],['fashion','가방'],['food','원두'],['living','텀블러'],['sports','골프채'],['tech','이어폰'],['living','사료']]){
    for(const request of ['','제품만','인물 없이','남자 모델로 연출']){
      const shots=storyboard({...plan,name,category,request},name==='러닝화'?6:4);
      assert.ok(shots.every(s=>productMenu(s.label).primary.length && s.brief.length<=540));
      if(request==='제품만' || request==='인물 없이') assert.ok(shots.every(s=>s.brief.includes('사람·손·얼굴 금지')));
    }
  }
  const roles=storyboard(plan,6).map(s=>s.label);
  assert.equal(new Set(roles).size,6);
  const body={productName:plan.name,category:'detail2/sports',productCampaign:true,requestId:'product_check_1',checkOnly:true,
    roles,photos:['p1','p2'].map(id=>({id,src:PNG,role:'original'}))};
  assert.throws(()=>normalizeDetailPageRequest({...body,roles:['unknown']}));
  const req=normalizeDetailPageRequest(body);
  const payload=referenceExtractPayload(req);
  assertStrict(payload.response_format.json_schema.schema);
  assert.deepEqual(payload.response_format.json_schema.schema.properties.art.properties.cut0.properties.photoId.enum,['p1','p2']);
  const data={points:['절대 방수'],facts:[{photoId:'p1',label:'무게',value:'55g'}],art:{
    cut0:{photoId:'p2',primary:'low-angle',accent:'studio-key-fill',visual:'회색 중창에 강조한 반사광'},
    cut1:{photoId:'missing',primary:'xray',accent:'none',visual:'99% 추가해'}}};
  let ref;
  await assert.rejects(runDetailPagePlan(req,{apiKey:'test',fetchImpl:async()=>({ok:true,json:async()=>({
    usage:{prompt_tokens:2,completion_tokens:1},choices:[{message:{content:JSON.stringify(data)}}]})})}),
  err=>{ref=err.check?.reference;return err.code==='AD_CHECK_DONE'});
  assert.deepEqual(ref.points,[]);assert.deepEqual(ref.facts,[]);
  assert.equal(ref.art[0].photoId,'p2');assert.equal(ref.art[1].photoId,'p1');
  const shots=storyboard({...plan,art:ref.art},6);
  assert.match(shots[0].brief,/Studio three-point lighting/);
  assert.match(shots[0].brief,/회색 중창/);assert.doesNotMatch(shots[1].brief,/99%/);
});

test('each product photo has a role, partial failures retain a full product and never turn a detail into the hero',()=>{
  const labels=['러닝화 화보','러닝 장면','소재와 구조','착화 실루엣','접지면','끈과 착용감'];
  for(const p of [1,2,3,4,8,9,10])for(let n=0;n<=6;n++){
    const photos=[...Array.from({length:p},(_,i)=>({id:'p'+i,src:'img/original.jpg',role:'original'})),
      ...labels.slice(0,n).map((alt,i)=>({id:'s'+i,src:'img/scene.jpg',role:'scene',alt}))];
    const req=normalizeDetailPageRequest({...monitorInput(),category:'detail2/sports',productName:'로드 러닝화',productCampaign:true,photos,
      facts:[],description:['가벼운 폼','카본 플레이트','고무 패치'],offer:{price:null}});
    const slots=getBrief(detailPagePlanPayload(req)).slots;
    assert.deepEqual(slots.flatMap(s=>s.refs??(s.image?[s.image]:[])).sort(),photos.map(p=>p.id).sort());
    const page=assertPage(normalizeDetailPagePlan(req,storyboardCopy(req)));
    assert.equal(page.blocks.at(-1).type,'buy');
    assert.equal(page.blocks[1].type,'glance');
    assert.equal(page.blocks[2].type,'empathy');
    assert.equal(page.blocks.at(-1).actionText,'제품 선택하기');
  }
  const req=normalizeDetailPageRequest({...monitorInput(),productCampaign:true,category:'detail2/sports',facts:[],
    photos:[{id:'p1',src:PNG},{id:'s3',src:PNG,role:'scene',alt:'소재와 구조'},{id:'p2',src:PNG,text:true}]});
  const page=assertPage(normalizeDetailPagePlan(req,storyboardCopy(req)));
  assert.equal(page.blocks[0].image,'p1');
  assert.ok(!page.images.some(p=>p.id==='p2'));
});

test('shoe measurements remain editable, unconfirmed numbers and unrequested discounts never reach output',async()=>{
  const {parseQuickInput}=await import('../src/detail-page/quick.ts');
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const {replacePictures}=await import('../src/detail-page/edit-fields.ts');
  const description='한 짝 무게 218 g\n드롭 8mm\n갑피: 통기성 메시\n중창: 탄성 폼\n사이즈: 250~290 mm\n가격 389,000원\n최대 무게 400g\n일부 50g 이상';
  const p=parseQuickInput({name:'러닝화',description,photos:[],request:''});
  assert.equal(p.facts.length,5);assert.equal(p.price,389000);
  const input={requestId:'product_rail',productName:p.name,category:'detail2/sports',productCampaign:true,sourceDescription:description,
    facts:p.facts.map((f,i)=>({...f,key:'f'+i})),offer:{price:p.price},photos:[{id:'o',src:PNG},{id:'s',src:PNG,role:'scene',alt:'러닝화 화보'}]};
  const req=normalizeDetailPageRequest(input),copy=storyboardCopy(req);
  const page=assertPage(normalizeDetailPagePlan(req,copy));
  assert.deepEqual(page.blocks.map(b=>b.id),['hero','product-highlights','empathy','product-parts','spec','buy']);
  const buy=page.blocks.at(-1);
  assert.equal(buy.actionText,'내 사이즈 선택하기');
  assert.equal(replacePictures(buy,['s'],page).image,'o');
  page.product.facts[0].value='221 g';
  const output=renderDetailPage(page,{mode:'static',readable:true});
  assert.match(output,/221 g/);assert.doesNotMatch(output,/218 g|할인|무료배송/);
  assert.match(output,/389,000/);
  const denied=normalizeDetailPageRequest({...input,sellerRequest:'구매 버튼 없이'});
  assert.equal(assertPage(normalizeDetailPagePlan(denied,storyboardCopy(denied))).blocks.at(-1).actionText,'');
  copy.blocks.hero.title=['200g의 가벼움'];
  assert.ok(normalizeDetailPagePlan(req,copy).issues.some(i=>i.code==='fact.unsupported'));
});

test('shoe height bars share a scale, respect corrections and never infer drop',async()=>{
  const {parseQuickInput}=await import('../src/detail-page/quick.ts');
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const {storyboard}=await import('../src/detail-page/storyboard.ts');
  const description='탄소 섬유 플레이트, 고무 패치 아웃솔, 가벼운 착화감\n앞꿈치 30 mm\n뒤꿈치 40 mm';
  const p=parseQuickInput({name:'CORSA 01',description,request:'',photos:[]});
  assert.equal(p.category,'sports');
  const art=storyboard({...p,productCampaign:true,evidence:description,request:'사람 없이'},6);
  assert.deepEqual(art.map(s=>s.label),['러닝화 화보','러닝 환경','소재와 구조','측면 실루엣','접지면','갑피 마감']);
  const req=normalizeDetailPageRequest({requestId:'product_chart',productName:p.name,category:'detail2/sports',productCampaign:true,
    sourceDescription:description,description:p.points,facts:p.facts.map((f,i)=>({...f,key:'f'+i})),photos:[{id:'p1',src:PNG}]});
  const copy=storyboardCopy(req), page=assertPage(normalizeDetailPagePlan(req,copy));
  const output=()=>renderDetailPage(page,{mode:'static',readable:true});
  assert.match(output(),/width:75%/);assert.doesNotMatch(output(),/드롭|10 mm/);
  page.product.facts[1].value='크기에 따라 다름';
  assert.doesNotMatch(output(),/class="pr-measure"/);
  assert.match(output(),/크기에 따라 다름/);
  copy.blocks.hero.title=['너무','긴','제목'];
  assertError(req,copy,'plan.shape');
});

function fashionReviewRequest() {
  return normalizeDetailPageRequest({requestId:'fashion_review_255',category:'detail2/fashion',productCampaign:true,
    productName:'가상의 브랜드명으로 만들어주세요', description:['첨부이미지를 참고해서 가상의 장점을 만들어주세요'],
    sellerRequest:'원본 사진 그대로 사용', reference:{points:[],facts:[]},
    photos:[...Array.from({length:10},(_,i)=>({id:'p'+(i+1),src:PNG,role:'original',text:i>=8})),
      ...['대표 장면','제품 정물','형태와 마감','사용 모습'].map((alt,i)=>({alt,id:'s'+i,src:PNG,role:'scene'}))]});
}
function reviewProvider(reply) {
  return {apiKey:'mock',fetchImpl:async(_url,init)=>({ok:true,json:async()=>({
    choices:[{message:{content:JSON.stringify(reply(JSON.parse(init.body)))}}],usage:{prompt_tokens:10,completion_tokens:5}})})};
}
test('fashion 10 + 4: preserve all clean photos, bind gallery order, wrap a long title without a second call',async()=>{
  const req=fashionReviewRequest(), copy=storyboardCopy(req);
  const payload=detailPagePlanPayload(req);
  const schema=payload.response_format.json_schema.schema.properties.blocks.properties;
  assert.equal(schema.hero.properties.title.items.maxLength,10);
  assert.ok(schema.hero.properties.brandName);
  assert.equal(schema['gallery-0'].properties.items.items.properties.photoId,undefined);
  const real=normalizeDetailPageRequest({requestId:'real_product_1',category:'detail2/fashion',productCampaign:true,
    productName:'실제 브랜드',photos:[{id:'p1',src:PNG}]});
  assert.ok(!detailPagePlanPayload(real).response_format.json_schema.schema.properties.blocks.properties.hero.properties.brandName);
  copy.blocks.hero.brandName='VELLUNE';copy.blocks.hero.itemName='오르네 위빙백';
  copy.blocks.hero.title=['아침 산책부터 저녁 약속까지'];
  assertError(req,copy,'line.long');
  let calls=0;
  const {page}=await runDetailPagePlan(req,reviewProvider(()=>{calls++;return copy;}));
  assert.equal(calls,1);
  assert.equal(page.product.brandLine,'VELLUNE');assert.equal(page.product.name,'오르네 위빙백');
  assert.equal(page.blocks[0].title.join(' '),copy.blocks.hero.title[0]);
  assert.equal(page.blocks[0].title.length,2);
  assert.equal(page.images.length,12);
  assert.deepEqual(page.blocks.filter(b=>b.type==='gallery').flatMap(b=>b.tiles.map(t=>t.image)),['p2','p3','p4','p5','p6','p7','p8']);
  assert.ok(!validatePage(page).some(i=>i.level==='error'));
});
test('fashion 10 + 4: retry only rejected section with one image, never replace a successful section',async()=>{
  const req=fashionReviewRequest(), copy=storyboardCopy(req), calls=[];
  copy.blocks.hero.brandName='VELLUNE';copy.blocks.hero.itemName='오르네 위빙백';
  copy.blocks.empathy.answer=['근거가 없는 230g'];
  const {page,costMicros}=await runDetailPagePlan(req,reviewProvider(payload=>{
    calls.push(payload);
    return calls.length===1 ? copy : {blocks:{empathy:{...copy.blocks.empathy,answer:['끈으로 핏을 조절해요']},hero:{brandName:'IGNORED'}}};
  }));
  assert.equal(calls.length,2);assert.equal(costMicros,400);
  assert.deepEqual(calls.map(p=>p.messages[1].content.filter(c=>c.type==='image_url').length),[12,1]);
  assert.deepEqual(getBrief(calls[1]).slots.map(s=>s.id),['empathy']);
  assert.deepEqual(calls[1].response_format.json_schema.schema.properties.blocks.required,['empathy']);
  assert.equal(page.product.brandLine,'VELLUNE');assert.equal(page.product.name,'오르네 위빙백');
  assert.deepEqual(page.blocks.find(b=>b.id==='empathy').answer,['끈으로 핏을 조절해요']);
});
test('repeated unverified claims and invalid names still stop before a paid result',async()=>{
  const req=fashionReviewRequest(), copy=storyboardCopy(req);
  copy.blocks.hero.brandName='NO 1';
  assertError(req,copy,'plan.shape');
  copy.blocks.hero.brandName='VELLUNE';copy.blocks.hero.itemName='오르네 위빙백';
  copy.blocks.hero.title=['가벼운 230 g','매일 신는 슈즈'];
  let calls=0;
  await assert.rejects(runDetailPagePlan(req,reviewProvider(()=>{calls++;return copy;})),
    e=>e.code==='DETAIL_PAGE_REVIEW_FAILED' && e.issues.some(i=>i.code==='fact.unit'));
  assert.equal(calls,2);
});

const bagName='가상의 해외 명품 브랜드 상품명으로 만들어주세요.';
const bagDescription='첨부 이미지를 참고해서  만들어 주세요.';
const bagInput=()=>({requestId:'reference_bag_01',category:'detail2/fashion',productCampaign:true,
  productName:bagName,sourceDescription:bagDescription,description:[bagDescription],
  photos:Array.from({length:9},(_,i)=>({id:'p'+(i+1),role:'original',src:PNG,text:i>=6}))});
test('name and benefit instructions are not catalogue values and explicit real product choices survive', async()=>{
  const {detailIntent,cleanDescription}=await import('../src/detail-page/intent.ts');
  for (const title of [bagName,'가상 브랜드명으로 지어 줘','가상의 브랜드명으로 만들어주세요','가상의 해외 명품 브랜드 상품명으로 만들어 주세요!']) {
    const intent=detailIntent(title,bagDescription);
    assert.equal(intent.suggestName,true);
    assert.equal(intent.referenceOnly,true);
  }
  assert.equal(detailIntent('브랜드에서 만든 가방','검은색 손잡이').suggestName,false);
  assert.equal(detailIntent('오르네 토트백','사진에서 장점만 작성해주세요.').referenceOnly,false);
  assert.equal(detailIntent('오르네 토트백',bagDescription).referenceOnly,true);
  assert.equal(detailIntent(bagName,bagDescription,'원본 사진 그대로 사용').referenceOnly,false);
  assert.equal(detailIntent('오르네 토트백','검은색 손잡이','원본 사진 사용 금지').referenceOnly,true);
  assert.equal(cleanDescription('검은색 손잡이\n'+bagDescription+'\n금빛 장식'),'검은색 손잡이\n금빛 장식');
});
test('reference-only preflight sends six product shots, ignores three documents and rejects a non-photo selection',async()=>{
  const req=normalizeDetailPageRequest({...bagInput(),checkOnly:true,roles:['대표 장면','형태와 마감']});
  const payload=referenceExtractPayload(req);
  assertStrict(payload.response_format.json_schema.schema);
  assert.equal(payload.messages[1].content.filter(i=>i.type==='image_url').length,6);
  assert.doesNotMatch(JSON.stringify(payload.messages[1]),/첨부 이미지|해외 명품 브랜드|p7|p8|p9/);
  const read={subject:'위빙 토트백',category:'fashion',candidates:['p1','p6','p8'],
    points:['기존 상표'],facts:[{label:'가격',value:'9000원',photoId:'p9'}],
    art:{cut0:{photoId:'p8'},cut1:{photoId:'p6'}}};
  await assert.rejects(runDetailPagePlan(req,reviewProvider(()=>read)),err=>{
    assert.equal(err.code,'AD_CHECK_DONE');
    const r=err.check.reference;
    assert.deepEqual(r.art.map(i=>i.photoId),['p1','p6']);
    assert.equal(r.category,'fashion');assert.equal(r.subject,read.subject);
    assert.deepEqual([r.points,r.facts,err.check.claims],[[],[],[]]);
    return true;
  });
  await assert.rejects(runDetailPagePlan(req,reviewProvider(()=>({...read,candidates:['p8']}))),{code:'REFERENCE_UNREADABLE'});
});
test('fictional brand and item replace both instructions and no uploaded photo enters the result or draft',async()=>{
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const {photoDraft}=await import('../src/detail-page/photo-draft.ts');
  const body=bagInput();
  assert.throws(()=>normalizeDetailPageRequest(body),/photos/);
  assert.throws(()=>normalizeDetailPageRequest({...body,photos:[...body.photos,{id:'s0',role:'scene',src:PNG}]}),/photos/);
  const made=['대표 장면','형태와 마감'].map((alt,i)=>({id:'s'+i,src:'new/studio-'+i+'.jpg',role:'scene',alt}));
  const req=normalizeDetailPageRequest({...body,photos:[...body.photos,...made],
    reference:{points:['기존 상표'],facts:[{label:'가격',value:'9000원',photoId:'p9'}]}});
  assert.deepEqual(req.photos,made);
  assert.ok(!req.reference && req.referenceOnly && req.luxury && req.suggestName);
  const brief=getBrief(detailPagePlanPayload(req));
  assert.equal(brief.productName,null);
  assert.doesNotMatch(JSON.stringify(brief),/만들어|첨부 이미지|기존 상표|9000/);
  const copy=storyboardCopy(req);
  Object.assign(copy.blocks.hero,{brandName:'VELLUNE',itemName:'오르네 위빙백'});
  const {page}=await runDetailPagePlan(req,reviewProvider(()=>copy));
  assert.ok(!validatePage(page).some(i=>i.level==='error'));
  const output=renderDetailPage(page,{mode:'static',readable:true});
  assert.match(output,/VELLUNE/);assert.match(output,/오르네 위빙백/);
  assert.doesNotMatch(output,/만들어|첨부 이미지|기존 상표|9000원|data:image\/png;base64,iVBOR/);
  assert.deepEqual(page.images.map(i=>i.src),made.map(i=>i.src));
  copy.blocks.hero.title=['첨부 이미지 참고'];
  assertError(req,copy,'copy.instruction');
  const draft=photoDraft({requestId:body.requestId,input:{category:'fashion',name:bagName,sourceDescription:bagDescription,
    photos:[...body.photos,...made],facts:[]}});
  assert.equal(draft.product.name,'상품 소개');
  assert.equal(draft.sourceDescription,'');
  assert.deepEqual(draft.images.map(p=>p.src),made.map(p=>p.src));
  assert.equal(draft.blocks[0].image,draft.images[0].id);
});

test('size guide preflight quarantines even missed screens, keeps clean art and exact country pairs', async()=>{
  const input={requestId:'coat_source_check',category:'detail2/fashion',productCampaign:true,productName:'벨트 코트',
    photos:['p1','p2','p3'].map(id=>({id,role:'original',src:PNG,text:id==='p3'}))};
  const check=normalizeDetailPageRequest({...input,checkOnly:true,roles:['대표 장면']});
  const payload=referenceExtractPayload(check);
  assertStrict(payload.response_format.json_schema.schema);
  assert.match(payload.messages[0].content,/사이즈표/);
  const guide={columns:['이탈리아','대한민국'],rows:[['38 IT','55 KR'],['40 IT','55/66 KR']]};
  const documents=[{photoId:'p2',kind:'size',guide},{photoId:'p3',kind:'screen',guide:{columns:[],rows:[]}}];
  let reference;
  await assert.rejects(runDetailPagePlan(check,reviewProvider(()=>({points:[],facts:[],art:{cut0:{photoId:'p2'}},
    documents:[...documents,{photoId:'p100',kind:'size',guide}]}))),e=>{
    assert.equal(e.code,'AD_CHECK_DONE');
    reference=e.check.reference;
    assert.equal(reference.art[0].photoId,'p1');
    assert.deepEqual(reference.documents,[documents[0],{photoId:'p3',kind:'screen'}]);
    return true;
  });
  const parsed=normalizeDetailPageRequest({...input,reference});
  assert.deepEqual(parsed.photos.filter(p=>!p.text).map(p=>p.id),['p1']);
  assert.deepEqual(parsed.reference.documents[0].guide,guide);
  const copy=detailPagePlanPayload(parsed);
  assert.equal(copy.messages[1].content.filter(p=>p.type==='image_url').length,1);
  assert.doesNotMatch(JSON.stringify(copy.messages),/55\/66 KR/);
});

test('size guides preserve complete rows only, reject UI, repeat first column on wide tables and never render the source image',async()=>{
  const {photoDocuments,withSizeGuides,validGuide}=await import('../src/detail-page/size-guide.ts');
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const {draftFromInput}=await import('../src/detail-page/draft.ts');
  const guide={columns:['사이즈','어깨 (cm)','가슴 (cm)','소매 (cm)','총장 (cm)'],rows:[['S','37','46','54','107.5'],['M','38','48','56','108.5']]};
  for(const rows of [[['M','38']], [['M','38','?','56','108']], [['S','34','<img>','54','107']], [['M','38','돋보기','56','108']], [['M','38','↑','56','108']]])
    assert.equal(validGuide({...guide,rows}),undefined);
  const docs=photoDocuments([{photoId:'p2',kind:'size',guide},{photoId:'p3',kind:'size',guide:{...guide,rows:[['XL']]} }],new Set(['p2','p3']));
  assert.equal(docs[1].kind,'unreadable');
  const p=draftFromInput({name:'코트',category:'fashion',points:['허리 벨트'],photos:[{role:'original',src:PNG},{role:'original',text:true,src:'do-not-display.png'}]},'sample1234');
  p.productCampaign=true;
  const page=withSizeGuides(p,docs);
  assert.equal(withSizeGuides(page,docs),page);
  assert.equal(page.blocks[page.blocks.findIndex(b=>b.type==='buy')-1].sizeGuide.rows[1][4],'108.5');
  for(const mode of ['live','static']){
    const html=renderDetailPage(page,{mode});
    assert.equal(html.match(/scope="row">M</g)?.length,2);
    assert.equal(html.match(/>108.5</g)?.length,1);
    assert.doesNotMatch(html,/do-not-display|preview-motion/);
  }
});

test('detail planning distinguishes provider quota from rate limits without resubmitting', async()=>{
  for(const [code,expected] of [['credit_balance_exhausted','PROVIDER_BALANCE_EXHAUSTED'],
    ['rate_limit_exceeded','PROVIDER_TEMPORARY_RATE_LIMIT'],['other','PROVIDER_429_UNCLASSIFIED']]){
    let calls=0;
    const fetchImpl=async()=>{calls++;return Response.json({error:{code}},{status:429});};
    await assert.rejects(runDetailPagePlan(normalizeDetailPageRequest(monitorInput()),{apiKey:'mock',fetchImpl}),
      e=>e.code===expected && !e.uncertain && e.costMicros===0);
    assert.equal(calls,1);
  }
});
