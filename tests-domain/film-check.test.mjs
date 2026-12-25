import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFilm} from '../server/film-check.mjs';
import {geminiFeedVideo} from '../server/gemini-omni-video.mjs';

const box = (type, body) => { const b = Buffer.alloc(8 + body.length); b.writeUInt32BE(b.length); b.write(type, 4); body.copy(b, 8); return b; };
const movie = name => { const head = Buffer.alloc(100); head.writeUInt32BE(1000, 12); head.writeUInt32BE(8000, 16); return Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('moov', box('mvhd', head)), box('free', Buffer.from(name))]); };
const usage = {total_output_tokens: 46000, total_input_tokens: 1000}, film = 46000 * 12 + 1500, look = 1000 * 1.5 + 100 * 7.5;

/** answers: 검사 결과를 차례로, 'down'이면 검사 서버 장애. */
function world(t, answers, {failSecond = false, refuse = false} = {}) {
  const calls = {orders: [], checks: 0};
  let saved = 'omni-feed:' + JSON.stringify({id: 'first', ratio: '9:16'});
  t.mock.method(globalThis, 'fetch', async (raw, options) => {
    const url = String(raw);
    if (url.includes(':generateContent')) {
      const answer = answers[calls.checks++];
      if (answer === 'down') return Response.json({}, {status: 500});
      assert.ok(JSON.parse(options.body).contents[0].parts.some(p => p.inlineData?.mimeType === 'video/mp4'));
      return Response.json({candidates: [{content: {parts: [{text: JSON.stringify({faults: answer ? [{kind: 'body', what: 'the hand melts'}] : [], severity: answer})}]}}], usageMetadata: {promptTokenCount: 1000, candidatesTokenCount: 100}});
    }
    if (options?.method === 'POST') { if (refuse) return Response.json({}, {status: 429}); calls.orders.push(JSON.parse(options.body)); return Response.json({id: 'second'}); }
    const id = url.split('/').at(-1);
    if (id === 'second' && failSecond) return Response.json({status: 'failed'});
    return Response.json({status: 'completed', usage, steps: [{type: 'user_input', content: [{type: 'image', mime_type: 'image/jpeg', data: 'AAAA'}, {type: 'text', text: 'Film the soup.'}]},
      {type: 'model_output', content: [{type: 'video', mime_type: 'video/mp4', data: movie(id).toString('base64')}]}]});
  });
  const replace = (before, next) => { if (saved !== before) return undefined; saved = next; return {id: 'job'}; };
  return {calls, poll: download => geminiFeedVideo.poll('key', saved, download, replace), read: () => saved, set: v => { saved = v; }, replace};
}

test('a clean film is delivered at once and later polls neither check nor cost again', async t => {
  const w = world(t, [0]);
  assert.deepEqual(await w.poll(false), {state: 'ready', actualMicros: film + look, artifactId: 'gemini-first'});
  const again = await w.poll(true);
  assert.equal(again.actualMicros, film + look); assert.deepEqual(again.file, movie('first'));
  assert.equal(w.calls.checks, 1); assert.equal(w.calls.orders.length, 0);
});
test('a clearly broken film is shot once more with the fault named, and the good retake is sent', async t => {
  const w = world(t, [2, 0]);
  assert.equal((await w.poll()).state, 'running');
  assert.equal(w.calls.orders.length, 1);
  assert.match(w.calls.orders[0].input.at(-1).text, /^Film the soup\.[\s\S]*the hand melts/); assert.equal(w.calls.orders[0].input[0].data, 'AAAA');
  assert.equal(w.calls.orders[0].response_format.aspect_ratio, '9:16');
  const done = await w.poll(true);
  assert.deepEqual(done.file, movie('second')); assert.equal(done.actualMicros, 2 * (film + look));
});
test('never a third take, and a clearly broken film is never sent or charged', async t => {
  await t.test('both flawed', async t => { const w = world(t, [2, 2]); await w.poll(); const bad = {state: 'failed', actualMicros: 2 * (film + look)}; assert.deepEqual(await w.poll(true), bad); assert.deepEqual(await w.poll(true), bad); assert.equal(w.calls.orders.length, 1); });
  await t.test('small flaw in the retake', async t => { const w = world(t, [2, 1]); await w.poll(); assert.deepEqual((await w.poll(true)).file, movie('second')); });
  await t.test('second fails', async t => { const w = world(t, [2], {failSecond: true}); await w.poll(); assert.deepEqual(await w.poll(true), {state: 'failed', actualMicros: film + look}); });
  await t.test('order refused', async t => { const w = world(t, [2], {refuse: true}); assert.deepEqual(await w.poll(true), {state: 'failed', actualMicros: film + look}); });
  await t.test('check unavailable', async t => { const w = world(t, ['down']); assert.deepEqual((await w.poll(true)).file, movie('first')); });
});
test('polls at the same moment order one retake, and an interrupted check still delivers', async t => {
  const w = world(t, [2, 0]);
  assert.deepEqual((await Promise.all([w.poll(), w.poll()])).map(r => r.state), ['running', 'running']);
  assert.equal(w.calls.orders.length, 1); assert.equal(w.calls.checks, 1);
  w.set('omni-feed:' + JSON.stringify({id: 'first', cost: 5, claimed: Date.now()}));
  assert.equal((await w.poll()).state, 'running');
  w.set('omni-feed:' + JSON.stringify({id: 'first', cost: 5, claimed: Date.now() - 200000}));
  const r = await w.poll(true); assert.deepEqual(r.file, movie('first')); assert.equal(r.actualMicros, 5);
  // 다시 주문하던 중에 멈췄으면 결함이 확인된 영상이므로 보내지 않는다.
  w.set('omni-feed:' + JSON.stringify({id: 'first', cost: 5, claimed: Date.now() - 200000, retaking: true}));
  assert.deepEqual(await w.poll(true), {state: 'failed', actualMicros: 800005});
});
test('films ordered before the check existed keep their id, cost and record', async t => {
  const w = world(t, []); w.set('omni-feed:first');
  assert.deepEqual(await w.poll(), {state: 'ready', actualMicros: film}); assert.equal(w.read(), 'omni-feed:first'); assert.equal(w.calls.checks, 0);
});

test('a second blurred copy of the product is always a clear flaw, even when the checker rates it as small', async () => {
  const look = kind => checkFilm({film: Buffer.from('film'), pictures: ['AAAA'], plan: 'x'}, {geminiKey: 'k', fetchImpl: async () => Response.json({candidates: [{content: {parts: [{text: JSON.stringify({faults: [{kind, second: 3, what: 'blurred stripes at the bottom'}], severity: 1})}]}}], usageMetadata: {}})});
  assert.equal((await look('echo')).severity, 2); assert.equal((await look('product')).severity, 1);
});
