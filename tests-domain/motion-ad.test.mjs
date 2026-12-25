import test from 'node:test';
import assert from 'node:assert/strict';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {matchTone, normalizeProposalRequest, normalizeStillRequest, paintMotionStill, posterPrompt, proposeMotion, revisePrompt, tradeOf} from '../server/motion-ad.mjs';
import {geminiFeedVideo} from '../server/gemini-omni-video.mjs';
import {seedancePayload} from '../server/seedance-video.mjs';
import sharp from 'sharp';
import {dealLine, directionAllowed, directionFits, localProposal, motionDirections, posterFilm, priceLine, readProposal, sellingPrice} from '../src/motion-directions.ts';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const hex = n => String(n).padStart(32, '0');
const facts = {name: '소가죽 토트백', points: '부드러운 소가죽\n금색 버클\n13인치 수납', offer: '', mood: ''};
const raw = {direction: 'zoom', reason: '결이 매력', title: ['매일 드는', '소가죽'], points: [{label: '소가죽', value: '', text: ''}, {label: '13인치 수납', value: '', text: ''}],
  scenes: ['전체', '결', '버튼'], ask: {kind: 'none', question: ''}, cta: 'buy', art: {idea: 'bag', scene: '', layout: '', type: '', palette: '', film: ''}, parts: []};

test('only a selling price takes the price place, never a discount, fee or threshold', () => {
  const price = (offer, points = '') => sellingPrice({...facts, offer, points});
  for (const text of ['포장 할인 3,000원', '3,000원 할인', '3,000원 할인 쿠폰', '배송비 3,000원', '30,000원 이상 무료배송', '리뷰 쓰면 1,000원 적립', '$5 off', '신규 가입 쿠폰: 5,000원', '2,000원 추가 할인']) assert.equal(price(text), '', text);
  for (const [text, want] of [['19,900원', '19,900원'], ['정가 30,000원, 할인가 19,900원', '19,900원'], ['30% 할인 14,000원', '14,000원'], ['정가 30,000원', '30,000원'], ['포장 할인 3,000원\n한 판 18,000원', '18,000원'],
    ['2개 구매 시 29,000원', '29,000원'], ['19,900원 할인가', '19,900원'], ['was $40, now $29', '$29'], ['3만원', '3만원']]) assert.equal(price(text), want, text);
  assert.equal(price('', '무료배송\n12,000원'), '12,000원');
  const line = offer => priceLine({...facts, offer});
  assert.deepEqual(['가격 29,900원', '이번 주까지 30% 할인 13,900원', '포장 할인 3,000원', '오늘 주문하시는 모든 분께 정성껏 담아 19,900원에 드려요'].map(line), ['29,900원', '이번 주까지 30% 할인 13,900원', '', '19,900원']);
  assert.equal(dealLine({...facts, offer: '- 포장 할인 3,000원'}), '포장 할인 3,000원');
  assert.equal(dealLine({...facts, offer: '오늘만'}), '');
});

test('a proposal drops lines the owner never supplied, before anything is paid for', async () => {
  const request = normalizeProposalRequest({requestId: 'mpr' + hex(7), language: 'ko', facts, photos: [JPEG]});
  const run = async (found, broken) => {
    let written = 0;
    const fetchImpl = async (url, init) => {
      if (String(url).includes('openai')) { written++; return Response.json({usage: {prompt_tokens: 10, completion_tokens: 10}, choices: [{message: {content: JSON.stringify({...raw, hooks: [['손에 닿는', '부드러운 소가죽']], sub: '금색 버클', points: [...raw.points, {label: '금색 버클', value: '', text: ''}]})}}]}); }
      const check = String(init.body).includes('false advertising');
      if (check && broken) return new Response('no', {status: 500});
      return Response.json({usageMetadata: {promptTokenCount: 10, candidatesTokenCount: 10}, candidates: [{finishReason: 'STOP', content: {parts: [{text: JSON.stringify(check ? {false: found.map(n => ({n}))} : {best: []})}]}}]});
    };
    const result = await proposeMotion(request, {apiKey: 'a', geminiKey: 'g', fetchImpl}).catch(e => e);
    return {...result, written};
  };
  assert.deepEqual((await run([])).proposal.title, ['매일 드는', '소가죽']);
  const fixed = await run([1, 3, 6]);
  assert.deepEqual([fixed.proposal.title, fixed.proposal.hooks, fixed.proposal.sub, fixed.proposal.points.length, fixed.written], [['손에 닿는', '부드러운 소가죽'], [], '', 2, 1]);
  const none = await run([1, 2]);
  assert.deepEqual([none.code, none.written], ['MOTION_PROPOSAL_FAILED', 2]);
  assert.deepEqual((await run([], true)).proposal.title, ['매일 드는', '소가죽']);
});

