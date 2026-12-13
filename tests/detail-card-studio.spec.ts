import {readFileSync} from 'node:fs';
import {expect, test, type Page} from '@playwright/test';
import sharp from 'sharp';
import {mockSession, protectedScreen} from './helpers/authenticated-session';

// 상세페이지: 사진·이름·설명 → 상세페이지 엔진 미리보기(누르면 글자 고치기·구역 빼기) → 저장 하나.

const png = (name: string) => ({name, mimeType: 'image/png', buffer: readFileSync(new URL(`./fixtures/detail-page/${name}`, import.meta.url))});

function readStoreZip(zip: Buffer) {
  const entries: {name: string; bytes: Buffer}[] = [];
  let offset = 0;
  while (offset + 4 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18);
    const nameStart = offset + 30, nameEnd = nameStart + zip.readUInt16LE(offset + 26);
    const start = nameEnd + zip.readUInt16LE(offset + 28);
    entries.push({name: zip.subarray(nameStart, nameEnd).toString('utf8'), bytes: zip.subarray(start, start + size)});
    offset = start + size;
  }
  return entries;
}

// Android 앱 저장 규칙(ExportPolicy.batchMime)과 같은 이름이어야 한다.
const nativeName = /^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/;

async function start(page: Page) {
  const paid: string[] = [];
  page.on('request', r => { if (/\/api\/(?:generations|detail-pages)/.test(new URL(r.url()).pathname)) paid.push(r.url()); });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await expect(studio.getByRole('heading', {name: '상세페이지 만들기'})).toBeVisible();
  await expect(studio.getByRole('button', {name: '자동으로 만들기'})).toBeDisabled();
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
  await expect(studio.locator('.dcs-thumb')).toHaveCount(2);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('오후까지 따뜻하게 지켜 줘요\n원터치 뚜껑이라 한 손으로 열어요\n구성: 텀블러, 세척솔\n가격은 29,800원이에요.');
  await studio.getByLabel(/추가요청/).fill('깔끔하게 해 주세요. 무료배송을 넣어 주세요.');
  // 가이드는 접혀 있고 펼치면 예시가 보인다.
  await studio.getByText('더 좋은 결과를 위한 예시 가이드').click();
  await expect(studio.locator('.input-example-guide')).toContainText('텀블러 예시 · 가상 상품');
  await studio.getByRole('button', {name: '자동으로 만들기'}).click();
  return {studio, paid};
}

const sectionOf = (preview: ReturnType<Page['frameLocator']>, id: string) => preview.locator(`section[data-section$="-${id}"]`);

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-card-studio'));
});

