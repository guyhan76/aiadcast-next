import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftCards, formatPrice, renderCards, isCardPage, moodIds, isDefaultText, videoSeconds} from '../src/detail-page/cards.ts';

const photos = [{id: 'a', src: 'data:image/png;base64,AAAA', bg: '#f2f2f0', plain: true}, {id: 'b', src: 'data:image/png;base64,BBBB'}];

test('자동 구성은 판매자가 넣은 값만 쓴다', () => {
  const p = draftCards({name: '보온 텀블러', description: '오후까지 따뜻하게\n이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요.\n한 손으로 딸깍\n가격은 29800원이에요.', request: '고급스럽게', photos}, 'x', '2026-12-11T00:00:00Z');
  assert.deepEqual(p.cards.map(c => c.kind), ['hero', 'detail', 'buy']);
  assert.equal(p.cards[0].highlight, '오후까지 따뜻하게');
  assert.equal(p.cards[0].sub, '이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요');
  assert.equal(p.cards[1].highlight, '한 손으로 딸깍');
  assert.equal(p.cards[2].price, '29,800원');
  assert.equal(p.cards[2].badge, '', '적지 않은 혜택은 넣지 않는다');
  assert.equal(p.mood, 'premium');
  assert.equal(draftCards({name: 'x', request: '무료배송, 당일 발송', photos}, 'z').cards.at(-1).badge, '무료배송 · 오늘 출발');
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