test('motion directions never use figures, offers or reviews the customer did not supply', () => {
  assert.equal(motionDirections.length, 13);
  assert.equal(directionAllowed('review', facts), false);
  assert.equal(directionAllowed('offer', facts), false);
  assert.equal(directionAllowed('wipe', {...facts, name: '주름 개선 크림'}), false);
  assert.equal(directionAllowed('explode', {...facts, name: '한우 국밥'}), false);
  assert.equal(directionFits('gather', facts), false);
  assert.equal(directionFits('gather', {...facts, name: '한우 국밥'}), true);
  assert.equal(readProposal(raw, facts).direction, 'zoom');
  assert.equal(readProposal({...raw, title: ['50% 할인', '소가죽']}, facts), undefined);
  assert.equal(readProposal({...raw, direction: 'review'}, facts), undefined);
  // 근거 없는 숫자가 든 문구만 빠진다.
  assert.deepEqual(readProposal({...raw, points: [...raw.points, {label: '3년 보증', value: '', text: ''}]}, facts).points.map(p => p.label), ['소가죽', '13인치 수납']);
  // 다른 제목으로 바꾸고, 가격과 근거 없는 말은 작은 글자 자리에서 뺀다.
  const fixed = readProposal({...raw, title: ['방수되는', '소가죽'], hooks: [['회의 갈 때', '소가죽 하나면 돼요']], sub: '지금 89,000원', badge: '무료 배송'}, {...facts, offer: '89,000원'});
  assert.deepEqual([fixed.title, fixed.sub, fixed.badge], [['회의 갈 때', '소가죽 하나면 돼요'], '', '']);
  const layers = readProposal({...raw, direction: 'explode', parts: [{name: '금색 버클', text: ''}, {name: '안감', text: ''}]}, facts);
  assert.deepEqual(layers.parts.map(p => p.given), [true, false]);
  for (const name of ['소가죽 토트백', '세차장 손세차', '한우 국밥', '세무 상담', '선물 세트']) {
    const f = {...facts, name}, p = localProposal(f);
    assert.ok(directionAllowed(p.direction, f)); assert.ok(p.points.length >= 2); assert.equal(p.planned, 'local');
    assert.ok(readProposal(p, f), name);
  }
});

test('motion requests reject malformed ids, photos and missing parts', () => {
  const ok = {requestId: 'mpr' + hex(1), language: 'ko', facts, photos: [JPEG]};
  assert.equal(normalizeProposalRequest(ok).facts.name, facts.name);
  for (const bad of [{...ok, requestId: 'x'}, {...ok, photos: []}, {...ok, photos: ['https://example.com/a.jpg']}, {...ok, facts: {...facts, name: ''}}, {...ok, direction: 'spin'}])
    assert.throws(() => normalizeProposalRequest(bad));
  assert.deepEqual(normalizeStillRequest({...still, direction: 'explode', parts: ['가죽', '안감']}).parts, ['가죽', '안감']);
  assert.throws(() => normalizeStillRequest({...still, direction: 'explode', parts: ['가죽']}));
  assert.throws(() => normalizeStillRequest({...still, copy: {...copy, title: ['', '']}}));
  assert.throws(() => normalizeStillRequest({...still, copy: {...copy, points: Array(5).fill(copy.points[0])}}));
});

const copy = {eyebrow: '토트백', title: ['노트북까지 넣었는데', '소가죽이에요'], sub: '13인치 수납', points: [{label: '잠금', value: '', text: '금색 버클'}], price: '89,000원', badge: '', cta: '지금 구매하기'};
const still = {mode: 'motion-still', requestId: 'mst' + hex(1), facts, direction: 'zoom', parts: [], copy, art: {}, logo: false, photos: [JPEG]};

