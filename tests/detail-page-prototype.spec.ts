import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test, type Download, type Locator, type Page} from '@playwright/test';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import sharp from 'sharp';
import {mockSession, protectedScreen} from './helpers/authenticated-session';

const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: readFileSync(new URL(`./fixtures/detail-page/${name}`, import.meta.url)),
});

type ZipEntry = {name: string; bytes: Buffer};

function readStoreZip(zip: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (offset + 4 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    expect(offset + 30).toBeLessThanOrEqual(zip.length);
    const flags = zip.readUInt16LE(offset + 6);
    expect(flags & 0x0009, '암호화 및 데이터 디스크립터를 사용하지 않는다').toBe(0);
    expect(zip.readUInt16LE(offset + 8), 'ZIP 방식은 STORE').toBe(0);
    const size = zip.readUInt32LE(offset + 18);
    expect(zip.readUInt32LE(offset + 22)).toBe(size);
    const nameStart = offset + 30;
    const nameEnd = nameStart + zip.readUInt16LE(offset + 26);
    const start = nameEnd + zip.readUInt16LE(offset + 28);
    const end = start + size;
    expect(end).toBeLessThanOrEqual(zip.length);
    const name = zip.subarray(nameStart, nameEnd).toString('utf8');
    expect(name).toMatch(/^[a-z0-9.-]+$/);
    entries.push({name, bytes: zip.subarray(start, end)});
    offset = end;
  }
  expect(entries.length).toBeGreaterThan(0);
  expect(offset + 4).toBeLessThanOrEqual(zip.length);
  expect(zip.readUInt32LE(offset), '로컬 헤더 다음에 중앙 디렉터리가 온다').toBe(0x02014b50);
  return entries;
}

async function downloadZip(page: Page, button: Locator): Promise<ZipEntry[]> {
  const [download]: [Download, void] = await Promise.all([
    page.waitForEvent('download', {timeout: 90_000}),
    button.click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  const file = await download.path();
  if (!file) throw Error('ZIP 다운로드 파일을 읽을 수 없습니다.');
  // 검토용 결과물 보관(선택): DP_SAVE_DIR 를 주면 받은 zip 을 차례로 남긴다
  if (process.env.DP_SAVE_DIR && test.info().project.name === 'desktop') await download.saveAs(`${process.env.DP_SAVE_DIR}/${Date.now()}-${download.suggestedFilename()}`);
  return readStoreZip(readFileSync(file));
}

const imageOrder = ['00-full', '01-hero', '02-feature', '03-demo', '04-buy'];
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function assertPngBatch(entries: ZipEntry[]) {
  expect(entries.map(({name}) => {
    const match = /^aiadcast-detail-\d{12}-(\d{2}-[a-z]+)\.png$/.exec(name);
    expect(match, name).not.toBeNull();
    return match?.[1];
  })).toEqual(imageOrder);
  for (const {name, bytes} of entries) {
    expect(bytes.subarray(0, 8).equals(pngSignature), name).toBe(true);
  }
}

async function assertChangeInTitle(before: Buffer, after: Buffer) {
  const [a, b] = await Promise.all([before, after].map(bytes =>
    sharp(bytes).toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject: true}),
  ));
  const {width, height, channels} = a.info;
  expect({width: b.info.width, height: b.info.height}).toEqual({width, height});
  expect(channels).toBe(4);
  expect(b.info.channels).toBe(channels);

  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      if (
        a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] &&
        a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]
      ) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  expect(right, '제목 수정으로 바뀐 픽셀이 있어야 한다').toBeGreaterThanOrEqual(left);
  expect(bottom, '제목 수정으로 바뀐 픽셀이 있어야 한다').toBeGreaterThanOrEqual(top);
  expect(bottom + 1, JSON.stringify({left, top, right, bottom, width, height})).toBeLessThanOrEqual(height * 0.4);
}

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language', 'ko'));
  await protectedScreen(page, mockSession('detail-page-studio'));
});

