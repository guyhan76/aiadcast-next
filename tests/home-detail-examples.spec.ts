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
  await region.getByRole('button', {name: /소나르벨 유선 C타입 이어폰/}).click();
  const dialog = page.getByRole('dialog', {name: '소나르벨 유선 C타입 이어폰 상세페이지'});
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
  await region.getByRole('button', {name: /코코핀치 초콜릿 파우더/}).click();
  const cocopinch = page.getByRole('dialog', {name: '코코핀치 초콜릿 파우더 상세페이지'});
  await expect(cocopinch.locator('.home-detail-page img')).toHaveCount(10);
  for (const img of await cocopinch.locator('.home-detail-page img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBe(860);
  }
});

test('모션을 더한 텐트·드라이어·코코아 사례는 해당 섹션 바로 아래에서 영상이 재생된다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  for (const [key, motion] of [['pineroam', [5, 8]], ['aeoven', [1, 3]], ['cocopinch', [5, 6]]] as const) {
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

test('두 묶음이 모두 짝수라 빈칸이 없고, 모션 사례의 영상이 모두 재생된다', async ({page}) => {
  await page.goto('/#home');
  const region = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  for (const [i, count] of [[0, 14], [1, 6]]) {
    const cards = region.locator('ul').nth(i).getByRole('listitem');
    await expect(cards).toHaveCount(count);
    const [left, right] = await Promise.all([cards.nth(count - 2).boundingBox(), cards.nth(count - 1).boundingBox()]);
    expect(right!.y).toBe(left!.y);
  }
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
  await expect(region.getByRole('listitem')).toHaveCount(19);
  await region.scrollIntoViewIfNeeded(); expect(films).toHaveLength(0);
  await region.getByRole('button', {name: /후라이팬/}).click();
  const dialog = page.getByRole('dialog', {name: '후라이팬 모션 광고'});
  // 영상은 눌렀을 때만 받는다.
  await expect.poll(() => films.length).toBe(1);
  await expect(dialog.getByLabel('후라이팬 모션 광고 영상')).toHaveAttribute('src', /\.mp4/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('만든 광고를 움직인 예시와 모션이 들어간 상세페이지를 따로 모아 보여 준다', async ({page}) => {
  await page.goto('/#home');
  const motion = page.getByRole('region', {name: '모션 광고 예시', exact: true}), detail = page.getByRole('region', {name: '상세페이지 예시', exact: true});
  await expect(motion.getByRole('heading', {level: 3})).toHaveText(['원페이지 모션', '상세페이지 모션']);
  // 홈페이지와 같은 목록과 순서다.
  await expect(motion.locator('ul').nth(0).locator('span')).toHaveText(['순살갈비탕', '후라이팬', '출장세차', '베이커리', '박달홍게']);
  await expect(motion.locator('ul').nth(1).locator('span')).toHaveText(['드라이어', '러닝화', '코코아', '딸기', '텐트', '구두', '이어폰', '세제', '침구', '사료', '가방', '영양제', '유모차', '모니터']);
  await expect(detail.getByRole('heading', {level: 3})).toHaveText(['모션이 들어간 상세페이지', '이미지 상세페이지']);
  await expect(detail.locator('ul').first().getByRole('listitem')).toHaveCount(examples.filter(e => e.motion.length).length);
  await expect(detail.getByRole('listitem')).toHaveCount(examples.length);
  await motion.scrollIntoViewIfNeeded(); await motion.screenshot({path: test.info().outputPath('motion.png')}); await detail.screenshot({path: test.info().outputPath('detail.png')});
});