test('the finished ad is only delivered when every word is printed correctly', async () => {
  const png = await sharp({create: {width: 90, height: 160, channels: 3, background: '#c9a27a'}}).png().toBuffer(), request = normalizeStillRequest(still);
  // 원페이지 광고와 같은 지시문을 쓰고, 고객이 요청한 버튼만 그린다.
  const plain = posterPrompt({...request, copy: {...request.copy, cta: ''}});
  assert.match(plain, /Create ONE FINISHED premium advertising image[\s\S]*1152x2048[\s\S]*Do not add a CTA, action button[\s\S]*AUTOMATIC IMAGE ART DIRECTION[\s\S]*own brush stroke or panel: 89,000원/);
  assert.match(plain, /features form ONE horizontal row[\s\S]*not even on its rim/);
  assert.doesNotMatch(plain, /864x1536|\nbutton: /);
  assert.match(posterPrompt({...request, copy: {...request.copy, cta: '예약하기'}}), /Use only the explicitly requested CTA[\s\S]*\nbutton: 예약하기/);
  assert.deepEqual(['출장세차', '무선 청소기', '순살 갈비탕', 'spring blanket'].map(name => tradeOf({name})), ['services', 'electronics', 'food', 'other']);
  // 세로줄은 광고에 그대로 찍힌 적이 있어 지시문에 쓰지 않는다.
  assert.match(plain, /heading "잠금", then beneath it "금색 버클"/); for (const text of [plain, revisePrompt({...request, fix: '밝게'})]) assert.doesNotMatch(text, / \| /);
  assert.match(posterPrompt({...request, logo: true}), /company logo is placed there later/);
  const run = async (reads, request = normalizeStillRequest(still), people = false, flags = {}) => {
    let drawn = 0; const prompts = [];
    const fetchImpl = async (url, init) => {
      if (url.includes('/images/edits')) { prompts.push(init.body.get('prompt')); return Response.json({data: [{b64_json: png.toString('base64')}], usage: {input_tokens: 100, output_tokens: 100}}); }
      const body = JSON.parse(init.body), text = body.contents[0].parts[0].text;
      if (url.includes('nano-banana')) return Response.json({candidates: [{content: {parts: [{inlineData: {data: png.toString('base64')}}]}}], usageMetadata: {promptTokenCount: 10, candidatesTokenCount: 10}});
      const wanted = JSON.parse(/Blocks: (.*)/.exec(text)[1]), bad = reads[drawn++];
      return Response.json({candidates: [{content: {parts: [{text: JSON.stringify({blocks: wanted.map(b => ({i: b.i, box_2d: [b.i * 100, 80, b.i * 100 + 60, 700], read: b.role === 'price' && bad ? bad : b.text})), covered: false, people, changed: false, unreal: false, extra: [], problem: '', ...flags})}]}}], usageMetadata: {}});
    };
    const result = await paintMotionStill(request, {apiKey: 'a', geminiKey: 'g', fetchImpl, retryDelays: []}).catch(e => e);
    return {result, prompts};
  };
  // 직접 찍은 영상은 상품이 화면을 채워 글자가 닿기 쉽다. 글자가 맞으면 한 번에 끝내고, 오타는 여전히 다시 그린다.
  const own = normalizeStillRequest({...still, footage: true, base: JPEG}), tight = {covered: true, touching: true, changed: true};
  const filmed = await run([''], own, false, tight); assert.equal(filmed.prompts.length, 1); assert.equal(filmed.result.page.review, false);
  assert.equal((await run(['98,000원', ''], own, false, tight)).prompts.length, 2);
  assert.equal((await run(['', ''], undefined, false, tight)).result.page.review, true);
  const good = await run(['']);
  assert.equal(good.prompts.length, 1); assert.equal(good.result.page.review, false);
  assert.deepEqual(good.result.page.blocks.map(b => b.role), ['eyebrow', 'headline', 'headline', 'sub', 'benefit', 'price', 'cta']);
  assert.match(good.result.page.plate, /^data:image\/jpeg/); assert.ok(good.result.costMicros > 0);
  const repaired = await run(['98,000원', '']);
  assert.equal(repaired.prompts.length, 2); assert.match(repaired.prompts[1], /print exactly "89,000원" instead of "98,000원"/);
  // 손을 빼 달라고 했는데 끝까지 남아 있으면 돈을 받지 않는다.
  const alone = normalizeStillRequest({...still, camera: 'closer', people: 'none', wished: true, art: {idea: 'The bag alone.'}});
  assert.match(posterPrompt(alone), /believable moment: The bag alone\.\. No hand, finger, arm or person/);
  assert.equal((await run(['', ''], alone, true)).result.code, 'MOTION_POSTER_FAILED'); assert.equal((await run([''], alone)).result.page.review, false);
  const refused = await run(['98,000원', '98,000원']);
  assert.equal(refused.result.code, 'MOTION_POSTER_FAILED'); assert.ok(refused.result.costMicros > 0);
});