test('무료 초안: 상세페이지 엔진으로 만들고, 눌러서 글자를 고치고, 구역을 뺀다', async ({page}) => {
  const {studio, paid} = await start(page);
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  // 사진 2장: 첫 화면 → 선택 이유(남은 사진) → 상품 정보 → 구매 → 마무리. 후기 빈 칸은 없다.
  await expect(preview.locator('section[data-section]')).toHaveCount(5);
  await expect(sectionOf(preview, 'hero')).toContainText('보온 텀블러');
  await expect(sectionOf(preview, 'hero')).toContainText('오후까지 따뜻하게');
  await expect(sectionOf(preview, 'features')).toContainText('원터치 뚜껑이라');
  await expect(sectionOf(preview, 'spec')).toContainText('텀블러, 세척솔');
  await expect(sectionOf(preview, 'buy')).toContainText('29,800');
  await expect(sectionOf(preview, 'buy')).toContainText('무료배송');
  await expect(preview.locator('section[data-section$="-reviews"]')).toHaveCount(0);
  // 추가요청 '깔끔하게' → 밝은 테마
  await expect(preview.locator('section[data-section$="-hero"]')).toBeVisible();

  await sectionOf(preview, 'features').click();
  const sheet = page.getByRole('dialog', {name: '선택 이유 고치기'});
  await expect(sheet.getByLabel('제목')).not.toHaveValue(/\[\[/);
  await sheet.getByLabel('이유 1').fill('원터치 뚜껑');
  await sheet.getByRole('button', {name: '완료'}).click();
  await expect(sectionOf(preview, 'features')).toContainText('원터치 뚜껑');

  await sectionOf(preview, 'outro').click();
  await page.getByRole('dialog', {name: '마무리 고치기'}).getByRole('button', {name: '이 구역 빼기'}).click();
  await expect(preview.locator('section[data-section]')).toHaveCount(4);
  // 첫 화면은 뺄 수 없다.
  await sectionOf(preview, 'hero').click();
  await expect(page.getByRole('dialog', {name: '첫 화면 고치기'}).getByRole('button', {name: '이 구역 빼기'})).toHaveCount(0);
  await page.getByRole('dialog', {name: '첫 화면 고치기'}).getByRole('button', {name: '닫기'}).click();

  // 이 기기에 보관되어 다시 열린다.
  await studio.getByRole('button', {name: '입력으로 돌아가기'}).click();
  await expect(studio.getByText('최근 만든 상세페이지')).toBeVisible();
  await studio.getByRole('button', {name: /보온 텀블러 500ml/}).first().click();
  await expect(sectionOf(preview, 'features')).toContainText('원터치 뚜껑');
  await expect(preview.locator('section[data-section]')).toHaveCount(4);
  await studio.getByRole('button', {name: '입력으로 돌아가기'}).click();
  await expect(studio.getByLabel('상세설명')).toHaveValue(/오후까지 따뜻하게/);
  // 360px 화면에서 가로로 넘치지 않는다.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(paid).toEqual([]);
});

test('저장 하나로 쇼핑몰용 긴 이미지와 구역별 이미지를 앱 저장 규칙 이름으로 받는다', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', '내보내기는 데스크톱 한 번만 확인한다');
  test.setTimeout(120_000);
  const {studio, paid} = await start(page);
  const [download] = await Promise.all([page.waitForEvent('download', {timeout: 100_000}), studio.getByRole('button', {name: '이미지로 받기'}).click()]);
  const path = await download.path();
  if (process.env.DP_SAVE_DIR) await download.saveAs(`${process.env.DP_SAVE_DIR}/detail.zip`);
  const entries = readStoreZip(readFileSync(path!));
  const names = entries.map(e => e.name);
  for (const n of names) expect(n).toMatch(nativeName);
  expect(names.map(n => n.slice(18))).toEqual(['00.jpg', '01.jpg', '02.jpg', '03.jpg', '04.jpg', '05.jpg']);
  expect(new Set(names.map(n => n.slice(9, 17))).size).toBe(1);
  const metas = await Promise.all(entries.map(e => sharp(e.bytes).metadata()));
  for (const m of metas) expect(m.width).toBe(860);
  // 첫 장은 구역을 이어 붙인 긴 이미지다.
  expect(Math.abs((metas[0].height ?? 0) - metas.slice(1).reduce((n, m) => n + (m.height ?? 0), 0))).toBeLessThanOrEqual(names.length);
  await expect(page.locator('.dcs-notice')).toContainText('압축 파일');
  expect(paid).toEqual([]);
});

test('AI로 만들기: 서버가 검수한 상세페이지가 원래 사진으로 보이고, 크레딧 안내가 나온다', async ({page}) => {
  const requests: unknown[] = [];
  await page.route('**/api/status', async route => {
    await route.fulfill({json: {generation: {enabled: true}, wallet: {available: 20, reserved: 0, credits: {available: 20, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}}});
  });
  const small = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  await page.route('**/api/detail-pages/plans**', async route => {
    if (route.request().method() === 'POST') requests.push(route.request().postDataJSON());
    await route.fulfill({json: {requestId: 'x', state: 'completed', charged: true, credits: 5, page: {
      version: 1, projectId: 'dp-ai', theme: 'paper-mint',
      images: [{id: 'p1', src: small, role: 'original', alt: '텀블러'}, {id: 'p2', src: small, role: 'original', alt: '뚜껑'}],
      blocks: [
        {id: 'hero', type: 'hero', variant: 'studio', image: 'p1', title: ['출근길 커피,', '[[오후까지 따뜻하게]]'], lead: ['아침에 담은 온도를 지켜요']},
        {id: 'feature-1', type: 'feature', num: 1, image: 'p2', title: ['뚜껑은', '한 손으로 딸깍'], lead: ['원터치라 운전 중에도 편해요']},
        {id: 'spec', type: 'spec', title: ['상품 정보']},
        {id: 'buy', type: 'buy', title: ['매일 쓰는 컵이니까']},
      ],
      product: {id: 'dp-ai', name: '보온 텀블러 500ml', category: 'living', facts: [{key: 'f1', label: '구성', value: '텀블러, 세척솔', source: '판매자 입력'}], reviews: [],
        offer: {price: 29800, delivery: '무료배송', badge: '무료배송', url: null, policies: []}},
    }}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('아침에 담은 커피가 오후까지 따뜻해요.\n구성: 텀블러, 세척솔\n가격은 29,800원이에요.');
  await studio.getByRole('button', {name: '만들기 · 5크레딧'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(sectionOf(preview, 'hero')).toContainText('출근길 커피,');
  await expect(sectionOf(preview, 'feature-1')).toContainText('한 손으로 딸깍');
  await expect(sectionOf(preview, 'buy')).toContainText('무료배송');
  // 서버에는 줄인 사진을 보내고, 결과에는 원래 사진을 다시 넣는다.
  expect(await sectionOf(preview, 'hero').locator('img').first().getAttribute('src')).not.toBe(small);
  await expect(studio.locator('.dcs-notice')).toContainText('5크레딧 사용');
  const sent = requests[0] as {request: {description: string[]; facts: {label: string; value: string}[]; offer: {price: number}; photos: {src: string}[]}; expectedCredits: number};
  expect(sent.expectedCredits).toBe(5);
  expect(sent.request.description).toEqual(['아침에 담은 커피가 오후까지 따뜻해요.']);
  expect(sent.request.facts).toEqual([expect.objectContaining({label: '구성', value: '텀블러, 세척솔'})]);
  expect(sent.request.offer.price).toBe(29800);
  expect(sent.request.photos).toHaveLength(2);
  expect(sent.request.photos[0].src).toMatch(/^data:image\/jpeg;base64,/);
});

/** 글자가 빽빽한 완성 상세페이지 캡처를 흉내 낸 그림(저작권 있는 실제 캡처 대신). */
async function textCapture() {
  const rows = Array.from({length: 26}, (_, i) => `<text x="40" y="${80 + i * 46}" font-size="30" font-family="sans-serif" fill="#fff">한국인 여성 대상 인체적용시험 완료 +32% 피부 치밀도 ${i}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="860" height="1300"><rect width="860" height="1300" fill="#0b1f4d"/>${rows}</svg>`;
  return {name: 'capture.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer()};
}

test('글자 있는 사진은 막지 않고 자르지 않은 상세 이미지로 들어간다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png'), await textCapture()]);
  await expect(studio.locator('.dcs-capture')).toContainText('글자 있는 사진 1장은 자르지 않고 그대로 넣어요');
  await expect(studio.locator('.dcs-capture')).not.toHaveAttribute('role', 'alert');
  await studio.getByLabel('상품/서비스명').fill('제니피끄 세럼 50ml');
  await studio.getByLabel('상세설명').fill('고밀도 세럼이 빠르게 흡수돼요\n민감성 피부도 사용할 수 있어요');
  await studio.getByRole('button', {name: '자동으로 만들기'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  const panel = sectionOf(preview, 'panel-1');
  await expect(panel).toHaveCount(1);
  // 원래 비율 그대로(860×1300), 위에 얹은 글자 없음
  await expect(panel).toContainText('상세 정보');
  const box = await panel.locator('img').evaluate((el: HTMLImageElement) => {
    const head = el.parentElement!.querySelector('.panel-head')!.getBoundingClientRect();
    return {ratio: el.clientHeight / el.clientWidth, below: el.getBoundingClientRect().top >= head.bottom - 1, position: getComputedStyle(el).position};
  });
  expect(Math.abs(box.ratio - 1300 / 860)).toBeLessThan(0.02);
  expect(box).toMatchObject({below: true, position: 'static'});
  await expect(sectionOf(preview, 'features').locator('img')).toHaveCount(1);
});

test('글자 있는 사진은 잘라도 다시 판별하고(메뉴만 자른 캡처는 상세 이미지), 이름표 줄은 상품 정보 표로 들어간다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png'), await textCapture()]);
  await studio.locator('.dcs-capture').getByRole('button', {name: '사진 자르기'}).click();
  const crop = page.getByRole('dialog', {name: '사진 잘라 쓰기'});
  await crop.getByLabel('아래 자르기').fill('40');
  await crop.getByRole('button', {name: '이 부분만 쓰기'}).click();
  await expect(crop).toHaveCount(0);
  // 남은 부분도 글자뿐이라 여전히 상세 이미지로 들어간다.
  await expect(studio.locator('.dcs-capture')).toContainText('글자 있는 사진 1장');
  const ratio = await studio.locator('.dcs-thumb img').nth(2).evaluate((el: HTMLImageElement) => el.naturalHeight / el.naturalWidth);
  expect(ratio).toBeLessThan(1.0);

  await studio.getByLabel('상품/서비스명').fill('제니피끄 세럼 50ml');
  await studio.getByLabel('상세설명').fill('고밀도 세럼이 빠르게 흡수돼요\n민감성 피부도 사용할 수 있어요\n주요 성분: 베타글루칸, 히알루론산, 감초 뿌리');
  await studio.getByRole('button', {name: '자동으로 만들기'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(sectionOf(preview, 'spec')).toContainText('감초 뿌리');
  await expect(sectionOf(preview, 'features')).toContainText('민감성 피부도');
  await expect(preview.locator('body')).not.toContainText('자세히 보면');
  await expect(sectionOf(preview, 'panel-1')).toContainText('상세 정보');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
