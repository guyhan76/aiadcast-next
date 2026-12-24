import {expect, test} from '@playwright/test';
import {mockSession, protectedScreen} from './helpers/authenticated-session';
import examples from '../src/assets/home-detail-gallery.json' with {type: 'json'};

// 홈 화면 상세페이지 예시 10종: 앱에서 만든 AI 완성형 상세페이지를 섹션과 모션 영상까지 이어서 보여 준다.
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('home-detail-examples'));
});

test('홈에서 상세페이지 예시를 열면 섹션 전체와 모션 영상이 순서대로 보인다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  await expect(region.getByRole('button')).toHaveCount(examples.length);
  // 모든 카드에 분야와 섹션 수가 표시된다.
  for (const e of examples) await expect(region.getByRole('button', {name: new RegExp(e.label[0])})).toContainText(e.tag[0] + ' · ' + e.count + '섹션');
  await expect(page.locator('.home-series[aria-label="캐러셀 광고 예시"] + .home-detail')).toHaveCount(1);
  const earphone = examples.find(e => e.key === 'earphone')!;
  await region.getByRole('button', {name: /아이리버 유선 C타입 이어폰/}).click();
  const dialog = page.getByRole('dialog', {name: '아이리버 유선 C타입 이어폰 상세페이지'});
  await expect(dialog.locator('.home-detail-page img')).toHaveCount(earphone.sections);
  await expect(dialog.locator('.home-detail-page video')).toHaveCount(earphone.motion.length);
  // 모션은 해당 섹션 바로 아래에 들어간다.
  const order = await dialog.locator('.home-detail-page > *').evaluateAll(els => els.map(e => e.tagName.toLowerCase()));
  expect(order.slice(0, 7)).toEqual(['img', 'img', 'img', 'img', 'video', 'img', 'video']);
  for (const img of await dialog.locator('.home-detail-page img').all()) expect(await img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({path: test.info().outputPath('home-detail.png')});
  await dialog.getByRole('button', {name: '확대 보기 닫기'}).click();
  await expect(dialog).toHaveCount(0);
});

test('홈에서 모션 광고 예시를 열면 영상이 재생된다', async ({page}) => {
  await page.goto('/');
  const region = page.getByRole('region', {name: '모션 광고 예시', exact: true});
  await expect(region.getByRole('listitem')).toHaveCount(15);
  await region.getByRole('button', {name: /프라이팬/}).click();
  const dialog = page.getByRole('dialog', {name: '프라이팬 모션 광고'});
  await expect(dialog.getByLabel('프라이팬 모션 광고 영상')).toHaveAttribute('src', /\.mp4/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('만든 광고를 움직인 예시와 모션이 들어간 상세페이지를 따로 모아 보여 준다', async ({page}) => {
  await page.goto('/#home');
  const motion = page.getByRole('region', {name: '모션 광고 예시', exact: true}), detail = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  await expect(motion.getByRole('heading', {level: 3})).toHaveText(['만든 광고 이미지를 그대로 움직이기', '처음부터 모션으로 만들기']);
  await expect(motion.locator('ul').first().getByRole('listitem')).toHaveCount(4);
  await expect(detail.getByRole('heading', {level: 3})).toHaveText(['모션이 들어간 상세페이지', '이미지 상세페이지']);
  await expect(detail.locator('ul').first().getByRole('listitem')).toHaveCount(examples.filter(e => e.motion.length).length);
  await expect(detail.getByRole('listitem')).toHaveCount(examples.length);
  await motion.scrollIntoViewIfNeeded(); await motion.screenshot({path: test.info().outputPath('motion.png')}); await detail.screenshot({path: test.info().outputPath('detail.png')});
});
