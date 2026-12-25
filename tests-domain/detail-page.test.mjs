import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderDetailPage, rich, motionOf} from '../src/detail-page/render.ts';
import {validatePage, hasErrors, textUnits} from '../src/detail-page/rules.ts';

const load = name => JSON.parse(readFileSync(new URL(`../docs/detail-page/examples/${name}.json`, import.meta.url), 'utf8'));
const clone = v => structuredClone(v);

test('기준 예시 4종은 검수 오류 없이 통과한다', () => {
  for (const name of ['vomero-scene', 'vomero-photo', 'monitor-49', 'snail-cream']) {
    const issues = validatePage(load(name));
    assert.equal(hasErrors(issues), false, `${name}: ${issues.filter(i => i.level === 'error').map(i => i.message).join(' / ')}`);
  }
});

test('근거 없는 최상급·의약품 오인 표현은 오류', () => {
  const page = load('vomero-scene');
  page.blocks[0].title = ['[[최고의]] 러닝화'];
  page.blocks[1].answer = ['통증을 치료하는 신발'];
  const codes = validatePage(page).filter(i => i.code === 'banned').map(i => i.block);
  assert.deepEqual(codes.sort(), ['empathy', 'hook']);
});

test('사양에 없는 숫자는 문구에 쓸 수 없다', () => {
  const page = load('monitor-49');
  page.blocks[0].lead = ['응답속도 0.03ms로 빠르게', '차트, 게임, 작업 창을 한눈에 펼치세요.'];
  const errs = validatePage(page).filter(i => i.code === 'fact.unsupported');
  assert.equal(errs.length, 1);
  assert.match(errs[0].message, /"0.03"/);
});

test('후기가 없으면 빈 안내만 보이고, 주문 번호 없는 후기는 오류', () => {
  const page = load('vomero-scene');
  const html = renderDetailPage(page);
  assert.match(html, /실제 구매 후기가 쌓이면 이 자리에 표시됩니다/);
  const fake = clone(page);
  fake.product.reviews = [{orderId: '', rating: 5, body: '최고예요', author: '김**', date: '2026-12-10'}];
  assert.ok(validatePage(fake).some(i => i.code === 'review.unverified'));
  assert.doesNotMatch(renderDetailPage(fake), /최고예요/);
});

test('가격은 한 곳에서 바꾸면 구매 구역에 반영되고, 없으면 입력 칸', () => {
  const page = load('monitor-49');
  page.product.offer.price = 598000;
  assert.match(renderDetailPage(page), /598,000<span>원<\/span>/);
  page.product.offer.price = null;
  const html = renderDetailPage(page);
  assert.match(html, /<span class="slot">가격 입력<\/span>/);
  assert.ok(validatePage(page).some(i => i.code === 'slot.price' && i.level === 'warn'));
});

test('확인되지 않은 사실은 지어내지 않고 판매자 입력 칸으로 남긴다', () => {
  const html = renderDetailPage(load('monitor-49'));
  assert.match(html, /<th>응답 속도<\/th><td><span class="slot">판매자 입력<\/span>/);
});

test('문구의 HTML 은 글자로 출력하고 강조 표기만 바꾼다', () => {
  assert.equal(rich('<b>[[강조]]</b> **색**'), '&lt;b&gt;<span class="mark">강조</span>&lt;/b&gt; <em>색</em>');
});

test('제목 줄 길이 검사: 후킹 제목은 한 줄 10자 안팎', () => {
  assert.ok(textUnits('비가 와도,') < 10.2);
  const page = load('vomero-scene');
  page.blocks[0].title = ['비가 오는 날에도 흔들림 없이 달린다'];
  assert.ok(validatePage(page).some(i => i.code === 'line.long'));
});

test('모션 구간은 길이가 정해지고 정지 화면용 표시가 붙는다', () => {
  const page = load('vomero-scene');
  assert.deepEqual(motionOf(page.blocks.find(b => b.type === 'scenes')), {kind: 'scenes', seconds: 12});
  const html = renderDetailPage(page, {mode: 'static'});
  assert.match(html, /<body class="static">/);
  assert.match(html, /data-motion="rain" data-seconds="6"/);
});

