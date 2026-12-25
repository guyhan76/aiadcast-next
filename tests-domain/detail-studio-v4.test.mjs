import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizePlanRequest, normalizeSectionRequest, planStudio, paintSection, sectionPrompt, requiredStrings, STUDIO_TEXT_MODEL, STUDIO_PLAN_HOLD_MICROS, STUDIO_SECTION_HOLD_MICROS} from '../server/detail-studio.mjs';
import {createDetailPagePlanner} from '../server/detail-page-planner.mjs';
import {MOTION_STILL_HOLD_MICROS} from '../server/motion-ad.mjs';

const tiny = async () => 'data:image/jpeg;base64,' + (await sharp({create: {width: 8, height: 8, channels: 3, background: '#123'}}).jpeg().toBuffer()).toString('base64');
const hex = '0123456789abcdef0123456789abcdef';
const copy = {tag: 'SKIN REPAIR', headline: '피부 장벽부터\n탄탄하게', sub: '27년 연구', body: '', items: [{label: '피부 치밀도', value: '+32%', text: ''}], footnote: '8주 사용 후', cta: ''};
const section = {kind: 'stats', title: '수치', size: '1024x1536', background: '#020817', showProduct: true, refs: ['p1', 'p2'], visual: 'Bottle on glass.', layout: 'Headline top.', copy};

test('plan request requires photos and a product name unless AI naming', async () => {
  const src = await tiny();
  assert.throws(() => normalizePlanRequest({requestId: 'dsp' + hex, productName: '', photos: [{id: 'p1', src}]}));
  assert.throws(() => normalizePlanRequest({requestId: 'dsp' + hex, productName: '세럼', photos: []}));
  assert.throws(() => normalizePlanRequest({requestId: 'bad', productName: '세럼', photos: [{id: 'p1', src}]}));
  const r = normalizePlanRequest({requestId: 'dsp' + hex, nameMode: 'ai', photos: [{id: 'p1', src}], sections: 99});
  assert.equal(r.sections, 10);
  assert.equal(r.nameMode, 'ai');
});

test('section prompt carries exact copy, design system and the no-celebrity rule', async () => {
  const r = normalizeSectionRequest({requestId: 'dss' + hex, index: 2, total: 10, product: 'Serum', design: 'Navy', refs: [{id: 'p1', src: await tiny()}], section});
  const prompt = sectionPrompt(r);
  assert.match(prompt, /피부 장벽부터\\n탄탄하게/);
  assert.match(prompt, /value "\+32%"/);
  assert.match(prompt, /non-celebrity/);
  assert.match(prompt, /section 3 of 10/);
  assert.deepEqual(requiredStrings(r.section.copy), ['SKIN REPAIR', '피부 장벽부터', '탄탄하게', '27년 연구', '피부 치밀도', '+32%']);
});

test('planner keeps faces out of product references when a packshot exists', async () => {
  const src = await tiny();
  const request = normalizePlanRequest({requestId: 'dsp' + hex, productName: '세럼', sections: 4, photos: [{id: 'p1', src}, {id: 'p2', src}]});
  const plan = {analysis: {product: '', category: '', buyer: '', sellingPoints: [], photoRoles: [{id: 'p1', role: 'packshot', summary: ''}, {id: 'p2', role: 'model', summary: ''}]},
    brand: 'B', productName: '세럼', productIdentity: 'x', design: {concept: '', palette: '', typography: '', mood: '', system: ''},
    sections: [section, {...section, refs: ['p2']}, {...section, showProduct: false, refs: []}, section], facts: [{text: '+32%', source: 'suggested'}]};
  const fetchImpl = async () => ({ok: true, status: 200, json: async () => ({usage: {prompt_tokens: 1000, completion_tokens: 1000}, choices: [{message: {content: JSON.stringify(plan)}}]})});
  const out = await planStudio(request, {apiKey: 'k', fetchImpl});
  assert.deepEqual(out.page.sections[0].refs, ['p1']);
  assert.deepEqual(out.page.sections[1].refs, ['p1']);
  assert.deepEqual(out.page.sections[2].refs, []);
  assert.equal(out.costMicros, 12000);
  assert.equal(out.page.facts[0].source, 'suggested');
});

