import {fileURLToPath} from 'node:url';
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

test('랑콤 사례: 기본 문구를 지어내지 않고, 상품명 규격을 떼고, 목록 줄은 목록 구역이 된다', async () => {
  const {splitName, unusedUnits, copyUnits} = await import('../src/detail-page/cards.ts');
  assert.deepEqual(splitName('랑콤 제니피끄 세럼, 50ml, 1개'), {main: '랑콤 제니피끄 세럼', spec: '50ml · 1개'});
  assert.deepEqual(splitName('스테인리스 보온 텀블러 500ml'), {main: '스테인리스 보온 텀블러', spec: '500ml'});
  assert.deepEqual(splitName('필라테스 1:1 체험'), {main: '필라테스 1:1 체험', spec: ''});
  assert.deepEqual(splitName('500ml'), {main: '500ml', spec: ''}, '이름이 규격뿐이면 그대로 둔다');
  const description = '민감성 피부 사용\n빠르게 흡수되는 고밀도 세럼 텍스처예요.\n주요 성분: 베타글루칸, 히알루론산, 감초 뿌리\n추천 상황: 세안 직후, 메이크업 전\n저자극 마일드 포뮬라';
  const {units, lists} = copyUnits(description);
  assert.deepEqual(lists.map(l => [l.kind, l.items.length]), [['grid', 3], ['scenes', 2]]);
  assert.equal(units.length, 2);
  const p = draftCards({name: '랑콤 제니피끄 세럼, 50ml, 1개', description, photos: [...photos, {id: 'c', src: 'data:image/png;base64,CCCC'}, {id: 'd', src: 'data:image/png;base64,DDDD'}]}, 'l');
  const html = renderCards(p, {mode: 'static'});
  for (const filler of ['자세히 보면', '이런 점도 좋아요', '구석구석', '새롭게 만나보세요']) assert.doesNotMatch(html, new RegExp(filler));
  assert.match(html, /<p class="spec">50ml · 1개<\/p>/);
  assert.doesNotMatch(html, /세럼, 50ml/);
  assert.match(html, /class="card k-grid[^"]*"[\s\S]*?<b>베타글루칸<\/b>/);
  assert.ok(p.cards.length <= 6);
  const empty = p.cards.filter(c => c.kind === 'detail' && !c.highlight && !c.sub);
  for (const c of empty) assert.ok(isDefaultText(c), '문구 없는 구역은 채우라고 표시한다');
  assert.deepEqual(unusedUnits(p), [], '넣은 문구는 남지 않는다');
  const dropped = {...p, cards: p.cards.filter(c => c.id !== 'hero')};
  assert.equal(unusedUnits(dropped)[0].highlight, '민감성 피부 사용');
  assert.ok(isCardPage(p));
});

test('캡처 판별: 글자 줄이 많으면 캡처, 매끈한 사진은 아니다', async () => {
  const {captureScore} = await import('../src/detail-page/capture-check.ts');
  const w = 240, h = 300;
  const smooth = Array.from({length: w * h}, (_, i) => Math.round((i % w) / w * 200));
  assert.equal(captureScore(smooth, w, h).capture, false);
  // 줄무늬 글자 흉내: 세 줄 중 한 줄마다 4px 간격 흑백 반복
  const text = Array.from({length: w * h}, (_, i) => (Math.floor(i / w) % 3 === 0 && (i % w) % 4 < 2 ? 20 : 235));
  assert.equal(captureScore(text, w, h).capture, true);
});

test('캡처 판별: 실제 사진(자갈길 포함)은 통과, 글자 광고 이미지는 캡처', async () => {
  const {captureScore, grayThumb} = await import('../src/detail-page/capture-check.ts');
  const {default: sharp} = await import('sharp');
  const judge = async file => {
    const {data, info} = await sharp(fileURLToPath(new URL(file, import.meta.url))).ensureAlpha().raw().toBuffer({resolveWithObject: true});
    const t = grayThumb(data, info.width, info.height);
    return captureScore(t.gray, t.w, t.h).capture;
  };
  for (const f of ['../server/motion-photos/run.jpg', '../server/motion-photos/carry.jpg', '../tests/fixtures/detail-page/tumbler-front.png', '../src/assets/home-lipstick-palette.jpg', '../src/assets/showcase-insurance.webp', '../src/assets/showcase-hotel.webp']) assert.equal(await judge(f), false, f);
  // 제목 몇 줄만 있는 광고도 글자 있는 사진이다(자르면 글자가 잘린다).
  for (const f of ['../src/assets/home-advert-red-crab.webp', '../src/assets/home-advert-boracay.webp', '../src/assets/home-advert-office-chair.webp', '../src/assets/home-advert-curved-monitor.webp']) assert.equal(await judge(f), true, f);
});

test('이전 갤러리의 표는 구매 화면과 사진 교체 목록에서도 빼고 입력 원본과 저장 버전은 보존',async()=>{
  const {separateTables}=await import('../src/detail-page/saved-tables.ts');
  const {hasTableRows}=await import('../src/detail-page/capture-check.ts');
  const {renderDetailPage}=await import('../src/detail-page/render.ts');
  const w=240,h=300,gray=new Uint8Array(w*h).fill(255);
  for(let y=10;y<260;y+=24)for(let i=0;i<4;i++)for(const x of [70,140])gray.fill(143,(y+i)*w+x,(y+i)*w+x+12);
  assert.equal(hasTableRows(gray,w,h),true);
  const page={theme:'ivory-gold',productCampaign:true,product:{name:'벨트 코트',category:'fashion',facts:[],offer:{policies:[]}},
    images:['back','collar','screen'].map(id=>({id,alt:id,role:'original',src:id+'.jpg'})),blocks:[
      {id:'gallery-0',type:'gallery',tiles:['back','collar','screen'].map(image=>({image,title:image}))},
      {id:'buy',type:'buy',image:'screen',title:['선택하기']}]};
  const safe=separateTables(page,new Set(['screen']));
  assert.equal(page.blocks[0].tiles.length,3);
  assert.equal(safe.blocks[0].tiles.length,2);
  assert.equal(safe.images.length,2);
  assert.equal(safe.input.photos[2].capture,true);
  assert.equal(safe.input.photos[2].src,'screen.jpg');
  assert.doesNotMatch(renderDetailPage(safe,{mode:'static'}),/screen\.jpg/);
});