test('디테일·각도 구역에 연출 장면을 넣으면 오류 (원본만 사용)', () => {
  const page = load('vomero-scene');
  page.blocks.find(b => b.type === 'gallery').tiles[0].image = 'rain';
  assert.ok(validatePage(page).some(i => i.code === 'image.original'));
});

test('기획 AI가 실제로 만든 페이지(모니터·화장품)는 검수를 통과하고 설득 흐름 순서를 지킨다', () => {
  for (const name of ['monitor-49.auto', 'snail-cream.auto']) {
    const issues = validatePage(load(name));
    assert.equal(hasErrors(issues), false, name);
    assert.equal(issues.filter(i => i.code.startsWith('flow.')).length, 0, `${name}: ${issues.map(i => i.message).join(' / ')}`);
  }
});

test('설득 흐름: 장점보다 문제 해결이 먼저 나오면 경고, 구매 단계가 없으면 오류', () => {
  const page = load('monitor-49');
  const swapped = clone(page);
  const [a, b] = [swapped.blocks.findIndex(x => x.type === 'stats'), swapped.blocks.findIndex(x => x.type === 'empathy')];
  [swapped.blocks[a], swapped.blocks[b]] = [swapped.blocks[b], swapped.blocks[a]];
  assert.ok(validatePage(swapped).some(i => i.code === 'flow.order' && i.level === 'warn'));
  const noBuy = clone(page);
  noBuy.blocks = noBuy.blocks.filter(x => x.type !== 'buy' && x.type !== 'outro');
  assert.ok(validatePage(noBuy).some(i => i.code === 'flow.missing' && i.level === 'error'));
});

test('상세페이지에는 구매·상담·예약 버튼을 넣지 않는다', () => {
  const page = load('monitor-49');
  page.product.offer.url = 'https://example.com/p/1';
  // 예전에 저장한 페이지에 버튼 문구가 남아 있어도 그리지 않는다.
  page.blocks.find(b => b.type === 'buy').actionText = '지금 구매하기';
  for (const mode of ['live', 'static']) assert.doesNotMatch(renderDetailPage(page, {mode}), /cta-bar|구매하기|상담하기|예약하기|<button/);
});

test('첫 화면 효과는 상품 특성에 맞춰 자동 선택되고, 모두 코드로 그린다', async () => {
  const {pickHeroMotion} = await import('../src/detail-page/motion.ts');
  assert.equal(pickHeroMotion('scene', 'sports', 'GORE-TEX 생활방수 러닝화'), 'rain');
  assert.equal(pickHeroMotion('scene', 'fashion', '롱 다운 패딩 코트'), 'snow');
  assert.equal(pickHeroMotion('scene', 'food', '뜨거운 국물 칼국수'), 'steam');
  assert.equal(pickHeroMotion('scene', 'beauty', '데일리 립 틴트'), 'sparkle');
  assert.equal(pickHeroMotion('scene', 'beauty', '보습 크림'), 'ripple');
  assert.equal(pickHeroMotion('scene', 'tech', '49인치 모니터'), 'sweep');
  assert.equal(pickHeroMotion('studio', 'tech', '비 오는 날'), 'sheen');
  const page = load('monitor-49');
  for (const m of ['rain', 'snow', 'sweep', 'sparkle', 'steam']) {
    page.blocks[0].motion = m;
    assert.match(renderDetailPage(page), new RegExp(`class="fx ${m}( edge)? mot"`));
  }
});

