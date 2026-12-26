import {expect, test} from '@playwright/test';
import {mockSession, protectedScreen} from './helpers/authenticated-session';
import examples from '../src/assets/home-detail-gallery.json' with {type: 'json'};

// 홈 화면 상세페이지 예시: 앱에서 만든 AI 완성형 상세페이지를 섹션까지 이어서 보여 준다. 다른 회사 상표가 있는 사례는 넣지 않는다.
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('home-detail-examples'));
});

test('홈에서 상세페이지 예시를 열면 섹션 전체가 순서대로 보인다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  await expect(region.getByRole('button')).toHaveCount(examples.length);
  // 모든 카드에 분야와 섹션 수가 표시된다.
  for (const e of examples) await expect(region.getByRole('button', {name: new RegExp(e.label[0])})).toContainText(e.tag[0] + ' · ' + e.count + '섹션');
  await expect(page.locator('.home-series[aria-label="캐러셀 광고 예시"] + .home-detail')).toHaveCount(1);
  const pan = examples.find(e => e.key === 'ondam')!;
  await region.getByRole('button', {name: /온담 맥반석 후라이팬/}).click();
  const dialog = page.getByRole('dialog', {name: '온담 맥반석 후라이팬 22cm 상세페이지'});
  await expect(dialog.locator('.home-detail-page img')).toHaveCount(pan.sections);
  // 글자가 선명하도록 860px 원본 폭으로 보여 준다.
  for (const img of await dialog.locator('.home-detail-page img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBe(860);
  }
  await page.screenshot({path: test.info().outputPath('home-detail.png')});
  await dialog.getByRole('button', {name: '확대 보기 닫기'}).click();
  await expect(dialog).toHaveCount(0);
});

test('한 목록으로 이어져 빈칸이 없고, 모션 사례의 영상이 모두 재생된다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  const cards = region.getByRole('listitem');
  await expect(cards).toHaveCount(4);
  const [left, right] = await Promise.all([cards.nth(2).boundingBox(), cards.nth(3).boundingBox()]);
  expect(right!.y).toBe(left!.y);
  for (const example of examples.filter(e => 'clip' in e)) {
    await region.getByRole('button', {name: new RegExp(example.label[0])}).click();
    const dialog = page.getByRole('dialog', {name: example.label[0] + ' 상세페이지'}), video = dialog.locator('video');
    await expect(video).toHaveCount(1);
    await expect(dialog.locator('img:has(+ video)')).toHaveAttribute('alt', new RegExp(' ' + example.motion[0] + '번째 섹션'));
    await expect.poll(() => video.evaluate(e => (e as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
    await dialog.getByRole('button', {name: '확대 보기 닫기'}).click();
    await expect(dialog).toHaveCount(0);
  }
});

test('홈에서 모션 광고 예시를 열면 영상이 재생된다', async ({page}) => {
  const films: string[] = [];
  page.on('request', r => { if (/\.mp4/.test(r.url()) && !films.includes(r.url())) films.push(r.url()); });
  await page.goto('/');
  const region = page.getByRole('region', {name: '모션 광고 예시', exact: true});
  await expect(region.getByRole('listitem')).toHaveCount(7);
  await region.scrollIntoViewIfNeeded(); expect(films).toHaveLength(0);
  await region.getByRole('button', {name: /후라이팬/}).click();
  const dialog = page.getByRole('dialog', {name: '후라이팬 모션 광고'});
  // 영상은 눌렀을 때만 받는다.
  await expect.poll(() => films.length).toBe(1);
  await expect(dialog.getByLabel('후라이팬 모션 광고 영상')).toHaveAttribute('src', /\.mp4/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('모션 광고 예시와 상세페이지 예시를 따로 모아 보여 준다', async ({page}) => {
  await page.goto('/#home');
  const motion = page.getByRole('region', {name: '모션 광고 예시', exact: true}), detail = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  await expect(motion.getByRole('heading', {level: 3})).toHaveText(['원페이지 모션', '상세페이지 모션']);
  // 홈페이지 목록에서 다른 회사 상표가 없는 것만 같은 순서로 보여 준다.
  await expect(motion.locator('ul').nth(0).locator('span')).toHaveText(['순살갈비탕', '후라이팬', '출장세차', '박달홍게']);
  await expect(motion.locator('ul').nth(1).locator('span')).toHaveText(['러닝화', '딸기', '모니터']);
  // 모션 3개, 이미지 1개라 묶음을 나누지 않는다.
  await expect(detail.getByRole('heading', {level: 3})).toHaveCount(0);
  await expect(detail.getByRole('listitem')).toHaveCount(examples.length);
  await motion.scrollIntoViewIfNeeded(); await motion.screenshot({path: test.info().outputPath('motion.png')}); await detail.screenshot({path: test.info().outputPath('detail.png')});
});

test('두 칸씩 놓이는 예시 목록은 마지막 칸이 비지 않는다', async ({page}) => {
  await page.goto('/#home');
  const lists = page.locator('.home-series:not(.home-motion) .home-series-covers');
  await expect(lists.first()).toBeVisible();
  for (const list of await lists.all()) expect(await list.getByRole('listitem').count() % 2).toBe(0);
});