test('painter redraws once when the proofreader finds a misspelling and reports the result', async () => {
  const png = (await sharp({create: {width: 1024, height: 1536, channels: 3, background: '#000'}}).png().toBuffer()).toString('base64');
  let draws = 0, checks = 0;
  const fetchImpl = async (url, init) => {
    if (url.includes('/images/')) {
      draws++;
      if (draws === 2) assert.match(init.body.get('prompt'), /CORRECTION: .*\+32%/);
      return {ok: true, status: 200, json: async () => ({usage: {input_tokens_details: {text_tokens: 1000, image_tokens: 1000}, output_tokens: 6000}, data: [{b64_json: png}]})};
    }
    checks++;
    const found = requiredStrings(copy).map(e => ({expected: e, rendered: e, status: checks === 1 && e === '+32%' ? 'misspelled' : 'exact'}));
    return {ok: true, status: 200, json: async () => ({usage: {prompt_tokens: 100, completion_tokens: 100}, choices: [{message: {content: JSON.stringify({found, garbled: false})}}]})};
  };
  const r = normalizeSectionRequest({requestId: 'dss' + hex, refs: [{id: 'p1', src: await tiny()}], section});
  const out = await paintSection(r, {apiKey: 'k', fetchImpl});
  assert.equal(draws, 2);
  assert.equal(out.page.textCheck, 'ok');
  assert.equal(out.page.width, 1024);
  assert.match(out.page.image, /^data:image\/jpeg;base64,/);
  assert.ok(out.costMicros > 0);
});

test('the detail-page planner routes studio modes without changing its price or hold', async () => {
  const {createDetailPagePlanner} = await import('../server/detail-page-planner.mjs');
  const p = createDetailPagePlanner('k');
  assert.equal(p.credits, 5);
  assert.equal(p.normalize({mode: 'studio-plan', requestId: 'dsp' + hex, productName: '세럼', photos: [{id: 'p1', src: await tiny()}]}).mode, 'studio-plan');
  assert.equal(p.normalize({mode: 'studio-section', requestId: 'dss' + hex, section}).mode, 'studio-section');
});

test('studio plan and sections ride the existing 5-credit detail-page order: charge on delivery, refund on failure', async t => {
  const {GenerationService} = await import('../server/generation-service.mjs');
  const {createDetailPagePlanner} = await import('../server/detail-page-planner.mjs');
  const s = new GenerationService({budgetMicros: 5_000_000, enabled: true}); t.after(() => s.close());
  await s.recordVerifiedPurchase({purchaseId: 'studio-test-purchase', credits: 20, unit: 'credit-v2'});
  const settle = async () => { while (s.tasks.size) await Promise.all([...s.tasks]); };
  const src = await tiny();
  const png = (await sharp({create: {width: 1024, height: 1536, channels: 3, background: '#000'}}).png().toBuffer()).toString('base64');
  const plan = {analysis: {product: '', category: '', buyer: '', sellingPoints: [], photoRoles: []}, brand: 'B', productName: '세럼', productIdentity: 'x',
    design: {concept: '', palette: '', typography: '', mood: '', system: ''}, sections: Array(4).fill(section), facts: []};
  let failImage = false;
  const fetchImpl = async url => url.includes('/images/')
    ? (failImage ? {ok: false, status: 500, json: async () => ({})} : {ok: true, status: 200, json: async () => ({usage: {input_tokens_details: {text_tokens: 10, image_tokens: 10}, output_tokens: 10}, data: [{b64_json: png}]})})
    : {ok: true, status: 200, json: async () => ({usage: {prompt_tokens: 10, completion_tokens: 10}, choices: [{message: {content: url && JSON.stringify(plan)}}]})};
  s.detailPagePlanner = createDetailPagePlanner('k', {fetchImpl, verify: false});
  assert.equal((await s.status()).detailPagePlan.credits, 5);
  await s.planDetailPage({request: {mode: 'studio-plan', requestId: 'dsp' + hex, productName: '세럼', sections: 4, photos: [{id: 'p1', src}]}, expectedCredits: 5});
  await settle();
  const planned = await s.detailPagePlanStatus('dsp' + hex);
  assert.equal(planned.state, 'completed'); assert.equal(planned.charged, true); assert.equal(planned.page.version, 4);
  await s.planDetailPage({request: {mode: 'studio-section', requestId: 'dss' + hex, section, refs: [{id: 'p1', src}]}, expectedCredits: 5});
  await settle();
  const shot = await s.detailPagePlanStatus('dss' + hex);
  assert.equal(shot.state, 'completed'); assert.match(shot.page.image, /^data:image\/jpeg/);
  failImage = true;
  const other = 'dss' + 'f'.repeat(32);
  await s.planDetailPage({request: {mode: 'studio-section', requestId: other, section}, expectedCredits: 5});
  await settle();
  const failed = await s.detailPagePlanStatus(other);
  assert.equal(failed.state, 'failed'); assert.equal(failed.charged, false);
  assert.deepEqual((await s.wallet()).credits, {available: 10, reserved: 0});
});