test('분위기 효과 26종: 모두 그려지고, 상황 키워드로 고르고, 한 페이지 2개까지만 쓴다', async () => {
  const {pickHeroMotion, pickActionFx, effectOptions} = await import('../src/detail-page/motion.ts');
  const {effectInfo, effectLayer, heroEffectIds, actionEffectIds} = await import('../src/detail-page/effects.ts');
  assert.ok(Object.keys(effectInfo).length >= 26);
  for (const id of Object.keys(effectInfo)) assert.match(effectLayer(id), new RegExp(`^<div class="fx ${id}( edge)? mot">`), id);
  const cases = [
    ['food', '레몬 탄산수 스파클링', 'bubbles'], ['food', '아이스 아메리카노 원액', 'frost'], ['food', '산지 직송 제철 과일', 'droplets'],
    ['beauty', '로즈 플로럴 바디미스트', 'petals'], ['beauty', '수분 앰플 세럼', 'ripple'], ['beauty', '버터 제형 립밤', 'glow'],
    ['fashion', '경량 바람막이 자켓', 'wind'], ['fashion', '가을 니트 단풍 컬러', 'leaves'], ['sports', '러닝 자전거 스피드 웨어', 'speed'],
    ['tech', '게이밍 RGB 키보드', 'neon'], ['tech', '스마트 무선 블루투스 이어폰', 'dataflow'], ['tech', '미러리스 카메라 렌즈', 'flare'],
    ['living', '정밀 센서 로봇 청소기', 'scan'], ['living', '소이 캔들 향초', 'motes'], ['beauty', '자외선 차단 선크림', 'sunbeam'],
  ];
  for (const [cat, text, fx] of cases) assert.equal(pickHeroMotion('scene', cat, '', text), fx, text);
  assert.equal(pickHeroMotion('scene', 'food', '수제 쿠키'), 'droplets');
  assert.equal(pickActionFx('크리스마스 특가'), 'lights');
  assert.equal(pickActionFx('화이트데이 선물'), 'hearts');
  assert.equal(pickActionFx('그랜드 오픈 기념'), 'fireworks');
  assert.equal(pickActionFx('주말 타임딜 할인'), 'confetti');
  assert.equal(pickActionFx('49인치 모니터'), null);
  const opts = effectOptions('tech', '게이밍 모니터');
  assert.equal(opts[0], 'neon');
  assert.ok(opts.every(o => heroEffectIds.includes(o)) && !opts.includes('confetti'));
  assert.ok(actionEffectIds.includes('lights') && !heroEffectIds.includes('lights'));

  const page = load('vomero-scene');
  const outro = page.blocks.find(b => b.type === 'outro');
  const buy = page.blocks.find(b => b.type === 'buy');
  outro.fx = 'lights';
  assert.deepEqual(validatePage(page).filter(i => i.level === 'error'), []);
  assert.ok(validatePage(page).some(i => i.code === 'fx.season'));
  const html = renderDetailPage(page);
  assert.match(html, /class="outro [^"]*has-fx"[\s\S]*class="fx lights mot"/);
  assert.match(renderDetailPage(page, {mode: 'static'}), /\.static \.fx,/);
  buy.fx = 'confetti';
  const codes = validatePage(page).map(i => i.code);
  assert.ok(codes.includes('fx.count') && codes.includes('fx.adjacent'));
  delete buy.fx; outro.fx = 'rain';
  assert.ok(validatePage(page).some(i => i.code === 'fx.unknown'));
});

test('과금: 기획 5크레딧 + 장면 이미지 장당 5크레딧 (4장 25, 6장 35, 8장 45)', async () => {
  const {detailPageEstimate} = await import('../src/detail-page/pricing.ts');
  assert.equal(detailPageEstimate().total, 5);
  assert.deepEqual([4, 6, 8].map(n => detailPageEstimate(n).total), [25, 35, 45]);
  assert.throws(() => detailPageEstimate(9), /INVALID_SCENE_IMAGE_COUNT/);
  assert.throws(() => detailPageEstimate(1.5), /INVALID_SCENE_IMAGE_COUNT/);
});

