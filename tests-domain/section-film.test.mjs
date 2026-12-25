import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSectionFilm, planSectionFilm} from '../server/section-film.mjs';
import {filmShots} from '../src/motion-recipes.ts';
import {validVideoShots} from '../src/video-prompt.ts';

const jpeg = 'data:image/jpeg;base64,/9j/AAAA', raw = {mode: 'section-film', requestId: 'mpr' + '0'.repeat(32), language: 'ko', product: '헤어 드라이어', headline: '젖은 머리도 금방', image: jpeg, photos: [jpeg]};
const reply = value => async () => Response.json({candidates: [{content: {parts: [{text: JSON.stringify(value)}]}}], usageMetadata: {promptTokenCount: 1000, candidatesTokenCount: 100}});

test('a section film request takes only bounded pictures and text', () => {
  assert.equal(normalizeSectionFilm(raw).product, '헤어 드라이어');
  for (const bad of [{requestId: 'x'}, {image: 'https://example.com/a.jpg'}, {photos: [jpeg, jpeg, jpeg]}, {product: 'a'.repeat(121)}, {headline: 3}]) assert.throws(() => normalizeSectionFilm({...raw, ...bad}), /INVALID_MOTION_REQUEST/);
});
test('the planned scene becomes a valid film order that keeps every safety rule', async () => {
  const long = 'word '.repeat(300), request = normalizeSectionFilm(raw);
  const {proposal, costMicros} = await planSectionFilm(request, {geminiKey: 'k', fetchImpl: reply({suitable: true, film: long, still: long, end: long, summary: '바람에 머리카락이 날려요'})});
  assert.ok(costMicros > 0);
  const shots = filmShots(proposal, 'extra');
  assert.ok(validVideoShots(shots)); assert.match(shots[0], /all four edges/); assert.match(shots[1], /rigid/); assert.match(shots[1], /Add no text\.$/);
  assert.equal((await planSectionFilm(request, {geminiKey: 'k', fetchImpl: reply({suitable: false, film: 'x', summary: '표'})})).proposal.suitable, false);
  await assert.rejects(planSectionFilm(request, {geminiKey: 'k', fetchImpl: reply({}), retryDelays: []}), /SECTION_FILM_FAILED/);
});
