import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizeSplitRequest, splitText} from '../server/text-split.mjs';

const id = 'mpr' + 'a'.repeat(32);
const picture = async (width, height, color) => (await sharp({create: {width, height, channels: 3, background: color}}).jpeg().toBuffer()).toString('base64');
const answer = parts => Response.json({candidates: [{finishReason: 'STOP', content: {parts}}], usageMetadata: {promptTokenCount: 100, candidatesTokenCount: 10, totalTokenCount: 110}});
const provider = (calls, body, plate) => async (url, options) => {
  const sent = JSON.parse(options.body); calls.push({url: String(url), sent});
  return sent.generationConfig.responseModalities ? answer([{inlineData: {mimeType: 'image/jpeg', data: plate}}]) : answer([{text: typeof body === 'string' ? body : JSON.stringify(body)}]);
};

test('글자 나누기 요청은 정해진 모양만 받는다', async () => {
  const image = 'data:image/jpeg;base64,' + await picture(300, 400, '#fff');
  assert.equal(normalizeSplitRequest({requestId: id, kind: 'page', image, extra: 1}).extra, undefined);
  for (const bad of [{requestId: 'x', kind: 'page', image}, {requestId: id, kind: 'other', image}, {requestId: id, kind: 'page', image: 'https://example.com/a.jpg'}, {requestId: id, kind: 'page', image: 'data:image/jpeg;base64,/9j/' + 'A'.repeat(1_900_001)}])
    assert.throws(() => normalizeSplitRequest(bad), {code: 'INVALID_MOTION_REQUEST'});
});
test('섹션 비율을 지키며 글자 자리와 글자 없는 배경을 돌려준다', async () => {
  const calls = [], image = 'data:image/jpeg;base64,' + await picture(720, 1260, '#fff');
  const lines = [{box_2d: [100, 100, 150, 900], read: ' 큰  제목 ', big: true}, {box_2d: [200, 100, 230, 900], read: '작은 글', big: false}, {box_2d: [0, 0, 0, 0], read: '없는 자리'}, {box_2d: [300, 1, 320, 90], read: ''}];
  const r = await splitText(normalizeSplitRequest({requestId: id, kind: 'page', image}), {geminiKey: 'k', fetchImpl: provider(calls, {lines}, await picture(1536, 2752, '#123456')), retryDelays: []});
  assert.deepEqual(r.proposal.blocks.map(b => [b.role, b.text]), [['headline', '큰 제목'], ['benefit', '작은 글']]);
  const meta = await sharp(Buffer.from(r.proposal.plate.split(',')[1], 'base64')).metadata();
  assert.deepEqual([meta.width, meta.height, r.proposal.width, r.proposal.height], [720, 1260, 720, 1260]);
  assert.equal(calls.find(c => c.sent.generationConfig.imageConfig).sent.generationConfig.imageConfig.aspectRatio, '9:16');
  assert.equal(r.proposal.film, undefined);
  assert.ok(r.costMicros > 0);
});
test('글자를 찾지 못하면 비용을 남기고 실패한다', async () => {
  const image = 'data:image/jpeg;base64,' + await picture(400, 400, '#fff'), plate = await picture(1024, 1024, '#fff');
  for (const body of ['not json', 'null', {lines: []}])
  {
    const calls = [];
    await assert.rejects(splitText(normalizeSplitRequest({requestId: id, kind: 'page', image}), {geminiKey: 'k', fetchImpl: provider(calls, body, plate), retryDelays: []}), e => e.code === 'TEXT_SPLIT_FAILED' && e.costMicros > 0);
    assert.equal(calls.length, 1);
  }
  const calls = [], wide = 'data:image/jpeg;base64,' + await picture(4000, 300, '#fff');
  await assert.rejects(splitText(normalizeSplitRequest({requestId: id, kind: 'page', image: wide}), {geminiKey: 'k', fetchImpl: provider(calls, {}, plate), retryDelays: []}), {code: 'TEXT_SPLIT_FAILED'});
  assert.equal(calls.length, 0);
});
