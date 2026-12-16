import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import sharp from 'sharp';
import {mockSession, protectedScreen} from './helpers/authenticated-session';

// 상세페이지 스튜디오(AI 완성형): 사진·설명 → AI 기획 → 섹션 완성 이미지 → 문구 수정 후 한 섹션만 다시 만들기 → 저장.
const png = (name: string) => ({name, mimeType: 'image/png', buffer: readFileSync(new URL(`./fixtures/detail-page/${name}`, import.meta.url))});
const status = {generation: {enabled: true}, wallet: {available: 0, reserved: 0, credits: {available: 100, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}};
const copy = (headline: string) => ({tag: 'KEEP WARM', headline, sub: '오후까지 따뜻하게', body: '', items: [{label: '보온', value: '12시간', text: ''}], footnote: '', cta: ''});
const plan = {version: 4, brand: 'THERMA', productName: '보온 텀블러 500ml', productIdentity: 'steel tumbler', price: '29,800원',
  design: {concept: 'c', palette: 'p', typography: 't', mood: 'm', system: 's'},
  sections: [
    {kind: 'hero', title: '히어로', size: '1024x1536', background: '#111', showProduct: true, refs: ['p1'], visual: 'v', layout: 'l', copy: copy('하루 종일\n따뜻하게')},
    {kind: 'stats', title: '보온 성능', size: '1024x1024', background: '#fff', showProduct: true, refs: ['p1'], visual: 'v', layout: 'l', copy: copy('12시간 보온')},
  ],
  facts: [{text: '보온 12시간', source: 'suggested'}],
};

test('AI 완성형 상세페이지를 섹션별로 만들고 한 섹션만 고쳐 다시 만든다', async ({page}) => {
  const tile = async (color: string) => 'data:image/jpeg;base64,' + (await sharp({create: {width: 1024, height: 1024, channels: 3, background: color}}).jpeg().toBuffer()).toString('base64');
  const images = [await tile('#203040'), await tile('#e0e0e0'), await tile('#a03030')];
  const orders: {mode: string; requestId: string; section?: {copy: {headline: string}}}[] = [];
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-studio'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  await page.route('**/api/status', r => r.fulfill({json: status}));
  await page.route('**/api/detail-pages/plans', r => {
    const body = r.request().postDataJSON();
    expect(body.expectedCredits).toBe(5);
    orders.push(body.request);
    return r.fulfill({status: 202, json: {requestId: body.request.requestId, state: 'running'}});
  });
  await page.route('**/api/detail-pages/plans/*', r => {
    const id = r.request().url().split('/').at(-1)!;
    const o = orders.find(x => x.requestId === id)!;
    if (o.mode === 'studio-plan') return r.fulfill({json: {requestId: id, state: 'completed', page: plan, charged: true, credits: 5}});
    const n = orders.filter(x => x.mode === 'studio-section').indexOf(o);
    return r.fulfill({json: {requestId: id, state: 'completed', charged: true, credits: 5,
      page: {image: images[Math.min(n, 2)], width: 1024, height: 1024, textCheck: 'ok', problems: []}}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await expect(studio.getByRole('heading', {name: '상세페이지 만들기'})).toBeVisible();
  await expect(studio.getByText('기존 방식으로 만들기')).toHaveCount(0);
  // 빈 입력으로 눌러도 버튼은 살아 있고, 무엇이 빠졌는지 알려 준다(주문하지 않음).
  await studio.getByRole('button', {name: /상세페이지 만들기 · 55크레딧/}).click();
  await expect(studio.getByRole('alert')).toHaveText('사진과 상품명을 넣어 주세요.');
  expect(orders).toHaveLength(0);
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
  await expect(studio.locator('.dst-thumb')).toHaveCount(2);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('보온 텀블러 500ml');
  await studio.getByRole('button', {name: '6개'}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  await expect(studio.locator('.dst-section img')).toHaveCount(2);
  await expect(studio.getByText('AI가 제안한 수치예요')).toBeVisible();
  await expect(studio.getByText('보온 12시간')).toBeVisible();
  expect(orders.map(o => o.mode)).toEqual(['studio-plan', 'studio-section', 'studio-section']);
  expect((orders[0] as unknown as {photos: unknown[]}).photos).toHaveLength(2);

  const second = studio.locator('.dst-section').nth(1);
  await second.getByRole('button', {name: '문구 수정'}).click();
  await second.getByLabel('제목 (줄바꿈 가능)').fill('24시간 보온');
  await second.getByRole('button', {name: '이 섹션 다시 만들기 · 5크레딧'}).click();
  await expect(second.locator('.dst-history button')).toHaveCount(1);
  expect(orders).toHaveLength(4);
  expect(orders[3].section?.copy.headline).toBe('24시간 보온');

  const download = page.waitForEvent('download');
  await studio.getByRole('button', {name: '이미지로 받기'}).click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  await expect(studio.getByText(/긴 이미지 1장과 섹션 2장/)).toBeVisible();
  await page.screenshot({path: test.info().outputPath('studio.png'), fullPage: true});
});

test('상태 확인이 "꺼짐"이거나 실패해도 버튼은 주문을 보내고, 서버가 거절하면 이유와 코드를 보여 준다', async ({page}) => {
  const orders: string[] = [];
  let statusCalls = 0;
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-studio-off'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  // 화면을 열 때는 상태 확인이 실패(세션 교체 등), 누를 때는 서버가 꺼짐으로 답하는 상황.
  await page.route('**/api/status', r => (++statusCalls <= 2 ? r.abort() : r.fulfill({json: {...status, detailPagePlan: {available: false, credits: 5}}})));
  await page.route('**/api/detail-pages/plans', r => { orders.push(r.request().postDataJSON().request.mode); return r.fulfill({status: 503, json: {error: {code: 'DETAIL_PAGE_UNAVAILABLE'}}}); });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await expect(studio.getByRole('heading', {name: '상세페이지 만들기'})).toBeVisible();
  await expect(studio.getByText('지금은 이 기능을 쓸 수 없어요')).toHaveCount(0);
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('보온 텀블러 500ml');
  await studio.getByRole('button', {name: /상세페이지 만들기/}).click();
  await expect(studio.getByRole('alert')).toContainText('서버에서 상세페이지 제작이 꺼져 있어요');
  await expect(studio.getByRole('alert')).toContainText('코드: DETAIL_PAGE_UNAVAILABLE');
  expect(orders).toEqual(['studio-plan']);
  await expect(studio.getByRole('button', {name: /상세페이지 만들기/})).toBeEnabled();
});

test('보유 크레딧이 모자라면 주문 전에 필요한 크레딧과 보유 크레딧을 알려 준다', async ({page}) => {
  const orders: string[] = [];
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-studio-low'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  await page.route('**/api/status', r => r.fulfill({json: {...status, wallet: {...status.wallet, credits: {available: 20, reserved: 0}}}}));
  await page.route('**/api/detail-pages/plans', r => { orders.push('x'); return r.abort(); });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('보온 텀블러 500ml');
  await studio.getByRole('button', {name: '6개'}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  await expect(studio.getByRole('alert')).toHaveText('크레딧이 부족해요. 필요 35 · 보유 20크레딧. 충전하거나 섹션 수를 줄여 주세요.');
  expect(orders).toHaveLength(0);
});
