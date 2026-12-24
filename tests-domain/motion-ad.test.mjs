import test from 'node:test';
import assert from 'node:assert/strict';
import {GenerationService} from '../server/generation-service.mjs';
import {CloudGenerationService} from '../server/cloud/beta.mjs';
import {PostgresDatabase} from '../server/cloud/postgres.mjs';
import {normalizeProposalRequest, normalizeStillRequest} from '../server/motion-ad.mjs';
import {directionAllowed, directionFits, localProposal, motionDirections, readProposal} from '../src/motion-directions.ts';
import {pgPool} from './helpers/recommendation-pg-pool.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const hex = n => String(n).padStart(32, '0');
const facts = {name: '소가죽 토트백', points: '부드러운 소가죽\n금색 버클\n13인치 수납', offer: '', mood: ''};
const raw = {direction: 'zoom', reason: '결이 매력', title: ['매일 드는', '소가죽'], points: [{label: '소가죽', value: '', text: ''}, {label: '13인치 수납', value: '', text: ''}],
  scenes: ['전체', '결', '버튼'], ask: {kind: 'none', question: ''}, cta: 'buy', theme: {dark: true, accent: '#ffd84a'}, still: 'bag', parts: []};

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
  const still = {mode: 'motion-still', requestId: 'mst' + hex(1), facts, direction: 'explode', parts: ['가죽', '안감'], points: [], dark: true, brief: '', photos: [JPEG]};
  assert.deepEqual(normalizeStillRequest(still).parts, ['가죽', '안감']);
  assert.throws(() => normalizeStillRequest({...still, parts: ['가죽']}));
});

for (const engine of ['sqlite', 'pg']) test('motion ad: free proposals, 5-credit still, 16-credit video charged once in ' + engine, async t => {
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
    plan: async () => ({page: {images: [JPEG]}, issues: [], costMicros: 70_000, model: 'gpt-image-2'}),
    motion: {maxHoldMicros: 60_000, perDay: 3, normalize: normalizeProposalRequest,
      propose: async () => { proposals++; if (broken) throw Object.assign(Error('x'), {costMicros: 9_000}); return {proposal: {direction: 'zoom'}, costMicros: 15_000}; }}};
  // 관리자가 아닌 공유 지갑이 준비돼야 고객 화면에 열린다.
  s.sharedWalletReady = true;
  assert.deepEqual((await s.status()).motionAd, {available: true, stillCredits: 5, videoCredits: 16});

  assert.equal((await propose(1)).proposal.direction, 'zoom');
  assert.equal((await propose(1)).proposal.direction, 'zoom');
  assert.equal(proposals, 1, 'the same proposal is not paid for twice');
  broken = true; await assert.rejects(async () => propose(2), /MOTION_PROPOSAL_FAILED/); broken = false;
  await propose(3);
  await assert.rejects(async () => propose(4), /MOTION_PROPOSAL_LIMIT/);
  assert.deepEqual(await credits(), {available: 40, reserved: 0});

  const stillId = 'mst' + hex(1), video = n => ({requestId: 'mvd' + hex(n), stillId, expectedCredits: 16});
  await s.planDetailPage({request: {mode: 'motion-still', requestId: stillId, facts, direction: 'zoom', parts: [], points: ['소가죽'], dark: true, brief: '', photos: [JPEG]}, expectedCredits: 5});
  await settle();
  assert.deepEqual(await credits(), {available: 35, reserved: 0});

  await assert.rejects(async () => s.orderMotionVideo({...video(1), expectedCredits: 15}), /VIDEO_PRICE_CHANGED/);
  await assert.rejects(async () => s.orderMotionVideo({...video(1), stillId: 'mst' + hex(9)}), /NOT_FOUND/);
  assert.equal((await s.orderMotionVideo(video(1))).state, 'reserved');
  assert.equal((await s.orderMotionVideo(video(1))).state, 'reserved');
  assert.deepEqual(await credits(), {available: 19, reserved: 16});
  assert.equal((await s.finishMotionVideo('mvd' + hex(1), 'cancel')).state, 'released');
  assert.deepEqual(await credits(), {available: 35, reserved: 0});
  assert.equal((await s.finishMotionVideo('mvd' + hex(1), 'complete')).state, 'released', 'a cancelled order is never charged');

  await s.orderMotionVideo(video(2));
  for (let i = 0; i < 2; i++) assert.equal((await s.finishMotionVideo('mvd' + hex(2), 'complete')).charged, true);
  assert.deepEqual(await credits(), {available: 19, reserved: 0});
  assert.equal((await s.finishMotionVideo('mvd' + hex(2), 'cancel')).state, 'completed');
  await s.orderMotionVideo(video(3)); await s.finishMotionVideo('mvd' + hex(3), 'complete');
  await assert.rejects(async () => s.orderMotionVideo(video(4)), /NO_TEST_CREDITS/);
  assert.deepEqual(await credits(), {available: 3, reserved: 0});
});
