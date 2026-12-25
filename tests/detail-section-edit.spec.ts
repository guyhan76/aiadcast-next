import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {mockSession, protectedScreen} from './helpers/authenticated-session';

// 완성된 섹션의 글자를 다시 만들지 않고 직접 고친다: 한 번 나누기(무료) → 옮기기·바꾸기·숨기기 → 이미지 교체, 이전 버전 보관.
const file = (n: string) => new URL('./fixtures/section-split/' + n, import.meta.url), uri = (n: string) => 'data:image/jpeg;base64,' + readFileSync(file(n)).toString('base64');
const blocks = JSON.parse(readFileSync(file('blocks.json'), 'utf8'));
const copy = {tag: '', headline: '선명하고 역동적인 사운드', sub: '', body: '', items: [], footnote: '', cta: ''};
const section = (title: string) => ({kind: 'feature', title, size: '1024x1536', background: '#fff', showProduct: true, refs: ['p1'], visual: 'v', layout: 'l', copy});
const plan = {version: 4, brand: 'SOUND', productName: '유선 이어폰', productIdentity: 'earphones', price: '', design: {concept: 'c', palette: 'p', typography: 't', mood: 'm', system: 's'}, sections: [section('사운드'), section('구성')], facts: []};

test('상세페이지 섹션의 글자를 크레딧 없이 직접 고친다', async ({page}) => {
  const orders: {mode: string; requestId: string}[] = [], splits: Record<string, unknown>[] = [];
  let refuse = true;
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-section-edit'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  await page.route('**/api/status', r => r.fulfill({json: {generation: {enabled: true}, wallet: {available: 0, reserved: 0, credits: {available: 100, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}, motionAd: {available: true, stillCredits: 5}}}));
  await page.route('**/api/detail-pages/plans', r => { orders.push(r.request().postDataJSON().request); return r.fulfill({status: 202, json: {requestId: orders.at(-1)!.requestId, state: 'running'}}); });
  await page.route('**/api/detail-pages/plans/*', r => {
    const id = r.request().url().split('/').at(-1)!, o = orders.find(x => x.requestId === id)!;
    return r.fulfill({json: {requestId: id, state: 'completed', charged: true, credits: 5, page: o.mode === 'studio-plan' ? plan : {image: uri('section.jpg'), width: 720, height: 1080, textCheck: 'ok', problems: []}}});
  });
  await page.route('**/api/motion-ads/proposals', r => {
    splits.push(r.request().postDataJSON());
    if (refuse) { refuse = false; return r.fulfill({status: 502, json: {error: 'MOTION_PROPOSAL_FAILED'}}); }
    return r.fulfill({json: {requestId: splits.at(-1)!.requestId, proposal: {plate: uri('plate.jpg'), width: 720, height: 1080, blocks}}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await studio.locator('input[type=file]').setInputFiles([{name: 'a.png', mimeType: 'image/png', buffer: readFileSync(new URL('./fixtures/detail-page/tumbler-front.png', import.meta.url))}]);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('유선 이어폰');
  await studio.getByRole('radio', {name: /짧게/}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  await studio.getByRole('button', {name: '섹션 고치기'}).click();
  const first = studio.locator('.dst-section').first(), image = first.locator('> img'), open = first.getByRole('button', {name: '글자 직접 고치기 · 무료'});
  const before = await image.getAttribute('src');

  // 나누기에 실패하면 차감이 없다고 알리고 다시 할 수 있다.
  await open.click();
  await expect(studio.getByRole('alert')).toContainText('차감된 크레딧은 없어요');
  await open.click();
  const editor = page.getByRole('dialog', {name: '글자·버튼 고치기'});
  await expect(editor).toBeVisible();
  expect(splits[1]).toMatchObject({mode: 'text-split', kind: 'page'});
  await editor.getByRole('button', {name: '사운드', exact: true}).click();
  await editor.getByLabel('내용').fill('깊은 울림');
  await editor.getByRole('button', {name: '#1d63ed'}).click();
  await editor.getByRole('button', {name: '10MM SPEA…'}).click();
  await editor.getByRole('button', {name: '숨기기'}).click();
  await editor.getByRole('button', {name: 'BASS'}).click();
  await editor.getByRole('application').press('ArrowUp');
  await page.screenshot({path: test.info().outputPath('editor.png')});
  await editor.getByRole('button', {name: '저장'}).click();
  await expect(editor).toHaveCount(0);
  await expect(image).not.toHaveAttribute('src', before!);
  await expect(first.locator('.dst-history button')).toHaveCount(1);

  await image.screenshot({path: test.info().outputPath('section.png')});
  // 고친 곳만 바뀌고 상품이 있는 가운데는 원본과 같다. 숨긴 글자는 배경만 남는다.
  const seen = await image.evaluate(async (img: HTMLImageElement, old) => {
    const base = new Image(); base.src = old; await base.decode(); await img.decode();
    const read = (i: HTMLImageElement, [x, y, w, h]: number[]) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d')!; g.drawImage(i, 0, 0); return g.getImageData(x, y, w, h).data; };
    const gap = (r: number[]) => { const a = read(img, r), b = read(base, r); return a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0) / a.length; };
    const hidden = read(img, [230, 58, 260, 24]); let dark = 0; for (let p = 0; p < hidden.length; p += 4) if (hidden[p] < 225 || hidden[p + 1] < 225 || hidden[p] - hidden[p + 1] > 16) dark++;
    return {size: [img.naturalWidth, img.naturalHeight], product: gap([40, 540, 640, 180]), title: gap([260, 165, 200, 65]), dark};
  }, before!);
  expect(seen.size).toEqual([720, 1080]);
  expect(seen.product).toBeLessThan(3);
  expect(seen.title).toBeGreaterThan(15);
  expect(seen.dark).toBe(0);

  // 다시 열면 나누기를 새로 하지 않고 고친 내용이 이어진다. 크레딧 주문도 늘지 않는다.
  await open.click();
  await editor.getByRole('button', {name: '사운드', exact: true}).click();
  await expect(editor.getByLabel('내용')).toHaveValue('깊은 울림');
  await editor.getByRole('button', {name: '닫기'}).click();
  expect(splits).toHaveLength(2);
  expect(orders).toHaveLength(3);
  // 이전 버전으로 되돌려도 다시 고칠 수 있다.
  await first.locator('.dst-history button').first().click();
  await expect(image).toHaveAttribute('src', before!);
  await open.click();
  await editor.getByRole('button', {name: '사운드', exact: true}).click();
  await expect(editor.getByLabel('내용')).toHaveValue('사운드');
  expect(splits).toHaveLength(2);
});
