import test from 'node:test';
import assert from 'node:assert/strict';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {DetailPagePlanFailure, normalizeDetailPageRequest, runDetailPagePlan, detailPageUsageMicros, DETAIL_PAGE_PLAN_CREDITS} from '../server/detail-page-planner.mjs';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

// 상세페이지 AI 기획 과금: 5크레딧 예약 → 검수 통과 결과 전달 시 확정, 실패하면 환불. 같은 요청은 한 번만.
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const request = id => ({requestId: id, productName: '세라믹 머그컵', category: 'living', photos: [{id: 'cup', src: JPEG, role: 'original'}]});
const fakePage = req => ({version: 1, projectId: req.requestId, theme: 'paper-mint', product: {id: req.requestId, name: req.productName, category: req.category, facts: [], offer: {price: null, delivery: null, policies: []}, reviews: []}, images: [], blocks: []});
function planner(outcome) {
  const calls = [];
  return {calls, credits: DETAIL_PAGE_PLAN_CREDITS, model: 'gpt-6.2-sol', maxHoldMicros: 680_000, configured: true, normalize: normalizeDetailPageRequest,
    plan: async req => { calls.push(req.requestId); await new Promise(r => setTimeout(r, 5)); return outcome(req); }};
}
const settle = async s => { while (s.tasks.size) await Promise.all([...s.tasks]); };

for (const engine of ['sqlite', 'pg']) test('detail page plan charges 5 credits only on delivery and refunds failures in ' + engine, async t => {
  let s;
  if (engine === 'pg') {
    const pool = await pgPool(); t.after(() => pool.end());
    const db = await new PostgresDatabase(pool, 'aiadcast_user_' + '8'.repeat(32)).initialize();
    s = await new CloudGenerationService().initialize({db, budgetMicros: 5_000_000, enabled: true});
  } else { s = new GenerationService({budgetMicros: 5_000_000, enabled: true}); t.after(() => s.close()); }
  await s.recordVerifiedPurchase({purchaseId: 'detail-page-test-purchase', credits: 12, unit: 'credit-v2'});
  const credits = async () => (await s.wallet()).credits;

  await assert.rejects(async () => s.planDetailPage({request: request('dp-unavailable-1'), expectedCredits: 5}), /DETAIL_PAGE_UNAVAILABLE/);
  let ok = planner(req => ({page: fakePage(req), issues: [], costMicros: 120_000, model: 'gpt-6.2-sol'}));
  s.detailPagePlanner = ok;
  assert.equal((await s.status()).detailPagePlan.credits, 5);
  await assert.rejects(async () => s.planDetailPage({request: request('dp-price-0001'), expectedCredits: 4}), /DETAIL_PAGE_PRICE_CHANGED/);
  await assert.rejects(async () => s.planDetailPage({request: {...request('dp-bad-00001'), category: 'cars'}, expectedCredits: 5}), /INVALID_DETAIL_PAGE_REQUEST/);

  const first = await s.planDetailPage({request: request('dp-success-01'), expectedCredits: 5});
  assert.equal(first.state, 'running');
  assert.deepEqual(await credits(), {available: 7, reserved: 5});
  await settle(s);
  const done = await s.detailPagePlanStatus('dp-success-01');
  assert.equal(done.state, 'completed'); assert.equal(done.charged, true); assert.equal(done.page.product.name, '세라믹 머그컵');
  assert.deepEqual(await credits(), {available: 7, reserved: 0});
  // 같은 요청을 다시 보내도 다시 기획하거나 다시 차감하지 않는다
  assert.equal((await s.planDetailPage({request: request('dp-success-01'), expectedCredits: 5})).state, 'completed');
  assert.deepEqual(ok.calls, ['dp-success-01']);
  await assert.rejects(async () => s.planDetailPage({request: {...request('dp-success-01'), productName: '다른 상품'}, expectedCredits: 5}), /IDEMPOTENCY_CONFLICT/);

  s.detailPagePlanner = planner(() => { throw new DetailPagePlanFailure('DETAIL_PAGE_REVIEW_FAILED', {costMicros: 90_000}); });
  await s.planDetailPage({request: request('dp-failure-01'), expectedCredits: 5});
  await settle(s);
  const failed = await s.detailPagePlanStatus('dp-failure-01');
  assert.equal(failed.state, 'failed'); assert.equal(failed.error, 'DETAIL_PAGE_REVIEW_FAILED'); assert.equal(failed.charged, false);
  assert.deepEqual(await credits(), {available: 7, reserved: 0});

  // 광고 표현: 동의 없이 금지 표현이 있으면 요청을 받지 않고, 점검만은 차감 없이 결과를 돌려준다.
  await assert.rejects(async () => s.planDetailPage({request: {...request('dp-claims-001'), productName: '최고의 머그컵'}, expectedCredits: 5}), /AD_CLAIMS_NEED_CONSENT/);
  s.detailPagePlanner = planner(() => { throw new DetailPagePlanFailure('AD_CHECK_DONE', {costMicros: 30_000, check: {claims: [{where: '상품명', phrase: '최고의', why: '근거 없는 최상급'}], reference: null}}); });
  await s.planDetailPage({request: {...request('dp-check-0001'), productName: '최고의 머그컵', checkOnly: true}, expectedCredits: 5});
  await settle(s);
  const checked = await s.detailPagePlanStatus('dp-check-0001');
  assert.equal(checked.error, 'AD_CHECK_DONE'); assert.equal(checked.charged, false); assert.equal(checked.check.claims[0].phrase, '최고의');
  assert.deepEqual(await credits(), {available: 7, reserved: 0});

  s.detailPagePlanner = planner(() => { throw new DetailPagePlanFailure('PROVIDER_UNCERTAIN', {uncertain: true}); });
  await s.planDetailPage({request: request('dp-uncertain1'), expectedCredits: 5});
  await settle(s);
  assert.equal((await s.detailPagePlanStatus('dp-uncertain1')).state, 'failed');
  assert.deepEqual(await credits(), {available: 7, reserved: 0});

  s.detailPagePlanner = ok;
  await s.planDetailPage({request: request('dp-second-001'), expectedCredits: 5}); await settle(s);
  assert.deepEqual(await credits(), {available: 2, reserved: 0});
  await assert.rejects(async () => s.planDetailPage({request: request('dp-no-credit1'), expectedCredits: 5}), /NO_TEST_CREDITS/);
  await assert.rejects(async () => s.detailPagePlanStatus('dp-missing-01'), /NOT_FOUND/);
});

