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
  // 선택 항목은 접혀 있고, 펼치면 카테고리·옵션도 넣을 수 있다.
  await expect(studio.getByLabel('카테고리')).toHaveCount(0);
  await studio.getByRole('button', {name: /추가 정보/}).click();
  await studio.getByLabel('카테고리').fill('텀블러');
  await studio.getByLabel('옵션').fill('블랙 / 화이트');
  await expect(studio.getByRole('radio', {name: /길게.*14섹션 · 75크레딧/})).toBeVisible();
  await studio.getByRole('radio', {name: /짧게/}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  // 다 만들어지면 완성본(섹션을 이어 붙인 한 페이지)을 먼저 보여 준다.
  await expect(studio.getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  await expect(studio.getByText('완성됐어요. 내 프로젝트 → 상세페이지에 저장돼 있어요.')).toBeVisible();
  // 다른 화면에 갔다가 뒤로 가거나 앱을 다시 열어도 만든 상세페이지가 그대로 나온다(다시 주문하지 않는다).
  const back = page.getByRole('navigation', {name: '화면 이동'}).getByRole('button', {name: '뒤로', exact: true});
  await page.locator('nav').getByRole('link', {name: '이용권 안내', exact: true}).last().click();
  await expect(studio).toHaveCount(0);
  await back.click();
  await expect(studio.getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  await page.reload();
  await expect(studio.getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  expect(orders).toHaveLength(3);
  await studio.getByRole('button', {name: '섹션 고치기'}).click();
  await expect(studio.locator('.dst-section img')).toHaveCount(2);
  await expect(studio.getByText('AI가 제안한 수치예요')).toBeVisible();
  await expect(studio.getByText('보온 12시간')).toBeVisible();
  expect(orders.map(o => o.mode)).toEqual(['studio-plan', 'studio-section', 'studio-section']);
  expect((orders[0] as unknown as {photos: unknown[]}).photos).toHaveLength(2);
  expect((orders[0] as unknown as {description: string}).description).toBe('카테고리: 텀블러\n옵션: 블랙 / 화이트');

  // Play AI 콘텐츠 정책: 결과 화면에서 바로 섹션을 골라 신고할 수 있다(이미지는 보내지 않음).
  const reports: {category: string; description: string}[] = [];
  await page.route('**/api/membership/records/cases', r => { reports.push(r.request().postDataJSON()); return r.fulfill({json: {caseId: '20261218-0001'}}); });
  const report = studio.locator('.ai-safety-report');
  await report.locator('summary').click();
  await report.getByLabel('신고 대상').selectOption({label: '섹션 2'});
  await report.getByLabel(/신고할 결과와 내용|자세한 내용/).fill('부적절한 장면');
  await report.getByRole('button', {name: '신고하기'}).click();
  await expect(report.getByRole('status')).toContainText('20261218-0001');
  expect(reports[0].category).toBe('complaint');
  expect(reports[0].description).toMatch(/^\[AI 결과 신고\] · 상세페이지 · .* · 섹션 2 · 부적절한 내용 · 부적절한 장면$/);

  const second = studio.locator('.dst-section').nth(1);
  await second.getByRole('button', {name: '수정하기'}).click();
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

test('앱(사진첩) 저장은 안드로이드가 받는 파일 이름으로 긴 이미지와 섹션을 보낸다', async ({page}) => {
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
  const uploads: {meta: {kind: string; id: string}; file: Buffer}[] = [];
  await page.route('**/api/results**', r => {
    if (r.request().method() === 'GET') return r.fulfill({json: {results: [], days: 7}});
    if (r.request().url().endsWith('/saved')) return r.fulfill({json: {}});
    const b = r.request().postDataBuffer()!, n = b.readUInt32BE(0), meta = JSON.parse(b.subarray(4, 4 + n).toString());
    uploads.push({meta, file: b.subarray(4 + n)});
    return r.fulfill({json: {state: 'kept', result: {...meta, saved: false, expiresAt: new Date(Date.now() + 7 * 86_400_000 - 60_000).toISOString()}}});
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
  // 선택 항목은 접혀 있고, 펼치면 카테고리·옵션도 넣을 수 있다.
  await expect(studio.getByLabel('카테고리')).toHaveCount(0);
  await studio.getByRole('button', {name: /추가 정보/}).click();
  await studio.getByLabel('카테고리').fill('텀블러');
  await studio.getByLabel('옵션').fill('블랙 / 화이트');
  await expect(studio.getByRole('radio', {name: /길게.*14섹션 · 75크레딧/})).toBeVisible();
  await studio.getByRole('radio', {name: /짧게/}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  // 다 만들어지면 완성본(섹션을 이어 붙인 한 페이지)을 먼저 보여 준다.
  await expect(studio.getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  await expect(studio.getByText('완성됐어요. 내 프로젝트 → 상세페이지에 저장돼 있어요.')).toBeVisible();
  // 안드로이드 앱 저장 통로: aiadcast-<8자리>-<두 자리>.jpg 이름만 받고, 한 번에 10장까지.
  await page.evaluate(() => {
    const w = window as unknown as {saved: string[]; AiadcastNative: unknown};
    w.saved = [];
    w.AiadcastNative = {postMessage(raw: string) {
      const m = JSON.parse(raw);
      if (m.type !== 'batch-export') return; // 앱은 계정 확인(export-context)에는 응답하지 않는다.
      const ok = m.op !== 'file' || /^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/.test(m.name);
      if (m.op === 'file' && ok) w.saved.push(m.name);
      if (m.op !== 'cancel') setTimeout(() => window.dispatchEvent(new CustomEvent('aiadcast-batch-export', {detail: {id: m.id, ok}})), 0);
    }};
  });
  // 완성된 긴 이미지는 서버에 한 번 올라가고, 저장하기 전에는 며칠 남았는지 알려 준다.
  await expect(studio.locator('.kept-notice')).toContainText('서버의 긴 이미지는 7일 뒤에 지워져요.');
  expect(uploads).toHaveLength(1);
  expect(uploads[0].meta).toMatchObject({kind: 'detail', id: expect.stringMatching(/^studio-/)});
  expect([...uploads[0].file.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  await studio.getByRole('button', {name: '섹션 고치기'}).click();
  await studio.getByRole('button', {name: '휴대폰에 저장'}).click();
  await expect(studio.locator('.kept-notice')).toContainText('저장했어요.');
  // 결과는 저장 버튼 바로 위(아래 고정 막대)에 보여 준다. 버튼을 누른 자리에서 바로 보이도록.
  const bar = studio.locator('.dst-bar');
  await expect(bar.getByRole('status')).toContainText('사진첩에 저장했어요');
  await expect(bar.getByRole('status')).toContainText('aiadcast 앨범');
  await expect(studio.getByRole('alert')).toHaveCount(0);
  const saved = await page.evaluate(() => (window as unknown as {saved: string[]}).saved);
  expect(saved.map(n => n.slice(-6))).toEqual(['00.jpg', '01.jpg', '02.jpg']);

  // 앱이 파일을 받을 때마다 버튼에 진행 숫자가 오르고, 앱이 거절하면 이유 코드가 버튼 바로 위에 남는다.
  await page.evaluate(() => {
    const w = window as unknown as {AiadcastNative: unknown; hold?: () => void};
    w.AiadcastNative = {postMessage(raw: string) {
      const m = JSON.parse(raw);
      if (m.type !== 'batch-export') return; // 앱은 계정 확인(export-context)에는 응답하지 않는다.
      if (m.op === 'cancel') return;
      const answer = () => window.dispatchEvent(new CustomEvent('aiadcast-batch-export', {detail: {id: m.id, ok: !(m.op === 'file' && m.index === 2)}}));
      if (m.op === 'file' && m.index === 1) w.hold = answer; else setTimeout(answer, 0);
    }};
  });
  await studio.getByRole('button', {name: '휴대폰에 저장'}).click();
  await expect(studio.getByRole('button', {name: '사진첩에 저장하는 중 1/3'})).toBeDisabled();
  await page.evaluate(() => (window as unknown as {hold: () => void}).hold());
  await expect(bar.getByRole('alert')).toHaveText('저장하지 못했어요. 다시 눌러 주세요. (코드: EXPORT_FAILED · 앱 버전 없음 · 연결 없음)');
  await expect(studio.getByRole('button', {name: '휴대폰에 저장'})).toBeEnabled();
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
  await studio.getByRole('radio', {name: /짧게/}).click();
  await studio.getByRole('button', {name: /상세페이지 만들기 · 35크레딧/}).click();
  await expect(studio.getByRole('alert')).toHaveText('크레딧이 부족해요. 필요 35 · 보유 20크레딧. 충전하거나 섹션 수를 줄여 주세요.');
  expect(orders).toHaveLength(0);
});

test('섹션 모션 영상을 보관하고 GIF·영상·웹페이지가 들어간 모션 상세페이지로 받는다', async ({page}) => {
  test.setTimeout(90_000);
  const tile = async (color: string) => 'data:image/jpeg;base64,' + (await sharp({create: {width: 1024, height: 1024, channels: 3, background: color}}).jpeg().toBuffer()).toString('base64');
  const images = [await tile('#203040'), await tile('#e0e0e0')];
  const orders: {mode: string; requestId: string}[] = [];
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-studio-motion'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  await page.route('**/api/status', r => r.fulfill({json: status}));
  await page.route('**/api/detail-pages/plans', r => {
    const body = r.request().postDataJSON(); orders.push(body.request);
    return r.fulfill({status: 202, json: {requestId: body.request.requestId, state: 'running'}});
  });
  await page.route('**/api/detail-pages/plans/*', r => {
    const id = r.request().url().split('/').at(-1)!, o = orders.find(x => x.requestId === id)!;
    if (o.mode === 'studio-plan') return r.fulfill({json: {requestId: id, state: 'completed', page: plan, charged: true, credits: 5}});
    const n = orders.filter(x => x.mode === 'studio-section').indexOf(o);
    return r.fulfill({json: {requestId: id, state: 'completed', charged: true, credits: 5, page: {image: images[n % 2], width: 1024, height: 1024, textCheck: 'ok', problems: []}}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('보온 텀블러 500ml');
  await studio.getByRole('button', {name: /상세페이지 만들기/}).click();
  await expect(studio.getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  await expect(studio.getByRole('button', {name: '이미지로 받기'})).toBeVisible();

  // 가격과 잔액을 보여 준 뒤에만 주문하고, 잔액이 모자라면 충전으로 안내한다.
  const videos: {expectedCredits: number; ratio: string; shots: string[]; references: string[]}[] = [];
  const clip = readFileSync(new URL('./fixtures/detail-page/motion-sample.webm', import.meta.url));
  await page.route('**/api/videos', r => {
    if (r.request().method() !== 'POST') return r.fulfill({json: {videos: []}});
    const body = r.request().postDataJSON(); videos.push(body);
    return r.fulfill({json: {id: body.requestId}});
  });
  await page.route('**/api/videos/*', r => r.fulfill({json: {state: 'ready'}}));
  await page.route('**/api/videos/*/file', r => r.fulfill({contentType: 'video/mp4', body: clip}));
  const films: {mode: string; product: string; image: string}[] = [];
  await page.route('**/api/motion-ads/proposals', r => { films.push(r.request().postDataJSON()); return r.fulfill({json: {proposal: {suitable: true, film: 'Warm water streams from a held kettle into the tumbler.', still: 'The tumbler stays put.', end: 'Steam drifts.', summary: '따뜻한 물이 텀블러에 담겨요'}}}); });
  let balance = 10;
  await page.route('**/api/status', r => r.fulfill({json: {...status, feedMotionVideo: {available: true, credits: 16}, wallet: {...status.wallet, credits: {available: balance, reserved: 0}}}}));
  await studio.getByRole('button', {name: '섹션 고치기'}).click();
  const first = studio.locator('.dst-section').first();
  await expect(first.getByText(/모션 추천/)).toBeVisible();
  // 영상을 저장하지 못하는 옛 앱에서는 값을 묻기 전에 업데이트를 안내한다.
  await page.evaluate(() => Object.assign(window, {AiadcastNative: {postMessage() {}}, __AIADCAST_NATIVE_VERSION__: {versionName: '0.2.121', versionCode: 123, packageName: 'com.selluplabs.aiadcast.next'}}));
  await first.getByRole('button', {name: '영상으로', exact: true}).click();
  await expect(first.getByText(/이 앱 버전에서는 영상을 저장하거나 공유할 수 없어요/)).toBeVisible();
  await expect(first.getByRole('group', {name: /영상 만들기 확인/})).toHaveCount(0);
  await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; delete w.AiadcastNative; delete w.__AIADCAST_NATIVE_VERSION__; });
  await first.getByRole('button', {name: '영상으로', exact: true}).click();
  const ask = first.getByRole('group', {name: /영상 만들기 확인/});
  await expect(ask).toContainText('16크레딧');
  await expect(ask.getByRole('link', {name: '충전하기'})).toHaveAttribute('href', '#checkout');
  await expect(ask.getByRole('button', {name: '영상 만들기'})).toBeDisabled();
  await ask.getByRole('button', {name: '취소'}).click();
  balance = 100;
  await first.getByRole('button', {name: '영상으로', exact: true}).click();
  await expect(ask).toContainText('지금 100크레딧');
  await expect(ask).toContainText('영상에는 글자 없이 상품만 나와요.');
  await page.screenshot({path: test.info().outputPath('motion-ask.png')});
  expect(videos).toHaveLength(0);
  await expect(ask.getByText('따뜻한 물이 텀블러에 담겨요', {exact: true}).last()).toBeVisible();
  expect(films).toHaveLength(1); // 한 번 정한 장면은 다시 묻지 않는다
  expect(films[0]).toMatchObject({mode: 'section-film'}); expect(films[0].image).toMatch(/^data:image\/jpeg/);
  await ask.getByRole('button', {name: '영상 만들기'}).click();
  await expect(first.locator('video')).toHaveCount(1);
  expect(videos[0].shots[0]).toContain('Warm water streams'); expect(videos[0].shots[1]).toContain('The tumbler stays put'); expect(videos[0].shots.join(' ')).toContain('Add no text.'); videos.length = 0;
  await first.getByRole('button', {name: '상세페이지에서 빼기'}).click();
  await first.getByRole('button', {name: '영상으로', exact: true}).click();
  await ask.getByRole('combobox').selectOption('steam-rise');
  await ask.getByRole('button', {name: '영상 만들기'}).click();
  await expect(first.locator('video')).toHaveCount(1);
  expect(videos).toHaveLength(1);
  expect(videos[0]).toMatchObject({expectedCredits: 16, ratio: '9:16', purpose: 'feed-motion', seconds: 8});
  expect(videos[0].references).toHaveLength(2); // 섹션 그림과 실제 상품 사진
  expect(videos[0].shots.join(' ')).toMatch(/steam/i);
  await expect(first.getByRole('button', {name: '새 영상 받기'})).toHaveCount(0);
  await first.getByRole('button', {name: '상세페이지에서 빼기'}).click();
  await expect(first.locator('video')).toHaveCount(0);

  // 두 번째 섹션에 모션 영상이 만들어진 상태(영상 주문 경로는 기존 원페이지 모션 테스트가 다룬다).
  const video = readFileSync(new URL('./fixtures/detail-page/motion-sample.webm', import.meta.url)).toString('base64');
  await page.evaluate(async b64 => {
    const db = await new Promise<IDBDatabase>((ok, fail) => { const r = indexedDB.open('aiadcast-detail-studio', 1); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
    const all = await new Promise<{shots: {motion?: Blob}[]}[]>(ok => { const r = db.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => ok(r.result); });
    const p = all[0];
    p.shots[1].motion = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], {type: 'video/webm'});
    await new Promise(ok => { const t = db.transaction('projects', 'readwrite'); t.objectStore('projects').put(p); t.oncomplete = ok; });
  }, video);
  // 내 프로젝트 → 상세페이지 한 곳에서 찾아 연다. 열면 영상이 섹션 아래에서 재생되는 완성본이 보인다.
  await page.goto('/#projects?media=detail');
  const row = page.locator('.detail-history li', {hasText: 'THERMA 보온 텀블러 500ml'});
  await expect(row.getByText('2/2 섹션 · 모션 1개')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('projects.png')});
  await row.locator('.detail-history-open').click();
  await expect(page).toHaveURL(/open=studio-/);
  const full = studio.getByLabel('완성된 상세페이지');
  await expect(full.locator('img')).toHaveCount(2);
  await expect(full.locator('video')).toHaveCount(1);
  expect(orders).toHaveLength(3); // 다시 열어도 추가 주문 없음
  await studio.getByRole('button', {name: '섹션 고치기'}).click();
  await expect(studio.locator('.dst-section').nth(1).locator('video')).toHaveCount(1);
  await expect(studio.getByText('이 영상은 상세페이지에서 이 섹션 바로 아래에 들어가요.')).toBeVisible();

  const download = page.waitForEvent('download');
  await studio.getByRole('button', {name: '모션 상세페이지 받기'}).click();
  const zip = readFileSync(await (await download).path());
  const text = zip.toString('latin1');
  for (const name of ['-00-full.jpg', '-01.jpg', '-02.jpg', '-02-motion.gif', '-02-motion.mp4', 'detail-page.html', 'upload-guide.txt']) expect(text).toContain(name);
  expect(text).not.toContain('-01-motion.gif');
  expect(text).toContain('GIF89a');
  expect(text).toMatch(/<img src="aiadcast-[0-9a-f]+-02\.jpg"[^>]*>\n<video src="aiadcast-[0-9a-f]+-02-motion\.mp4"[^>]*autoplay muted loop playsinline/);
  await expect(studio.getByText(/움직이는 이미지\(GIF\) 1개/)).toBeVisible();

  // 앱 저장: 빌드 123(사진만 저장 가능)에는 영상을 보내지 않고, 공개된 앱 124부터는 영상을 따로 보낸다.
  const nativeSave = async (versionCode: number) => {
    await page.evaluate(code => {
      const w = window as unknown as {saved: string[]; AiadcastNative: unknown; __AIADCAST_NATIVE_VERSION__: unknown};
      w.saved = [];
      w.__AIADCAST_NATIVE_VERSION__ = {versionName: '0.2.122', versionCode: code, packageName: 'com.selluplabs.aiadcast.next'};
      w.AiadcastNative = {postMessage(raw: string) {
        const m = JSON.parse(raw);
        if (m.type !== 'batch-export') return;
        const video = m.op === 'file' && /\.(mp4|webm)$/.test(m.name);
        const ok = m.op !== 'file' || (code > 123 || !video) && /^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/.test(m.name);
        if (m.op === 'file' && ok) w.saved.push(m.name);
        if (m.op !== 'cancel') setTimeout(() => window.dispatchEvent(new CustomEvent('aiadcast-batch-export', {detail: {id: m.id, ok}})), 0);
      }};
    }, versionCode);
    await studio.getByRole('button', {name: /휴대폰에 저장|모션 상세페이지 받기/}).click();
    await expect(studio.locator('.dst-bar').getByRole('status')).toContainText('사진첩에 저장했어요');
    await expect(studio.getByRole('alert')).toHaveCount(0);
    return page.evaluate(() => (window as unknown as {saved: string[]}).saved);
  };
  const legacy = await nativeSave(123);
  expect(legacy.map(n => n.slice(-6))).toEqual(['00.jpg', '01.jpg', '02.jpg']);
  await expect(studio.locator('.dst-bar').getByRole('status')).toContainText('이 앱 버전은 영상을 사진첩에 저장하지 못해요');
  await expect(studio.getByRole('button', {name: '영상만 저장'})).toHaveCount(0);
  await expect(studio.getByText('이 앱 버전은 영상을 사진첩에 저장하지 못해요. 앱을 업데이트하면 저장할 수 있어요.')).toBeVisible();
  const current = await nativeSave(124);
  expect(current.map(n => n.slice(-6))).toEqual(['00.jpg', '01.jpg', '02.jpg', '01.mp4']);
  await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; delete w.AiadcastNative; delete w.__AIADCAST_NATIVE_VERSION__; });

  await studio.getByRole('button', {name: '상세페이지에서 빼기'}).click();
  await expect(studio.getByRole('button', {name: '이미지로 받기'})).toBeVisible();
  await studio.getByRole('button', {name: '완성본 보기'}).click();
  await expect(studio.getByLabel('완성된 상세페이지').locator('video')).toHaveCount(0);
  await page.screenshot({path: test.info().outputPath('motion.png'), fullPage: true});
  // 뒤로 가면 내 프로젝트 목록으로 돌아가고, 지우면 목록에서 빠진다.
  await studio.getByRole('button', {name: '처음으로'}).click();
  await expect(page).toHaveURL(/#projects\?media=detail$/);
  page.once('dialog', d => void d.accept());
  await page.getByRole('button', {name: 'THERMA 보온 텀블러 500ml 기기에서 지우기'}).click();
  await expect(page.locator('.detail-history li', {hasText: 'THERMA 보온 텀블러 500ml'})).toHaveCount(0);
});

test('누르는 즉시 버튼이 주문 중으로 바뀌고, 모든 섹션이 AI 서비스 한도로 실패하면 이유를 한 번 빨간 글씨로 알린다', async ({page}) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let statusCalls = 0;
  const orders: {mode: string; requestId: string}[] = [];
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-studio-press'));
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  // 누를 때의 상태 확인이 늦게 와도 버튼은 바로 반응해야 한다.
  await page.route('**/api/status', async r => { if (++statusCalls > 1) await gate; return r.fulfill({json: status}); });
  await page.route('**/api/detail-pages/plans', r => {
    const body = r.request().postDataJSON(); orders.push(body.request);
    return r.fulfill({status: 202, json: {requestId: body.request.requestId, state: 'running'}});
  });
  await page.route('**/api/detail-pages/plans/*', r => {
    const id = r.request().url().split('/').at(-1)!;
    const o = orders.find(x => x.requestId === id)!;
    if (o.mode === 'studio-plan') return r.fulfill({json: {requestId: id, state: 'completed', page: plan, charged: true, credits: 5}});
    return r.fulfill({json: {requestId: id, state: 'failed', error: 'PROVIDER_QUOTA_EXHAUSTED'}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dst');
  await expect(studio.getByRole('heading', {name: '상세페이지 만들기'})).toBeVisible();
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByPlaceholder(/상품명을 입력해 주세요/).fill('보온 텀블러 500ml');
  await studio.getByRole('button', {name: /상세페이지 만들기 · 55크레딧/}).click();
  const busy = studio.getByRole('button', {name: '주문하고 있어요'});
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  release();
  await expect(studio.getByRole('alert')).toHaveText(/AI 서비스 사용량이 다 차서.*PROVIDER_QUOTA_EXHAUSTED/);
  await expect(studio.getByText(/개 섹션을 만들지 못했어요/)).toHaveCount(0);
});

test('상세페이지 목록은 원본 사진을 한꺼번에 읽지 않고 요약으로 보여 주며, 원본은 열 때만 읽는다', async ({page}) => {
  const image = 'data:image/png;base64,' + readFileSync(new URL('./fixtures/detail-page/tumbler-front.png', import.meta.url)).toString('base64');
  await page.addInitScript(() => {
    localStorage.setItem('aiadcast.ui-language', 'ko');
    const w = window as unknown as {bulk: number; single: number}; w.bulk = 0; w.single = 0;
    for (const target of [IDBObjectStore, IDBIndex]) {
      const all = target.prototype.getAll;
      target.prototype.getAll = function (this: IDBObjectStore, ...args: []) { const store = (this as unknown as IDBIndex).objectStore ?? this; if (store.transaction.db.name === 'aiadcast-detail-studio') w.bulk++; return all.apply(this, args); } as never;
    }
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) { if (this.transaction.db.name === 'aiadcast-detail-studio') w.single++; return get.call(this, key); };
  });
  const session = mockSession('studio-list-user');
  await protectedScreen(page, session);
  await page.route('**/api/membership/detail-pages', r => r.fulfill({json: {pages: []}}));
  await page.goto('/#home');
  await page.evaluate(async ({plan, image, scope}) => {
    const db = await new Promise<IDBDatabase>(ok => { const r = indexedDB.open('aiadcast-detail-studio', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('projects', {keyPath: ['scope', 'id']}).createIndex('scope', 'scope'); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('projects', 'readwrite');
    for (let n = 1; n <= 3; n++) tx.objectStore('projects').put({id: 'studio-' + String(n).repeat(16), scope, createdAt: '2026-12-17T00:00:00Z', updatedAt: `2026-12-17T00:0${n}:00Z`,
      input: {productName: '', nameMode: 'ai', description: '', price: '', style: '', sections: 2}, photos: [{id: 'p1', src: image}],
      plan: {...plan, productName: '텀블러 ' + n}, shots: [{state: 'done', image}, {state: n === 1 ? 'failed' : 'done', image}]});
    await new Promise(ok => { tx.oncomplete = ok; }); db.close();
  }, {plan, image, scope: session.user.id});
  const reads = () => page.evaluate(() => { const w = window as unknown as {bulk: number; single: number}; return [w.bulk, w.single]; });
  await page.goto('/#projects?media=detail');
  const rows = page.locator('.detail-history-open');
  await expect(rows).toHaveCount(3);
  await expect(rows.locator('strong')).toHaveText(['THERMA 텀블러 3', 'THERMA 텀블러 2', 'THERMA 텀블러 1']);
  await expect(rows.last()).toContainText('1/2 섹션 · 이어서 만들기');
  await expect(rows.locator('img')).toHaveCount(3);
  // 표지는 작은 사진이다(원본 1장이 수백 KB).
  expect(await rows.locator('img').first().evaluate(im => (im as HTMLImageElement).src.length)).toBeLessThan(30_000);
  expect(await reads()).toEqual([0, 3]);
  // 다시 열면 원본을 전혀 읽지 않는다.
  await page.reload();
  await expect(rows).toHaveCount(3);
  expect(await reads()).toEqual([0, 0]);
  await rows.first().click();
  await expect(page.locator('.dst').getByLabel('완성된 상세페이지').locator('img')).toHaveCount(2);
  expect(await reads()).toEqual([0, 1]);
  await page.locator('.dst-back').click();
  page.on('dialog', d => void d.accept());
  await page.locator('.detail-history-delete').first().click();
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(rows).toHaveCount(2);
  // 다른 탭에서 원본을 저장하면(표시가 바뀌면) 남아 있는 옛 요약을 쓰지 않는다.
  await page.evaluate(async scope => {
    const id = 'studio-' + '2'.repeat(16);
    const db = await new Promise<IDBDatabase>(ok => { const r = indexedDB.open('aiadcast-detail-studio', 1); r.onsuccess = () => ok(r.result); });
    const store = db.transaction('projects', 'readwrite').objectStore('projects');
    await new Promise<void>(ok => { const r = store.get([scope, id]); r.onsuccess = () => { r.result.plan.productName = '고친 텀블러'; store.put(r.result).onsuccess = () => ok(); }; });
    db.close(); localStorage.setItem('aiadcast.detail-studio-revision.' + id, 'other-tab');
  }, session.user.id);
  await page.reload();
  await expect(rows.first().locator('strong')).toHaveText('THERMA 고친 텀블러');
});