test('OpenAI 429: 크레딧 소진은 한도 안내로, 일시적 한도는 자동으로 다시 시도한다', async () => {
  const {limitFailure, retryLimited} = await import('../server/detail-studio.mjs');
  const state = {costMicros: 0};
  // 실제 응답(2026-12-16): type insufficient_quota, code credit_balance_exhausted
  assert.equal(limitFailure({error: {message: 'You have no credits remaining. Add credits to continue using the API.', type: 'insufficient_quota', code: 'credit_balance_exhausted'}}, state).code, 'PROVIDER_QUOTA_EXHAUSTED');
  assert.equal(limitFailure({error: {message: 'Rate limit reached for images per minute', type: 'requests', code: 'rate_limit_exceeded'}}, state).code, 'PROVIDER_TEMPORARY_RATE_LIMIT');
  let calls = 0; const waits = [];
  const ok = await retryLimited(async () => { if (++calls < 3) throw limitFailure({error: {code: 'rate_limit_exceeded'}}, state); return 'done'; }, [5, 7], async ms => { waits.push(ms); });
  assert.equal(ok, 'done'); assert.deepEqual(waits, [5, 7]);
  calls = 0;
  await assert.rejects(retryLimited(async () => { calls++; throw limitFailure({error: {type: 'insufficient_quota'}}, state); }, [5], async () => {}), {code: 'PROVIDER_QUOTA_EXHAUSTED'});
  assert.equal(calls, 1);
});

test('a passing database error during the detail reservation is retried once and logged; a second failure is reported', async t => {
  const {GenerationService} = await import('../server/generation-service.mjs');
  const {createDetailPagePlanner} = await import('../server/detail-page-planner.mjs');
  const s = new GenerationService({budgetMicros: 5_000_000, enabled: true}); t.after(() => s.close());
  s.adminTestUnlimited = true;
  s.detailPagePlanner = createDetailPagePlanner('k', {fetchImpl: async () => new Promise(() => {}), verify: false});
  const logs = [], log = console.error; console.error = line => logs.push(String(line)); t.after(() => { console.error = log; });
  const original = s.ledger.transaction.bind(s.ledger);
  let failures = 1;
  s.ledger.transaction = fn => { if (failures > 0) { failures--; throw Error('could not serialize access'); } return original(fn); };
  const src = await tiny();
  const accepted = await s.planDetailPage({request: {mode: 'studio-section', requestId: 'dss' + 'a'.repeat(32), section, refs: [{id: 'p1', src}]}, expectedCredits: 5});
  assert.equal(accepted.state, 'running');
  assert.equal(logs.length, 1); assert.match(logs[0], /detail_page_reservation_failed.*could not serialize access/);
  failures = 2;
  assert.throws(() => s.planDetailPage({request: {mode: 'studio-section', requestId: 'dss' + 'b'.repeat(32), section}, expectedCredits: 5}), /CREDIT_RESERVATION_FAILED/);
  assert.equal(logs.length, 3);
  s.tasks.clear();
});

test('one shared reservation covers every job sent through the detail page order', () => {
  const planner = createDetailPagePlanner('test-only', {geminiKey: 'test-only'});
  assert.equal(STUDIO_TEXT_MODEL, planner.model);
  for (const hold of [STUDIO_PLAN_HOLD_MICROS, STUDIO_SECTION_HOLD_MICROS, MOTION_STILL_HOLD_MICROS]) assert.ok(planner.maxHoldMicros >= hold);
});