test('a change request redraws the current ad and nothing else', () => {
  const r = normalizeStillRequest({...still, fix: '배경을 "흰색"으로', base: JPEG});
  assert.equal(r.base, JPEG); assert.match(revisePrompt(r), /CHANGE REQUEST.*배경을 \\"흰색\\"으로/); assert.match(revisePrompt(r), /price: 89,000원/);
  assert.equal('fix' in normalizeStillRequest(still), false);
  for (const bad of [{fix: '배경'}, {base: JPEG}, {fix: '', base: JPEG}, {fix: 'x'.repeat(301), base: JPEG}, {fix: '배경', base: 'data:image/png;base64,AA=='}]) assert.throws(() => normalizeStillRequest({...still, ...bad}));
  // 카메라가 움직이는 영상은 카메라 고정 지시를 빼고, 손을 빼 달라고 했으면 다시 적는다.
  const moving = posterFilm('zoom', 'The camera pushes in.', [], 'closer', 'none');
  assert.match(moving[0], /No hand, finger or person appears/); assert.match(moving[1], /^The camera moves in this film\./); assert.doesNotMatch(moving[1], /holds the same composition/);
  assert.match(posterFilm('living', '', [])[1], /holds the same composition/);
  for (const camera of ['closer', 'hold']) assert.ok(posterFilm('zoom', 'x'.repeat(900), [], camera, 'none').every(s => s.length <= 900));
});

