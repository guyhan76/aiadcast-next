import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test, type Page} from '@playwright/test';
import sharp from 'sharp';
import {mockSession, protectedScreen} from './helpers/authenticated-session';

// 카드형 상세페이지: 사진·이름 → 자동 생성 미리보기 → 저장 하나. 유료 요청 없음.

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
  await studio.getByLabel('상세설명').fill('오후까지 따뜻하게\n이중 진공 구조라 아침에 담은 커피가 오후까지 따뜻해요.\n한 손으로 딸깍\n가격은 29,800원이에요.');
  await studio.getByLabel(/추가요청/).fill('깔끔하게 해 주세요. 무료배송을 넣어 주세요.');
  // 가이드는 접혀 있고 펼치면 예시가 보인다.
  await studio.getByText('더 좋은 결과를 위한 예시 가이드').click();
  await expect(studio.locator('.input-example-guide')).toContainText('텀블러 예시 · 가상 상품');
  await studio.getByRole('button', {name: '자동으로 만들기'}).click();
  return {studio, paid};
}

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-card-studio'));
});

test('사진과 이름만으로 카드가 만들어지고, 글자를 눌러 고치고, 분위기를 바꾼다', async ({page}) => {
  const {studio, paid} = await start(page);
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(preview.locator('section[data-card]')).toHaveCount(3);
  await expect(preview.locator('section[data-card="hero"]')).toContainText('오후까지 따뜻하게');
  await expect(preview.locator('section[data-card="hero"]')).toContainText('이중 진공 구조라');
  await expect(preview.locator('section[data-card="detail-1"]')).toContainText('한 손으로 딸깍');
  await expect(preview.locator('section[data-card="buy"]')).toContainText('29,800원');
  await expect(preview.locator('section[data-card="buy"]')).toContainText('무료배송');
  // 사진은 자르지 않는다(contain).
  expect(await preview.locator('section[data-card="hero"] img').evaluate(el => getComputedStyle(el).objectFit)).toBe('contain');

  await preview.locator('section[data-card="detail-1"]').click();
  const sheet = page.getByRole('dialog', {name: /상세 1 고치기/});
  await sheet.getByLabel(/강조 문구/).fill('원터치 뚜껑');
  await sheet.getByRole('button', {name: '완료'}).click();
  await expect(preview.locator('section[data-card="detail-1"]')).toContainText('원터치 뚜껑');

  await studio.getByRole('radio', {name: '고급스럽게'}).click();
  await expect(studio.getByRole('radio', {name: '고급스럽게'})).toHaveAttribute('aria-checked', 'true');
  await expect(preview.locator('body')).toHaveCSS('background-color', 'rgb(15, 23, 42)');

  // 이 기기에 보관되어 다시 열린다.
  await studio.getByRole('button', {name: '입력으로 돌아가기'}).click();
  await expect(studio.getByText('최근 만든 상세페이지')).toBeVisible();
  await studio.getByRole('button', {name: /보온 텀블러 500ml/}).first().click();
  await expect(preview.locator('section[data-card="detail-1"]')).toContainText('원터치 뚜껑');
  await studio.getByRole('button', {name: '입력으로 돌아가기'}).click();
  await expect(studio.getByLabel('상세설명')).toHaveValue(/오후까지 따뜻하게/);
  expect(paid).toEqual([]);
});