test('무료 초안: 판매자 입력만으로 규칙을 지키는 페이지를 세우고, 없는 사실은 빈 칸으로 남긴다', async () => {
  const {draftFromInput, wrapUnits} = await import('../src/detail-page/draft.ts');
  const page = draftFromInput({
    name: '보메로 18 고어텍스 러닝화', category: 'sports',
    points: ['GORE-TEX 생활방수로 비 오는 날에도', 'ZoomX 쿠셔닝으로 가벼운 착지', '사계절 도심 러닝'],
    photos: [{src: 'a.jpg', role: 'scene'}, {src: 'b.jpg', role: 'original'}, {src: 'c.jpg', role: 'original'}, {src: 'd.jpg', role: 'original'}],
    facts: [{label: '브랜드', value: null}], price: 144370, delivery: '당일 로켓배송', event: '크리스마스 특가',
  }, 'dp-test');
  assert.deepEqual(validatePage(page).filter(i => i.level === 'error'), []);
  // 사진 수에 맞춰 짧게: 첫 화면 다음 장점은 남은 사진과 짝지어 한 번씩, 후기 빈 칸은 넣지 않는다.
  assert.deepEqual(page.blocks.map(b => b.type), ['hero', 'features', 'spec', 'buy', 'outro']);
  assert.equal(page.blocks[0].motion, 'rain');
  assert.equal(page.blocks.at(-1).fx, 'lights');
  assert.deepEqual(page.product.reviews, []);
  assert.equal(page.product.facts[0].value, null);
  assert.ok(wrapUnits('아주 긴 상품명을 여러 줄로 나눕니다', 8, 2).every(l => textUnits(l) <= 8));
  const studio = draftFromInput({name: '머그컵', category: 'living', points: [], photos: [{src: 'a.jpg', role: 'original'}]});
  assert.equal(studio.blocks[0].variant, 'studio');
  assert.deepEqual(validatePage(studio).filter(i => i.level === 'error'), []);
});

test('저장 버전: 바뀐 내용만 새 버전으로 쌓고 20개까지 보관한다', async () => {
  const {withVersion, maxVersions} = await import('../src/detail-page/store.ts');
  const page = load('monitor-49');
  let r = withVersion(undefined, 'guest', page, '처음', '2026-12-11T00:00:00Z');
  r = withVersion(r, 'guest', page, '같은 내용', '2026-12-11T00:01:00Z');
  assert.equal(r.versions.length, 1);
  assert.equal(r.updatedAt, '2026-12-11T00:01:00Z');
  for (let i = 0; i < 25; i++) r = withVersion(r, 'guest', {...page, theme: i % 2 ? 'night-violet' : 'paper-mint', product: {...page.product, name: `모니터 ${i}`}}, `수정 ${i}`);
  assert.equal(r.versions.length, maxVersions);
  assert.equal(r.versions[0].note, '수정 24');
  assert.equal(r.name, '모니터 24');
  page.product.name = '원본 변경';
  assert.notEqual(r.versions.at(-1).page.product.name, '원본 변경');
});

// 4구간 시제품(대표 요청서 2026-12-11): 원본 사진만, 시연 4~6초, 360px 큰 글자, 확인된 값만
test('four-section prototype passes review and keeps the demo on original photos', async () => {
  const {prototypeFromInput} = await import('../src/detail-page/draft.ts');
  const {validatePage} = await import('../src/detail-page/rules.ts');
  const {renderDetailPage, motionOf} = await import('../src/detail-page/render.ts');
  const photo = 'data:image/png;base64,iVBORw0KGgo=';
  const page = prototypeFromInput({name: '원터치 진공 텀블러', category: 'living', benefit: '아침에 담으면 저녁까지 따뜻하게', featureTitle: '한 손 원터치 뚜껑', featureBody: '버튼 한 번에 열리고 닫혀요',
    photos: [{src: photo, role: 'original'}, {src: photo, role: 'original'}], facts: [{label: '용량', value: '500ml'}], price: 29000}, 'dp-proto-test');
  assert.deepEqual(page.blocks.map(b => b.type), ['hero', 'features', 'demo', 'buy']);
  assert.equal(page.typeScale, 'mobile');
  assert.deepEqual(validatePage(page).filter(i => i.level === 'error'), []);
  const demo = page.blocks[2];
  const m = motionOf(demo);
  assert.ok(m.seconds >= 4 && m.seconds <= 6);
  const html = renderDetailPage(page, {mode: 'static'});
  assert.match(html, /class="static m360"/);
  assert.match(html, /<dt>용량<\/dt><dd>500ml<\/dd>/);
  // 생성 장면 사진·과한 확대·근거 없는 숫자는 막는다
  const bad = structuredClone(page);
  bad.images[1].role = 'scene';
  bad.blocks[2].zoom = 4;
  bad.blocks[2].title = ['3초 만에 열려요'];
  const codes = validatePage(bad).filter(i => i.level === 'error').map(i => i.code);
  for (const c of ['image.original', 'demo.zoom', 'fact.unsupported']) assert.ok(codes.includes(c), c);
});