test('lettering for the owner footage keeps the filmed scene and never mixes with a change request', () => {
  const r = normalizeStillRequest({...still, footage: true, base: JPEG}), text = posterPrompt(r);
  assert.deepEqual([r.footage, r.base, 'fix' in r], [true, JPEG, false]);
  assert.match(text, /REAL FOOTAGE \(binding/); assert.match(text, /PRICE.*: 89,000원/); assert.doesNotMatch(text, /MOTION PREPARATION/);
  assert.doesNotMatch(posterPrompt(normalizeStillRequest(still)), /REAL FOOTAGE/);
  for (const bad of [{footage: true}, {footage: 1, base: JPEG}, {footage: true, fix: '배경', base: JPEG}]) assert.throws(() => normalizeStillRequest({...still, ...bad}));
});

test('the film order animates only the approved photograph and keeps the copy areas empty', () => {
  const shots = posterFilm('zoom', 'Light moves.\nSlowly.', [{role: 'headline', x: .1, y: .1, w: .5, h: .1}, {role: 'cta', x: .1, y: .8, w: .3, h: .05}]);
  const body = {purpose: 'feed-motion', promptMode: 'auto', seconds: 8, ratio: '9:16', music: false, voice: false, musicStyle: '', voiceStyle: '', narration: '', brief: {kind: 'product', style: 'product', title: '토트백', description: '소가죽', emphasis: ''}, shots, references: [JPEG, JPEG]};
  assert.ok(geminiFeedVideo.accepts(body));
  const {input} = geminiFeedVideo.input(seedancePayload(body, geminiFeedVideo.model)), text = input.at(-1).text;
  assert.equal(input.length, 2, 'one photograph and one direction');
  assert.match(text, /it is the first frame/); assert.match(text, /\nLight moves\. Slowly\.\nTiming:/); assert.match(text, /10-60% of the width and 10-20% of the height, and 10-40% of the width and 80-85%/);
  assert.doesNotMatch(text, /토트백|POSTER FILM|commercial/);
  // 고객이 직접 넣은 사진으로 만드는 기존 모션은 예전 지시를 그대로 쓴다.
  const own = geminiFeedVideo.input(seedancePayload({...body, shots: ['a', 'b', 'c']}, geminiFeedVideo.model)).input;
  assert.equal(own.length, 3); assert.match(own.at(-1).text, /Film only the moving scene/);
});

for (const engine of ['sqlite', 'pg']) test('motion ad: free proposals and a 5-credit ad image in ' + engine, async t => {
  let s;
  if (engine === 'pg') {
    const pool = await pgPool(); t.after(() => pool.end());
    const db = await new PostgresDatabase(pool, 'aiadcast_user_' + '7'.repeat(32)).initialize();
    s = await new CloudGenerationService().initialize({db, budgetMicros: 5_000_000, enabled: true});
  } else { s = new GenerationService({budgetMicros: 5_000_000, enabled: true}); t.after(() => s.close()); }
  await s.recordVerifiedPurchase({purchaseId: 'motion-test-purchase', credits: 40, unit: 'credit-v2'});
  const credits = async () => (await s.wallet()).credits;
  const settle = async () => { while (s.tasks.size) await Promise.all([...s.tasks]); };
  const propose = n => s.proposeMotion({requestId: 'mpr' + hex(n), language: 'ko', facts, photos: [JPEG]});
  await assert.rejects(async () => propose(1), /MOTION_AD_UNAVAILABLE/);

  let proposals = 0, broken = false;
  s.detailPagePlanner = {credits: 5, model: 'gpt-image-2', maxHoldMicros: 400_000, configured: true, normalize: normalizeStillRequest,
    plan: async () => ({page: {poster: JPEG}, issues: [], costMicros: 70_000, model: 'gpt-image-2'}),
    motion: {maxHoldMicros: 60_000, perDay: 3, normalize: normalizeProposalRequest,
      propose: async () => { proposals++; if (broken) throw Object.assign(Error('x'), {costMicros: 9_000}); return {proposal: {direction: 'zoom'}, costMicros: 15_000}; }}};
  // 관리자가 아닌 공유 지갑이 준비돼야 고객 화면에 열린다.
  s.sharedWalletReady = true;
  assert.deepEqual((await s.status()).motionAd, {available: true, stillCredits: 5});

  assert.equal((await propose(1)).proposal.direction, 'zoom');
  assert.equal((await propose(1)).proposal.direction, 'zoom');
  assert.equal(proposals, 1, 'the same proposal is not paid for twice');
  broken = true; await assert.rejects(async () => propose(2), /MOTION_PROPOSAL_FAILED/); broken = false;
  await propose(3);
  await assert.rejects(async () => propose(4), /MOTION_PROPOSAL_LIMIT/);
  assert.deepEqual(await credits(), {available: 40, reserved: 0});

  await s.planDetailPage({request: still, expectedCredits: 5});
  await settle();
  assert.deepEqual(await credits(), {available: 35, reserved: 0});
});

test('the cleaned photograph gets back the colours of the approved ad', async () => {
  const flat = (r, g, b) => sharp({create: {width: 480, height: 854, channels: 3, background: {r, g, b}}}).jpeg({quality: 95}).toBuffer();
  const out = await matchTone(await flat(40, 120, 215), await flat(130, 180, 230), 480, 854, [{x: .1, y: .1, w: .7, h: .2}]);
  const {data} = await sharp(out).raw().toBuffer({resolveWithObject: true});
  for (const [x, y] of [[5, 5], [200, 170], [470, 850], [240, 500]]) for (const [c, v] of [40, 120, 215].entries()) assert.ok(Math.abs(data[(y * 480 + x) * 3 + c] - v) < 8, `${x},${y}`);
});
test('the price banner says the price, and a sticker never repeats a benefit', () => {
  const f = {name: '출장세차', points: '예약제\n집·사무실 방문', offer: '4만원', mood: ''};
  const p = readProposal({direction: 'living', reason: 'x', second: 'none', title: ['집 앞에서', '풀코스 4만원'], hooks: [['일하고 내려왔더니', '차가 깨끗하네요'], ['주말에', '세차장 가기 싫죠']], eyebrow: '', sub: '', badge: '예약제', points: [{label: '운영', value: '', text: '예약제'}, {label: '방문', value: '', text: '집·사무실'}], parts: [], scenes: ['a', 'b', 'c'], ask: {kind: 'none', question: ''}, cta: 'book', art: {}}, f);
  assert.deepEqual(p.title, ['일하고 내려왔더니', '차가 깨끗하네요']); assert.equal(p.badge, ''); assert.ok(p.hooks.some(h => h[1] === '풀코스 4만원'));
});