test('4구간 무료 시제품: 순서 있는 PNG, 시연 영상과 대체 PNG, 제목 수정 픽셀 검사', async ({page, baseURL}) => {
  test.setTimeout(180_000);
  const paidPath = /^\/api\/(?:generations|detail-pages)(?:\/|$)/;
  const paidRequests: string[] = [];
  page.on('request', request => {
    if (paidPath.test(new URL(request.url()).pathname)) paidRequests.push(request.url());
  });
  const appOrigin = baseURL ? new URL(baseURL).origin : undefined;
  await page.route(/^https?:\/\//, route => {
    const url = new URL(route.request().url());
    if (paidPath.test(url.pathname) || (appOrigin && url.origin !== appOrigin)) return route.abort();
    return route.fallback();
  });

  try {
    await page.goto('/#detail-page');
    const studio = page.locator('.dps');
    await studio.getByRole('button', {name: '새 상세페이지', exact: true}).click();
    await expect(studio.getByRole('button', {name: /4구간 시제품/})).toBeVisible();
    await studio.getByLabel('상품명', {exact: true}).fill('국대화한 보온 텀블러');
    await studio.getByLabel('① 핵심 혜택 (한 문장)', {exact: true}).fill('아침에 담으면 저녁까지 따뜻하게');
    await studio.getByLabel('②③ 보여 줄 특징', {exact: true}).fill('돌려 여는 뚜껑');
    await studio.getByLabel('특징 설명 (선택)', {exact: true}).fill('뚜껑과 손잡이 모양을 가까이에서 확인할 수 있습니다.');
    await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
    await expect(studio.locator('.dps-photo')).toHaveCount(2);
    await studio.getByRole('button', {name: '무료 초안 만들기', exact: true}).click();

    const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
    const sections = preview.locator('section');
    await expect(sections).toHaveCount(4);
    for (const [i, name] of ['hero', 'feature', 'demo', 'buy'].entries()) {
      await expect(sections.nth(i)).toHaveAttribute('data-section', new RegExp(`(?:^|-)${name}$`));
    }

    await studio.getByRole('button', {name: /기능 시연/}).click();
    // 사진에서 뚜껑 버튼(주황색, 사진의 약 71%·29% 위치)을 눌러 확대할 곳으로 고른다
    const pick = studio.locator('.dps-demo-pick img');
    const box = (await pick.boundingBox())!;
    await pick.click({position: {x: box.width * 0.71, y: box.height * 0.29}});
    await expect(studio.locator('.dps-demo-pick i')).toHaveAttribute('style', /left: 7[0-2]%/);
    await studio.locator('.dps-blocks button.dps-block').filter({hasText: '첫 화면'}).click();

    const title = studio.locator('.dps-block-editor label').filter({hasText: /^제목/}).locator('textarea');
    await expect(title).toBeVisible();
    const original = '국대화한 보온 텀블러';
    await title.fill(original);
    await expect(sections.first()).toContainText(original);

    const pngButton = studio.getByRole('button', {name: 'PNG 받기', exact: true});
    const before = await downloadZip(page, pngButton);
    assertPngBatch(before);

    await studio.getByRole('button', {name: /기능 시연/}).click();
    const motion = await downloadZip(page, studio.getByRole('button', {name: '이 구역 영상', exact: true}));
    expect(motion).toHaveLength(2);
    const videos = motion.filter(({name}) => /\.(mp4|webm)$/.test(name));
    const stills = motion.filter(({name}) => /-still\.png$/.test(name));
    expect(videos).toHaveLength(1);
    expect(stills).toHaveLength(1);
    const [video] = videos;
    const [still] = stills;
    expect(video.name).toMatch(/^aiadcast-detail-\d{12}-demo\.(mp4|webm)$/);
    expect(video.bytes.length).toBeGreaterThan(20 * 1024);
    expect(still.name).toBe(video.name.replace(/\.(mp4|webm)$/, '-still.png'));
    expect(still.bytes.equals(before[3].bytes), '영상 대체 이미지는 같은 구역의 정지 모드 PNG').toBe(true);
    // 영상이 실제로 움직이는지: 시작(0.3초)과 확대 구간(2.3초) 프레임이 달라야 한다
    const ffmpeg = spawnSync('ffmpeg', ['-version']);
    if (ffmpeg.status === 0) {
      const dir = mkdtempSync(join(tmpdir(), 'dp-motion-'));
      const file = join(dir, video.name);
      writeFileSync(file, video.bytes);
      const frame = (t: string) => spawnSync('ffmpeg', ['-v', 'error', '-ss', t, '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '86x130', '-']).stdout;
      const [a, b] = [frame('0.3'), frame('2.3')];
      let diff = 0; for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
      expect(diff / a.length, '시연 영상 프레임이 움직여야 한다').toBeGreaterThan(4);
    }

    await studio.locator('.dps-blocks button.dps-block').filter({hasText: '첫 화면'}).click();
    await expect(title).toHaveValue(original);
    const edited = original.replace('국대화한', '극대화한');
    await title.fill(edited);
    await expect(sections.first()).toContainText(edited);
    const after = await downloadZip(page, pngButton);
    assertPngBatch(after);

    // 00-full에는 수정한 hero도 포함된다. 수정하지 않은 개별 구역만 바이트 비교한다.
    for (const i of [2, 3, 4]) {
      expect(after[i].bytes.equals(before[i].bytes), imageOrder[i]).toBe(true);
    }
    await assertChangeInTitle(before[1].bytes, after[1].bytes);
  } finally {
    expect(paidRequests, '무료 시제품에서 유료 API 요청이 없어야 한다').toEqual([]);
  }
});