test('저장 하나로 긴 이미지·카드 이미지·영상을 앱 저장 규칙 이름으로 받는다', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', '내보내기는 데스크톱 한 번만 확인한다');
  test.setTimeout(240_000);
  const {studio, paid} = await start(page);
  await studio.getByRole('button', {name: '저장하기'}).click();
  const sheet = page.getByRole('dialog', {name: '저장하기'});
  const [download] = await Promise.all([page.waitForEvent('download', {timeout: 200_000}), sheet.getByRole('button', {name: '파일로 받기'}).click()]);
  const path = await download.path();
  if (process.env.DP_SAVE_DIR) await download.saveAs(`${process.env.DP_SAVE_DIR}/cards.zip`);
  const entries = readStoreZip(readFileSync(path!));
  const names = entries.map(e => e.name);
  for (const n of names) expect(n).toMatch(nativeName);
  expect(names.map(n => n.slice(18))).toEqual(['01.jpg', '02.png', '03.png', '04.png', expect.stringMatching(/^00\.(mp4|webm)$/)]);
  expect(new Set(names.map(n => n.slice(9, 17))).size).toBe(1);

  const long = await sharp(entries[0].bytes).metadata();
  expect({w: long.width, h: long.height}).toEqual({w: 860, h: 1528 * 3});
  for (const e of entries.slice(1, 4)) {
    const m = await sharp(e.bytes).metadata();
    expect({w: m.width, h: m.height}).toEqual({w: 860, h: 1528});
  }
  // 영상: 카드 3장 × 3초, 720×1280, 시간에 따라 화면이 바뀐다.
  const dir = mkdtempSync(join(tmpdir(), 'dcs-'));
  const video = join(dir, entries[4].name);
  writeFileSync(video, entries[4].bytes);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', video], {encoding: 'utf8'});
  expect(probe.stdout.trim()).toBe('720,1280');
  const frame = (t: number) => {
    const out = join(dir, `f${t}.png`);
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', video, '-frames:v', '1', out]);
    return sharp(out).resize(72, 128).raw().toBuffer();
  };
  const [a, b, c] = await Promise.all([frame(0.1), frame(1.5), frame(4.5)]);
  const diff = (x: Buffer, y: Buffer) => x.reduce((n, v, i) => n + Math.abs(v - y[i]), 0) / x.length;
  expect(diff(a, b), '첫 카드 글자가 올라온다').toBeGreaterThan(2);
  expect(diff(b, c), '다음 카드로 넘어간다').toBeGreaterThan(8);
  await expect(page.locator('.dcs-notice')).toContainText('압축 파일');
  expect(paid).toEqual([]);
});