test('admin test accounts plan without spending credits', async t => {
  const s = new GenerationService({budgetMicros: 5_000_000, enabled: true}); t.after(() => s.close());
  s.adminTestUnlimited = true;
  s.detailPagePlanner = planner(req => ({page: fakePage(req), issues: [], costMicros: 1, model: 'gpt-6.2-sol'}));
  await s.planDetailPage({request: request('dp-admin-0001'), expectedCredits: 5}); await settle(s);
  const r = s.detailPagePlanStatus('dp-admin-0001');
  assert.equal(r.state, 'completed'); assert.equal(r.charged, false);
});

test('planner runner reports usage cost, repairs once and never returns an unreviewed page', async t => {
  const req = normalizeDetailPageRequest(request('dp-runner-001'));
  assert.equal(detailPageUsageMicros({prompt_tokens: 10_000, completion_tokens: 2_000}), 40_000);
  await assert.rejects(runDetailPagePlan(req, {}), e => e.code === 'PROVIDER_NOT_CONFIGURED');
  let calls = 0;
  const fetchImpl = async () => { calls++; return Response.json({choices: [{message: {content: '{"blocks":{}}'}}], usage: {prompt_tokens: 1000, completion_tokens: 100}}); };
  await assert.rejects(runDetailPagePlan(req, {apiKey: 'test-only', fetchImpl}), e => e.code === 'DETAIL_PAGE_REVIEW_FAILED' && e.costMicros === 6_000);
  assert.equal(calls, 2);
  await assert.rejects(runDetailPagePlan(req, {apiKey: 'test-only', fetchImpl: async () => { throw Error('network'); }}), e => e.code === 'PROVIDER_UNCERTAIN' && e.uncertain);
  await assert.rejects(runDetailPagePlan(req, {apiKey: 'test-only', fetchImpl: async () => new Response('{}', {status: 500})}), e => e.code === 'PROVIDER_FAILED' && !e.uncertain);
});
