import {expect, test} from '@playwright/test';
import {mockSession, protectedScreen} from './helpers/authenticated-session';
import examples from '../src/assets/home-detail-gallery.json' with {type: 'json'};

// 홈 화면 상세페이지 예시 20종: 앱에서 만든 AI 완성형 상세페이지를 섹션과 모션 영상까지 이어서 보여 준다.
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
  // 11~20번 사례는 글자가 선명하도록 860px 원본 폭으로 보여 준다.
  await region.getByRole('button', {name: /네스퀵 초콜릿 파우더/}).click();
  const nesquik = page.getByRole('dialog', {name: '네스퀵 초콜릿 파우더 상세페이지'});
  await expect(nesquik.locator('.home-detail-page img')).toHaveCount(10);
  for (const img of await nesquik.locator('.home-detail-page img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBe(860);
  }
});

test('모션을 더한 텐트·드라이어·네스퀵 사례는 해당 섹션 바로 아래에서 영상이 재생된다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  for (const [key, motion] of [['pineroam', [5, 8]], ['xiaomi', [1, 3]], ['nesquik', [5, 6]]] as const) {
    const example = examples.find(e => e.key === key)!;
    expect(example.motion).toEqual(motion);
    const card = region.getByRole('button', {name: new RegExp(example.label[0])});
    await expect(card).toContainText('모션 2');
    await card.click();
    const dialog = page.getByRole('dialog', {name: example.label[0] + ' 상세페이지'});
    const order = await dialog.locator('.home-detail-page > *').evaluateAll(els => els.map(e => e.tagName.toLowerCase()));
    expect(order).toEqual(Array.from({length: example.sections}, (_, i) => i + 1).flatMap(n => (motion as readonly number[]).includes(n) ? ['img', 'video'] : ['img']));
    for (const video of await dialog.locator('video').all()) {
      await video.scrollIntoViewIfNeeded();
      await expect.poll(() => video.evaluate(e => (e as HTMLVideoElement).error?.code ?? (e as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
      expect(await video.evaluate(e => (e as HTMLVideoElement).error)).toBeNull();
    }
    await page.screenshot({path: test.info().outputPath(key + '.png')});
    await dialog.getByRole('button', {name: '확대 보기 닫기'}).click();
    await expect(dialog).toHaveCount(0);
  }
});
