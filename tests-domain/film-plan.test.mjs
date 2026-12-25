import test from 'node:test';
import assert from 'node:assert/strict';
import {filmPlanPrompt, normalizeFilmPlan, planFilm} from '../server/film-plan.mjs';
import {asksNobody, localProposal, withFilmPlan} from '../src/motion-directions.ts';

const JPEG = 'data:image/jpeg;base64,/9j/AAAA';
const raw = {mode: 'film-plan', requestId: 'mpr' + 'a'.repeat(32), language: 'ko', facts: {name: '운동화', points: '메쉬 소재'}, wish: '손을 치우고 신발만 360도 돌려 주세요', current: {scenes: ['손이 라인을 쓰다듬어요', '질감', '전체'], film: 'A hand strokes the line.'}, onImage: false, photos: [JPEG]};
const plan = {scenes: ['신발이 크게 보여요', '옆모습이 돌아가요', '전체가 보여요'], moves: ['closer', 'turn', 'whole'], camera: 'turn', people: 'hand', note: '뒷모습 사진이 없어 앞과 옆만 보여요.', remake: true, idea: 'The shoe alone.', film: 'The camera arcs around the shoe.'};
const answers = list => { const sent = []; return {sent, fetchImpl: async (_url, init) => { sent.push(JSON.parse(init.body)); return Response.json({choices: [{message: {content: JSON.stringify(list[sent.length - 1])}, finish_reason: 'stop'}], usage: {prompt_tokens: 1000, completion_tokens: 200}}); }}; };

test('typed wishes are recognised when they ask for no hands or people', () => {
  for (const wish of ['손을 치우고 크게', '손은 빼고 신발만', '사람 없이', '손과 사람은 빼 주세요', 'No hands please']) assert.equal(asksNobody(wish), true, wish);
  for (const wish of ['손으로 들고 보여 주세요', '신발을 크게', '사람이 신고 걷는 모습']) assert.equal(asksNobody(wish), false, wish);
});

test('a typed wish becomes three scenes, keeps hands out and leaves the copy alone', async () => {
  const request = normalizeFilmPlan(raw), {sent, fetchImpl} = answers([{...plan, scenes: ['하나만']}, plan]);
  const made = await planFilm(request, {apiKey: 'k', fetchImpl});
  assert.equal(sent.length, 2); assert.ok(made.costMicros > 0);
  // 사진만 보고 다시 짤 때는 이미지를 다시 만들라고 하지 않고, 손을 빼 달라는 말은 AI가 놓쳐도 지킨다.
  assert.equal(made.proposal.people, 'none'); assert.equal(made.proposal.remake, false);
  const before = localProposal({name: '운동화', points: '메쉬 소재', offer: '', mood: ''}, 'zoom'), after = withFilmPlan(before, made.proposal);
  assert.deepEqual([after.title, after.points, after.cta], [before.title, before.points, before.cta]); assert.equal(after.camera, 'turn'); assert.equal(after.art.film, plan.film);
  assert.equal(withFilmPlan({...before, direction: 'wipe'}, made.proposal).direction, 'zoom');
  const onImage = await planFilm({...request, onImage: true}, {apiKey: 'k', ...answers([plan])});
  assert.equal(onImage.proposal.remake, true);
  assert.match(filmPlanPrompt('ko', true), /already made and paid for/);
});

test('film plan requests reject malformed input', () => {
  for (const bad of [{wish: ''}, {wish: 'x'.repeat(201)}, {photos: []}, {photos: ['https://example.com/a.jpg']}, {photos: [JPEG, JPEG], onImage: true}, {requestId: 'x'}, {current: {scenes: ['a']}}]) assert.throws(() => normalizeFilmPlan({...raw, ...bad}));
});