test('AI로 만들기: 서버가 쓴 문구로 카드가 채워지고, 크레딧 안내가 보인다', async ({page}) => {
  const requests: unknown[] = [];
  await page.route('**/api/status', async route => {
    await route.fulfill({json: {generation: {enabled: true}, wallet: {available: 20, reserved: 0, credits: {available: 20, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}}});
  });
  await page.route('**/api/detail-pages/plans**', async route => {
    if (route.request().method() === 'POST') requests.push(route.request().postDataJSON());
    await route.fulfill({json: {requestId: 'x', state: 'completed', charged: true, credits: 5, page: {
      mood: 'warm',
      cards: [
        {kind: 'hero', photo: 'p1', title: '출근길 커피,', highlight: '오후까지 따뜻하게', sub: '아침에 담은 온도를 지켜요'},
        {kind: 'detail', photo: 'p2', title: '뚜껑은', highlight: '한 손으로 딸깍', sub: '원터치라 편해요'},
        {kind: 'grid', photo: '', title: '함께 드려요', highlight: '', sub: '', items: [{label: '세척솔', text: ''}, {label: '실리콘 패킹', text: '여분 1개'}]},
        {kind: 'buy', photo: 'p1', title: '매일 쓰는 컵이니까', highlight: '하나쯤은 제대로', sub: ''},
      ],
      buy: {price: '29,800원', badge: '무료배송', note: ''},
      spelling: [{text: '패킹', suggestion: '패킹(고무)'}],
    }}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('아침에 담은 커피가 오후까지 따뜻해요. 가격 29,800원');
  await studio.getByRole('button', {name: 'AI로 만들기 · 5크레딧'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(preview.locator('section[data-card="hero"]')).toContainText('출근길 커피,');
  await expect(preview.locator('section[data-card="detail-1"]')).toContainText('한 손으로 딸깍');
  await expect(preview.locator('section[data-card="buy"]')).toContainText('무료배송');
  await expect(preview.locator('section.k-grid')).toContainText('실리콘 패킹');
  // 맞춤법 제안은 누를 때만 고친다.
  await expect(studio.locator('.dcs-spell')).toContainText('패킹(고무)');
  await studio.locator('.dcs-spell').getByRole('button', {name: '고치기'}).click();
  await expect(preview.locator('section.k-grid')).toContainText('실리콘 패킹(고무)');
  await expect(studio.locator('.dcs-spell')).toHaveCount(0);
  await expect(studio.getByRole('radio', {name: '따뜻하게'})).toHaveAttribute('aria-checked', 'true');
  await expect(studio.locator('.dcs-notice')).toContainText('5크레딧 사용');
  const sent = requests[0] as {request: {mode: string; photos: {src: string}[]}; expectedCredits: number};
  expect(sent.request.mode).toBe('cards');
  expect(sent.expectedCredits).toBe(5);
  expect(sent.request.photos).toHaveLength(2);
  expect(sent.request.photos[0].src).toMatch(/^data:image\/jpeg;base64,/);
});

/** 글자가 빽빽한 완성 상세페이지 캡처를 흉내 낸 그림(저작권 있는 실제 캡처 대신). */
async function textCapture() {
  const rows = Array.from({length: 26}, (_, i) => `<text x="40" y="${80 + i * 46}" font-size="30" font-family="sans-serif" fill="#fff">한국인 여성 대상 인체적용시험 완료 +32% 피부 치밀도 ${i}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="860" height="1300"><rect width="860" height="1300" fill="#0b1f4d"/>${rows}</svg>`;
  return {name: 'capture.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer()};
}

test('캡처 안내·잘라 쓰기, 사진과 문구 맞추기, 목록 구역', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), await textCapture()]);
  await expect(studio.locator('.dcs-capture')).toContainText('글자가 많은 캡처 사진이 1장');
  await expect(studio.locator('.dcs-thumb.warn')).toHaveCount(1);
  await studio.locator('.dcs-capture').getByRole('button', {name: '잘라 쓰기'}).click();
  const crop = page.getByRole('dialog', {name: '사진 잘라 쓰기'});
  await crop.getByLabel('아래 자르기').fill('40');
  await crop.getByRole('button', {name: '이 부분만 쓰기'}).click();
  await expect(crop).toHaveCount(0);
  await expect(studio.locator('.dcs-capture')).toHaveCount(0);
  const ratio = await studio.locator('.dcs-thumb img').nth(1).evaluate((el: HTMLImageElement) => el.naturalHeight / el.naturalWidth);
  expect(ratio).toBeLessThan(1.0);

  await studio.getByLabel('상품/서비스명').fill('랑콤 제니피끄 세럼, 50ml, 1개');
  await studio.getByLabel('상세설명').fill('민감성 피부 사용\n빠르게 흡수되는 고밀도 세럼 텍스처예요.\n주요 성분: 베타글루칸, 히알루론산, 감초 뿌리\n저자극 마일드 포뮬라\n가볍게 마무리');
  await studio.getByRole('button', {name: '자동으로 만들기'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(preview.locator('section[data-card="hero"] .spec')).toHaveText('50ml · 1개');
  await expect(preview.locator('section[data-card="hero"] .t')).not.toContainText('50ml');
  await expect(preview.locator('body')).not.toContainText('자세히 보면');
  await expect(preview.locator('section.k-grid')).toContainText('감초 뿌리');

  const pairs = studio.locator('.dcs-pairs');
  await expect(pairs).toBeVisible();
  await expect(pairs.locator('.dcs-unused')).toHaveCount(0);
  await expect(pairs.getByLabel('상세 1 문구 고르기')).toHaveValue('1');
  await pairs.getByLabel('상세 1 문구 고르기').selectOption({label: '가볍게 마무리'});
  await expect(preview.locator('section[data-card="detail-1"]')).toContainText('가볍게 마무리');
  await expect(pairs.locator('.dcs-unused')).toContainText('저자극 마일드 포뮬라');
  await pairs.locator('.dcs-unused').getByRole('button', {name: '구역으로'}).click();
  await expect(preview.locator('section.k-detail').last()).toContainText('저자극 마일드 포뮬라');
  await expect(pairs.locator('.dcs-unused')).toHaveCount(0);

  await studio.getByRole('button', {name: '체크 목록'}).click();
  const sheet = page.getByRole('dialog', {name: /체크 목록 고치기/});
  await sheet.getByLabel('제목').fill('이런 점을 확인했어요');
  await sheet.getByLabel('항목 1', {exact: true}).fill('무향');
  await sheet.getByLabel('항목 2', {exact: true}).fill('저자극 테스트 완료');
  await sheet.getByRole('button', {name: '완료'}).click();
  await expect(preview.locator('section.k-checks')).toContainText('저자극 테스트 완료');
  // 360px 화면에서 가로로 넘치지 않는다.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
