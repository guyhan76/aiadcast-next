import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftCards, formatPrice, renderCards, isCardPage, moodIds, isDefaultText, videoSeconds} from '../src/detail-page/cards.ts';

const photos = [{id: 'a', src: 'data:image/png;base64,AAAA', bg: '#f2f2f0', plain: true}, {id: 'b', src: 'data:image/png;base64,BBBB'}];

test('자동 구성은 판매자가 넣은 값만 쓴다', () => {
  const p = draftCards({name: '보온 텀블러', point: '오후까지 따뜻하게', price: '29800', photos}, 'x', '2026-12-11T00:00:00Z');
  assert.deepEqual(p.cards.map(c => c.kind), ['hero', 'detail', 'buy']);
  assert.equal(p.cards[0].highlight, '오후까지 따뜻하게');
  assert.equal(p.cards[2].price, '29,800원');
  assert.equal(p.cards[2].badge, '');
  assert.ok(isCardPage(p));
  assert.equal(videoSeconds(p), 9);
  const bare = draftCards({name: '컵', photos: [photos[0]]}, 'y');
  assert.deepEqual(bare.cards.map(c => c.kind), ['hero', 'buy']);
  assert.equal(bare.cards[1].price, '');
  assert.ok(isDefaultText(bare.cards[0]));
});

test('가격 형식', () => {
  assert.equal(formatPrice('29,800원'), '29,800원');
  assert.equal(formatPrice('1000000'), '1,000,000원');
  assert.equal(formatPrice('문의'), '문의');
});

test('사진은 자르지 않고, 글자는 이스케이프되며, 분위기마다 그려진다', () => {
  const p = draftCards({name: '<b>컵</b>', photos}, 'x');
  for (const mood of moodIds) {
    const html = renderCards({...p, mood}, {mode: 'static'});
    assert.match(html, /object-fit:contain/);
    assert.doesNotMatch(html, /<b>컵/);
    assert.match(html, /&lt;b&gt;컵/);
    assert.doesNotMatch(html, /@keyframes settle\{[^}]*scale/, '사진 확대 모션이 없다');
  }
  assert.match(renderCards(p, {mode: 'video', width: 720}), /body\{zoom:2/);
});