test('무료 초안: 글자 있는 사진은 참고 자료라 결과물에 넣지 않는다', async () => {
  const {quickDraft} = await import('../src/detail-page/quick.ts');
  const {renderDetailPage} = await import('../src/detail-page/render.ts');
  const page = quickDraft({name: '보습 세럼', description: '촉촉하게 마무리돼요\n끈적이지 않아요\n용량: 50ml', request: '', photos: [
    {src: 'cap-a.jpg', capture: true}, {src: 'bottle.jpg'}, {src: 'side.jpg'}, {src: 'cap-b.jpg', capture: true},
  ]}, 'p-text');
  assert.deepEqual(page.images.map(im => im.src), ['bottle.jpg', 'side.jpg']);
  assert.equal(page.images.find(im => im.id === page.blocks[0].image).src, 'bottle.jpg');
  assert.ok(!JSON.stringify(page).includes('cap-'));
  assert.deepEqual(validatePage(page).filter(i => i.level === 'error'), []);
  const onlyText = quickDraft({name: '보습 세럼', description: '촉촉해요', request: '', photos: [{src: 'cap-a.jpg', capture: true}]}, 'p-text2');
  assert.equal(onlyText.blocks[0].image, '');
  assert.deepEqual(onlyText.images, []);
  assert.deepEqual(validatePage(onlyText).filter(i => i.level === 'error'), []);
  assert.doesNotMatch(renderDetailPage(onlyText, {mode: "static"}), /class="hero-shot/);
  // 이전 시험판에 저장된 상세 이미지 구역은 건너뛴다.
  const legacy = {...page, blocks: [...page.blocks, {id: 'panel-1', type: 'panel', image: 'p1'}]};
  assert.doesNotMatch(renderDetailPage(legacy, {mode: 'static'}), /panel-1/);
});

test('AI 완성 만들기: 장면 4개, 요청은 모든 장면에, 사람 없는 장면은 얼굴을 넣지 않는다', async () => {
  const {sceneBriefs, sceneBase, fullCredits, stopScenes} = await import('../src/detail-page/full-make.ts');
  for (const c of ['beauty', 'fashion', 'sports', 'food', 'living', 'tech']) assert.equal(sceneBriefs(c, '').length, 4);
  const b = sceneBriefs('beauty', '30대 후반 한국 여성 모델, 고급스러운 느낌');
  assert.match(b[0], /요청한 모델/);
  assert.ok(b.every(x => x.includes('30대 후반 한국 여성 모델')));
  assert.ok(b.filter(x => /사람 얼굴을 넣지 않는다/.test(x)).every(x => x.includes('분위기만 참고')));
  // 사람 묘사가 없는 요청이면 업종 기본 모델을 쓴다. '대표'·'세련' 같은 낱말은 사람 묘사가 아니다.
  assert.match(sceneBriefs('beauty', '세련되고 대표 색상 강조')[0], /30대 한국인 여성 모델/);
  assert.equal(sceneBase([{capture: true}, {id: 2}, {id: 3}]).id, 2);
  assert.equal(sceneBase([{capture: true}]), undefined);
  assert.equal(fullCredits(5, 5), 25);
  assert.ok(stopScenes('NO_TEST_CREDITS') && !stopScenes('PROVIDER_FAILED'));
});
