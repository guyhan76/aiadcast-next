import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect, test, type Page} from '@playwright/test';
import sharp from 'sharp';
import {draftFromInput} from '../src/detail-page/draft';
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

// Deterministic response for editor/export tests. Production never falls back
// to this fixture and must request the authenticated AI service.
const fixtureStatus = {generation:{enabled:true}, wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:0},detailPagePlan:{available:true,credits:5}};
function confirmed(r: {requestId:string; productName:string; category:string; photos:Parameters<typeof draftFromInput>[0]['photos']; description?:string[]; facts:{label:string;value:string}[]; offer:{price:number|null;delivery:string|null;badge:string|null}}) {
  const draft = draftFromInput({name:r.productName,category:r.category.split('/').at(-1) as Parameters<typeof draftFromInput>[0]['category'],
    photos:r.photos,points:r.description??[],facts:r.facts,...r.offer},r.requestId);
  return {requestId:r.requestId,state:'completed',charged:true,credits:5,page:draft};
}
// Android 앱 저장 규칙(ExportPolicy.batchMime)과 같은 이름이어야 한다.
const nativeName = /^aiadcast-[0-9a-f]{8}-[0-9]{2}\.(png|jpg|webp|mp4|webm)$/;

async function start(page: Page) {
  const paid: string[] = [];
  page.on('request', r => { if (/\/api\/(?:generations|detail-pages)/.test(new URL(r.url()).pathname)) paid.push(r.url()); });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await expect(studio.getByRole('heading', {name: '상세페이지 만들기'})).toBeVisible();
  await expect(studio.getByRole('button', {name: 'AI로 완성하기 · 5크레딧'})).toBeDisabled();
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png')]);
  await expect(studio.locator('.dcs-thumb')).toHaveCount(2);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('오후까지 따뜻하게 지켜 줘요\n원터치 뚜껑이라 한 손으로 열어요\n구성: 텀블러, 세척솔\n가격은 29,800원이에요.');
  await studio.getByLabel(/추가요청/).fill('깔끔하게 해 주세요. 무료배송을 넣어 주세요.');
  // 가이드는 접혀 있고 펼치면 예시가 보인다.
  await studio.getByText('더 좋은 결과를 위한 예시 가이드').click();
  await expect(studio.locator('.input-example-guide')).toContainText('텀블러 예시 · 가상 상품');
  await studio.getByRole('button', {name: 'AI로 완성하기 · 5크레딧'}).click();
  return {studio, paid};
}

const sectionOf = (preview: ReturnType<Page['frameLocator']>, id: string) => preview.locator(`section[data-section$="-${id}"]`);

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => { localStorage.setItem('aiadcast.ui-language', 'ko'); localStorage.setItem('aiadcast.detail-page.legacy-test', '1'); });
  await protectedScreen(page, mockSession('detail-card-studio'));
  await page.route('**/api/membership/detail-pages',route=>route.fulfill({json:{pages:[]}}));
  await page.route('**/api/status',route=>route.fulfill({json:fixtureStatus}));
  await page.route('**/api/detail-pages/plans',route=>{
    const r = route.request().postDataJSON().request;
    return route.fulfill({json:r.checkOnly
      ? {requestId:r.requestId,state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:null}}
      : confirmed(r)});
  });
});

test('AI 기획 결과를 상세페이지 엔진으로 만들고, 눌러서 글자를 고치고, 구역을 뺀다', async ({page}) => {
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
  await expect(studio.getByText('최근 만든 상세페이지')).toHaveCount(0);
  await page.goto('/#projects?media=detail');
  await page.locator('.detail-history-open').filter({hasText:'보온 텀블러 500ml'}).first().click();
  await expect(sectionOf(preview, 'features')).toContainText('원터치 뚜껑');
  await expect(preview.locator('section[data-section]')).toHaveCount(4);
  await studio.getByRole('button', {name: '입력 고치고 다시 만들기'}).click();
  await expect(studio.getByLabel('상세설명')).toHaveValue(/오후까지 따뜻하게/);
  // 360px 화면에서 가로로 넘치지 않는다.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(paid.map(url=>new URL(url).pathname)).toEqual(['/api/detail-pages/plans']);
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
  expect(paid.map(url=>new URL(url).pathname)).toEqual(['/api/detail-pages/plans']);
});

test('AI로 만들기: 서버가 검수한 상세페이지가 원래 사진으로 보이고, 크레딧 안내가 나온다', async ({page}) => {
  const requests: unknown[] = [];
  await page.route('**/api/status', async route => {
    await route.fulfill({json: {generation: {enabled: true}, wallet: {available: 20, reserved: 0, credits: {available: 20, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}}});
  });
  const small = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  await page.route('**/api/detail-pages/plans**', async route => {
    if (route.request().method() === 'POST') requests.push(route.request().postDataJSON());
    await route.fulfill({json: {requestId: route.request().postDataJSON().request.requestId, state: 'completed', charged: true, credits: 5, page: {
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
  await studio.getByRole('button', {name: 'AI로 완성하기 · 5크레딧'}).click();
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

test('AI로 완성하기: 연출 장면 4장을 하나씩 만든 뒤 장면으로 기획을 요청하고 25크레딧을 안내한다', async ({page}) => {
  const small = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  const raw = Buffer.from(small.split(',')[1], 'base64');
  const sha256 = createHash('sha256').update(raw).digest('hex');
  const scenes: {requestId: string; brief: string}[] = [], plans: unknown[] = [];
  let failOnce = true;
  await page.route('**/api/status', route => route.fulfill({json: {generation: {enabled: true, creditQuote: {unit: 'credit-v2', amount: 5, policy: 'delivered-2026-10-18'}}, wallet: {available: 40, reserved: 0, credits: {available: 40, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}}}));
  await page.route('**/api/generations**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/accept')) return route.fulfill({json: {ok: true}});
    const body = route.request().postDataJSON() as {requestId: string; request: {brief: string}};
    // 두 번째 장면은 한 번 실패한다: 차감 없이 건너뛰고 나머지를 만든다.
    if (scenes.length === 1 && failOnce) { failOnce = false; scenes.push({requestId: body.requestId, brief: ''}); return route.fulfill({status: 502, json: {error: {code: 'PROVIDER_FAILED', message: 'x'}}}); }
    expect(body.request).toMatchObject({specifications:[]});
    scenes.push({requestId: body.requestId, brief: body.request.brief});
    await route.fulfill({status: 202, json: {job: {id: 'job' + scenes.length, projectId: 'p', state: 'ready', mode: 'creative', sourceHash: null, createdAt: '', model: '', errorCode: null, artifactId: sha256, artifact: {id: sha256, sha256, dataUrl: small, width: 1, height: 1, role: 'creative'}}}});
  });
  await page.route('**/api/detail-pages/plans**', async route => {
    const sent = route.request().postDataJSON() as {request: {photos: {id: string; role: string}[]}};
    if ('checkOnly' in sent.request && sent.request.checkOnly) {
      expect(sent.request).toMatchObject({category:'detail2/living'});
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:null}}});
    }
    plans.push(sent);
    const scene = sent.request.photos.filter(p => p.role === 'scene').map(p => p.id);
    await route.fulfill({json: {requestId: route.request().postDataJSON().request.requestId, state: 'completed', charged: true, credits: 5, page: {
      version: 1, projectId: 'dp-ai', theme: 'paper-mint',
      images: sent.request.photos.map(p => ({id: p.id, src: small, role: p.role, alt: '사진'})),
      blocks: [
        {id: 'hero', type: 'hero', variant: 'scene', image: scene[0], title: ['출근길 커피,', '[[오후까지 따뜻하게]]'], lead: ['아침에 담은 온도를 지켜요']},
        {id: 'buy', type: 'buy', title: ['매일 쓰는 컵이니까']},
      ],
      product: {id: 'dp-ai', name: '보온 텀블러 500ml', category: 'living', facts: [], reviews: [], offer: {price: null, delivery: null, badge: null, url: null, policies: []}},
    }}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('아침에 담은 커피가 오후까지 따뜻해요.');
  await studio.getByLabel(/추가요청/).fill('30대 직장인 모델로 고급스럽게');
  await studio.getByRole('button', {name: 'AI로 완성하기 · 25크레딧'}).click();
  await expect(studio.locator('.dcs-notice')).toContainText('장면 이미지 3장');
  await expect(studio.locator('.dcs-notice')).toContainText('20크레딧 사용');
  await expect(studio.locator('.dcs-notice')).toContainText('1장은 만들지 못해 차감하지 않았어요');
  expect(scenes).toHaveLength(4);
  expect(new Set(scenes.map(s => s.requestId)).size).toBe(4);
  expect(scenes.filter(s => s.brief).every(s => s.brief.includes('30대 직장인 모델로 고급스럽게'))).toBe(true);
  const sent = plans[0] as {request: {photos: {role: string}[]}};
  expect(sent.request.photos.map(p => p.role)).toEqual(['original', 'scene', 'scene', 'scene']);
});

test('광고 표현 알림: 빼지 않고 미리 알리고, 그대로 진행을 고르면 동의 표시와 함께 원문 그대로 보낸다', async ({page}) => {
  const small = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  const plans: {request: {description: string[]; adConsent?: boolean; checkOnly?: boolean}}[] = [];
  await page.route('**/api/status', route => route.fulfill({json: {generation: {enabled: true}, wallet: {available: 20, reserved: 0, credits: {available: 20, reserved: 0}}, budget: {limitMicros: 0}, detailPagePlan: {available: true, credits: 5}}}));
  await page.route('**/api/detail-pages/plans**', async route => {
    const sent = route.request().postDataJSON() as typeof plans[number] & {request: {photos: {id: string; role: string}[]}};
    plans.push(sent);
    await route.fulfill({json: {requestId: route.request().postDataJSON().request.requestId, state: 'completed', charged: true, credits: 5, page: {
      version: 1, projectId: 'dp-ai', theme: 'paper-mint',
      images: sent.request.photos.map(p => ({id: p.id, src: small, role: p.role, alt: '사진'})),
      blocks: [{id: 'hero', type: 'hero', variant: 'studio', image: 'p1', title: ['업계 최고의', '[[보온 텀블러]]'], lead: ['아침에 담은 온도를 지켜요']}, {id: 'buy', type: 'buy', title: ['매일 쓰는 컵이니까']}],
      product: {id: 'dp-ai', name: '보온 텀블러', category: 'living', facts: [], reviews: [], offer: {price: null, delivery: null, badge: null, url: null, policies: []}},
    }}});
  });
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByLabel('상품/서비스명').fill('보온 텀블러');
  await studio.getByLabel('상세설명').fill('업계 최고의 보온력\n아침에 담은 커피가 오후까지 따뜻해요.');
  await studio.getByRole('button', {name: /AI로 완성하기/}).click();
  const sheet = page.getByRole('dialog', {name: '광고 표현 확인'});
  await expect(sheet).toContainText('“최고의”');
  await expect(sheet).toContainText('증명 자료');
  await expect(sheet).toContainText('상세설명');
  expect(plans).toHaveLength(0);
  await sheet.getByRole('button', {name: '돌아가서 문구 고치기'}).click();
  await expect(sheet).toHaveCount(0);
  await expect(studio.getByLabel('상세설명')).toBeFocused();
  await studio.getByRole('button', {name: /AI로 완성하기/}).click();
  await page.getByRole('dialog', {name: '광고 표현 확인'}).getByRole('button', {name: '무시하고 진행하기',exact:true}).click();
  await expect(studio.locator('.dcs-notice')).toContainText('5크레딧 사용');
  expect(plans).toHaveLength(1);
  expect(plans[0].request.adConsent).toBe(true);
  expect(plans[0].request.description).toContain('업계 최고의 보온력');
});

/** 글자가 빽빽한 완성 상세페이지 캡처를 흉내 낸 그림(저작권 있는 실제 캡처 대신). */
async function textCapture() {
  const rows = Array.from({length: 26}, (_, i) => `<text x="40" y="${80 + i * 46}" font-size="30" font-family="sans-serif" fill="#fff">한국인 여성 대상 인체적용시험 완료 +32% 피부 치밀도 ${i}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="860" height="1300"><rect width="860" height="1300" fill="#0b1f4d"/>${rows}</svg>`;
  return {name: 'capture.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer()};
}

test('글자 있는 사진은 참고 자료로 안내하고, AI 결과물에는 넣지 않는다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png'), await textCapture()]);
  await expect(studio.locator('.dcs-capture')).toContainText('글자 있는 사진 1장은 참고 자료로 써요');
  await expect(studio.locator('.dcs-capture')).toContainText('AI가 사진 속 글자를 읽어');
  await expect(studio.locator('.dcs-thumb-warn')).toHaveText('참고용');
  await studio.getByLabel('상품/서비스명').fill('제니피끄 세럼 50ml');
  await studio.getByLabel('상세설명').fill('고밀도 세럼이 빠르게 흡수돼요\n민감성 피부도 사용할 수 있어요');
  await studio.getByRole('button', {name: 'AI로 완성하기 · 5크레딧'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(sectionOf(preview, 'hero')).toBeVisible();
  // 미리보기에 쓰인 사진은 글자 없는 상품 사진 2장뿐이다.
  const sources = await preview.locator('img').evaluateAll(els => [...new Set(els.map(el => (el as HTMLImageElement).src))]);
  expect(sources).toHaveLength(2);
});

test('글자 있는 사진은 잘라도 다시 판별하고(글자가 남으면 참고용), 이름표 줄은 상품 정보 표로 들어간다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'), png('tumbler-lid.png'), await textCapture()]);
  await studio.locator('.dcs-capture').getByRole('button', {name: '사진 자르기'}).click();
  const crop = page.getByRole('dialog', {name: '사진 잘라 쓰기'});
  await crop.getByLabel('아래 자르기').fill('40');
  await crop.getByRole('button', {name: '이 부분만 쓰기'}).click();
  await expect(crop).toHaveCount(0);
  // 남은 부분도 글자뿐이라 여전히 참고 자료다.
  await expect(studio.locator('.dcs-capture')).toContainText('글자 있는 사진 1장');
  const ratio = await studio.locator('.dcs-thumb img').nth(2).evaluate((el: HTMLImageElement) => el.naturalHeight / el.naturalWidth);
  expect(ratio).toBeLessThan(1.0);

  await studio.getByLabel('상품/서비스명').fill('제니피끄 세럼 50ml');
  await studio.getByLabel('상세설명').fill('고밀도 세럼이 빠르게 흡수돼요\n민감성 피부도 사용할 수 있어요\n주요 성분: 베타글루칸, 히알루론산, 감초 뿌리');
  await studio.getByRole('button', {name: 'AI로 완성하기 · 5크레딧'}).click();
  const preview = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(sectionOf(preview, 'spec')).toContainText('감초 뿌리');
  await expect(sectionOf(preview, 'features')).toContainText('민감성 피부도');
  await expect(preview.locator('body')).not.toContainText('자세히 보면');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('older API rejects the preflight before any paid scene starts', async ({page}) => {
  let paid=0;
  await page.route('**/api/status', route => route.fulfill({json: {generation: {enabled:true, creditQuote: {unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}, wallet:{available:40,reserved:0,credits:{available:40,reserved:0}},budget:{limitMicros:0},detailPagePlan:{available:true,credits:5}}}));
  await page.route('**/api/generations**',route=>{paid++;return route.abort();});
  await page.route('**/api/detail-pages/plans',route=>{
    expect(route.request().postDataJSON().request).toMatchObject({checkOnly:true,category:'detail2/sports'});
    return route.fulfill({status:400,json:{error:{code:'INVALID_DETAIL_PAGE_REQUEST'}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),png('tumbler-lid.png')]);
  await studio.getByLabel('상품/서비스명').fill('러닝화');
  await studio.getByLabel('상세설명').fill('쿠션 280g');
  await studio.getByRole('button',{name:'AI로 완성하기 · 20크레딧'}).click();
  await expect(studio.getByRole('alert')).toContainText('서버 버전');
  expect(paid).toBe(0);
});
test('mobile spec type, section photo replacement and PBP motion keep the same facts', async ({page})=>{
  await page.goto('/#detail-page');
  const s=page.locator('.dcs');
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),png('tumbler-lid.png')]);
  await s.getByLabel('상품/서비스명').fill('49인치 모니터');
  await s.getByLabel('상세설명').fill('기능: PBP 화면 분할\n주사율: 165Hz');
  await s.getByRole('button',{name:'AI로 완성하기 · 5크레딧'}).click();
  const p=page.frameLocator('iframe[title="상세페이지 미리보기"]');
  const spec=sectionOf(p,'spec');
  await expect(spec).toContainText('165Hz');
  expect(await spec.locator('td').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)*360/860)).toBeGreaterThanOrEqual(14);
  const old=await sectionOf(p,'hero').locator('img').first().getAttribute('src');
  await sectionOf(p,'hero').click();
  await page.getByText('사진 바꾸기',{exact:true}).click();
  await page.getByRole('button',{name:'사진 1에 이미지 2 사용'}).click();
  await page.getByRole('button',{name:'완료',exact:true}).click();
  await expect.poll(()=>sectionOf(p,'hero').locator('img').first().getAttribute('src')).not.toEqual(old);
  await s.getByRole('button',{name:'모션 보기'}).click();
  await expect(s.locator('.dcs-movie canvas')).toBeVisible({timeout:15000});
  await expect(s.getByRole('button',{name:'모션으로 받기'})).toBeEnabled();
  await s.getByRole('button',{name:'정지 이미지'}).click();
  await expect(p.locator('body')).toHaveClass(/static/);
  await expect(spec).toContainText('165Hz');
  await expect(sectionOf(p,'pbp')).toContainText('입력 B');
});

test('disconnect after submit, 503 during poll and delivery race recover the same request', async ({page})=>{
  let saved: ReturnType<typeof confirmed>|undefined, reads=0, posts=0;
  await page.route('**/api/detail-pages/plans**',route=>{
    if (route.request().method()==='POST') {
      saved=confirmed(route.request().postDataJSON().request); posts++;
      return route.abort('failed');
    }
    expect(route.request().url()).toContain(saved!.requestId);
    if (++reads===1) return route.fulfill({status:503,json:{error:{code:'API_UNAVAILABLE'}}});
    if (reads===2) return route.fulfill({json:{requestId:saved!.requestId,state:'failed',error:'DETAIL_PAGE_PLAN_FAILED'}});
    return route.fulfill({json:saved});
  });
  const {studio}=await start(page);
  await expect(studio.getByText('미리보기',{exact:true})).toBeVisible({timeout:14000});
  expect([posts,reads]).toEqual([1,3]);
});

test('reload while running restores the original photo through GET and retires the receipt',async ({page})=>{
  let result:ReturnType<typeof confirmed>|undefined, posts=0, done=false;
  await page.route('**/api/detail-pages/plans**',route=>{
    if(route.request().method()==='POST'){posts++;result=confirmed(route.request().postDataJSON().request);}
    return route.fulfill({json:done?result:{state:'running',requestId:result!.requestId}});
  });
  await start(page); await expect.poll(()=>posts).toBe(1);
  await page.reload(); done=true;
  const s=page.locator('.dcs');
  await s.getByRole('button',{name:/제작 결과 다시 열기/}).click();
  await expect(s.locator('.dcs-notice')).toContainText('추가 차감');
  const hero=sectionOf(page.frameLocator('iframe[title="상세페이지 미리보기"]'),'hero');
  await expect(hero).toContainText('보온 텀블러');
  expect(await hero.locator('img').first().getAttribute('src')).not.toBe(result!.page.images[0].src);
  await s.getByRole('button',{name:'입력으로 돌아가기'}).click();
  await expect(s.getByLabel('상세설명')).toHaveValue(/원터치/);
  await expect(s.getByRole('button',{name:/제작 결과 다시 열기/})).toHaveCount(0);
  expect(posts).toBe(1);
});

test('signed-in restore link uses GET without a new plan even when AI is unavailable', async ({page})=>{
  const id='dp'+'8'.repeat(32);
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:false}}}));
  let reads=0;
  await page.route('**/api/detail-pages/plans**',route=>{
    expect(route.request().method()).toBe('GET');reads++;
    return route.fulfill({json:confirmed({requestId:id,productName:'세럼',category:'beauty',
      photos:[{src:'data:image/png;base64,'+png('tumbler-front.png').buffer.toString('base64'),role:'original'}],
      facts:[],offer:{price:null,delivery:null,badge:null}})});
  });
  await page.goto('/#detail-page?restore='+id);
  const s=page.locator('.dcs');
  await expect(s.getByRole('button',{name:'AI 다시 연결'})).toBeVisible();
  await expect(s.getByText(/AI 없이 무료|자동으로 만들기/)).toHaveCount(0);
  await s.getByRole('button',{name:/제작 결과 다시 열기/}).click();
  await expect(s.locator('.dcs-notice')).toContainText('축소본');
  expect(reads).toBe(1);
});

test('admin zero legacy ticket enables a model scene; a regular legacy ticket never gets free scenes',async ({page})=>{
  let admin=false, sent=0;
  const creditQuote={unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'};
  await page.route('**/api/status', route=>route.fulfill({json:{
    ...fixtureStatus,generation:{enabled:true,creditQuote:{...creditQuote,amount:admin?0:1}},
    wallet:{...fixtureStatus.wallet,available:admin?0:10,unlimited:admin},
  }}));
  const small='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  const hash=createHash('sha256').update(Buffer.from(small.split(',')[1],'base64')).digest('hex');
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    sent++;const body=route.request().postDataJSON();
    expect(body.creditQuote).toEqual(creditQuote);
    expect(body.request.brief).toContain('30대후반 한국 여성 모델');
    expect(body.request.brief).not.toContain('단독 정물');
    return route.fulfill({json:{job:{id:'job-1',projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:small,width:1,height:1,role:'creative'}}}});
  });
  await page.route('**/api/detail-pages/plans',route=>{
    const r=route.request().postDataJSON().request;
    if(r.checkOnly) return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[]}}});
    expect(r.photos.at(-1)).toMatchObject({role:'scene',alt:'모델과 상품'});
    return route.fulfill({json:{...confirmed(r),charged:false}});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs');
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await s.getByLabel('상품/서비스명').fill('수분 세럼');
  await s.getByLabel(/추가요청/).fill('30대후반 한국 여성 모델로 30대~40대 타깃');
  await expect(s.getByRole('button',{name:/AI로 완성하기/})).toBeDisabled();
  admin=true;
  await s.getByRole('button',{name:'사진 생성 다시 연결'}).click();
  await expect(s.locator('.dcs-safe')).toContainText('모델과 상품');
  await s.getByRole('button',{name:'1장',exact:true}).click();
  await s.getByRole('button',{name:'AI로 완성하기 · 0크레딧'}).click();
  await expect(s.locator('.dcs-notice')).toContainText('1장');
  expect(sent).toBe(1);
});

test('뷰티 화보의 수치를 개별 편집하고 배색을 바꿔도 나머지 수치와 조건이 유지된다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await expect(studio.locator('.dcs-thumb')).toHaveCount(1);
  await studio.getByLabel('상품/서비스명').fill('수분 세럼');
  await studio.getByLabel('상세설명').fill('수분을 채워주는 데일리 세럼\n탄력: +12%\n피부결: +1.3%\n윤기: +8%\n보습: +9%\n만족도: 98%\n시험 기간: 8주');
  await expect(studio.locator('.dcs-direction')).toContainText('미드나이트 블루');
  await studio.getByRole('button', {name:'AI로 완성하기 · 5크레딧'}).click();
  const frame = page.frameLocator('iframe[title="상세페이지 미리보기"]');
  const results = sectionOf(frame,'beauty-results');
  await expect(results.locator('.b-result')).toHaveCount(5);
  await studio.getByRole('button',{name:'수치 고치기'}).click();
  const edit = page.getByRole('dialog',{name:'수치 고치기'});
  await edit.locator('input[aria-label$="내용"]').first().fill('+17%');
  await edit.getByRole('button',{name:'완료'}).click();
  await expect(results).toContainText('+17%');
  await studio.getByLabel('배경과 글자색').selectOption('iris');
  await expect(results).toHaveClass(/iris/);
  await expect(results).toContainText('+1.3%');
  await expect(results).not.toContainText('+12%');
  await expect(sectionOf(frame,'beauty-notes')).toContainText('8주');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('상세페이지는 장당 50MB까지 읽고 긴 참고 사진은 줄여서 분석한다', async ({page}) => {
  await page.goto('/#detail-page');
  const studio = page.locator('.dcs');
  const picker = studio.locator('input[type=file]');
  await expect(studio.locator('.dcs-drop-hint')).toContainText('한 장당 50MB 이하');
  await picker.setInputFiles(png('tumbler-front.png'));
  await expect(studio.locator('.dcs-thumb')).toHaveCount(1);
  // Build the boundary files in the browser. Do not send a 50MB fixture over the test transport.
  await picker.evaluate(async (input: HTMLInputElement) => {
    const limit = 50 * 1024 * 1024;
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 7680;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '32px sans-serif';
    for (let y=60; y<canvas.height; y+=90) ctx.fillText('Serum 100 ml', 32, y);
    const png = await new Promise<Blob>(ok => canvas.toBlob(blob => ok(blob!)));
    const reference = new File([png, new Uint8Array(limit - png.size)], 'reference.png', {type:'image/png'});
    const files = new DataTransfer();
    files.items.add(new File([reference,'x'], 'oversize.png', {type:'image/png'}));
    files.items.add(reference);
    input.files = files.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  });
  await expect(studio.locator('.dcs-error')).toContainText('50MB 이하');
  await expect(studio.locator('.dcs-thumb')).toHaveCount(2);
  await expect(studio.locator('.dcs-thumb-warn')).toHaveText('참고용');
  await expect(studio.locator('.dcs-thumb img').last()).toHaveJSProperty('naturalHeight',4096);
  await studio.getByLabel('상품/서비스명').fill('뷰티 세럼');
  const check = page.waitForRequest(r=>r.url().endsWith('/api/detail-pages/plans') && r.postDataJSON().request.checkOnly);
  await studio.getByRole('button',{name:'AI로 완성하기 · 5크레딧'}).click();
  const photos=(await check).postDataJSON().request.photos;
  expect(photos).toHaveLength(2);
  expect(photos[1].text).toBe(true);
  const data = Buffer.from(photos[1].src.split(',')[1],'base64');
  expect(data.length).toBeLessThanOrEqual(3*1024*1024);
  expect(await sharp(data).metadata()).toMatchObject({format:'jpeg',height:3072,width:256});
});

test('뷰티 원본만 3장 → AI 사전 기획, 여섯 장면, 사진 선택 및 가격이 일치한다',async({page})=>{
  const creditQuote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,generation:{enabled:true,creditQuote}}}));
  const small='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD2sAAAAASUVORK5CYII=';
  const hash=createHash('sha256').update(Buffer.from(small.split(',')[1],'base64')).digest('hex');
  const calls:string[]=[], sources:string[]=[], prompts:string[]=[];
  let roles:string[]=[],labels:string[]=[];
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    const {request}=route.request().postDataJSON();
    calls.push('photo');prompts.push(request.brief);sources.push(request.source.sha256);
    return route.fulfill({json:{job:{id:'job-'+calls.length,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:small,width:1,height:1,role:'creative'}}}});
  });
  await page.route('**/api/detail-pages/plans',route=>{
    const r=route.request().postDataJSON().request;
    if(r.checkOnly){
      roles=r.roles;
      calls.push('plan');
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],
        reference:{points:[],facts:[],art:[{photoId:'p2',primary:'high-key-portrait',accent:'studio-key-fill'}]}}}});
    }
    calls.push('copy');
    labels=r.photos.filter((ph:{role:string})=>ph.role==='scene').map((ph:{alt:string})=>ph.alt);
    return route.fulfill({json:confirmed(r)});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs');
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),png('tumbler-lid.png'),png('tumbler-front.png')]);
  await expect(s.locator('.dcs-thumb')).toHaveCount(3);
  await s.getByLabel('상품/서비스명').fill('수분 세럼');
  await s.getByLabel('상세설명').fill('건조한 피부를 촉촉하게\n히알루론산: 수분 보습\n피부결: +1.3%\n가격 29,000원');
  await s.getByLabel(/추가요청/).fill('한국인 모델로 연출');
  await expect(s.locator('.dcs-shot-heading')).toContainText('AI 사진 6장 추가');
  await s.getByRole('button',{name:'AI로 완성하기 · 35크레딧'}).click();
  await expect(s.locator('.dcs-notice')).toContainText('장면 이미지 6장');
  expect(calls).toEqual(['plan',...Array(6).fill('photo'),'copy']);
  expect(roles).toEqual(['모델과 상품','제품과 핵심 수치','제형과 질감','사용 장면','성분 화보','고민과 해결']);
  expect(labels).toEqual(roles);
  expect(prompts[0]).toContain('Bright high-key portrait');
  expect(sources[0]).not.toBe(sources[1]);
});

test('러닝화 사진과 장점 한 줄로 장면을 나누고 승인된 사양만 1080px로 저장한다',async({page})=>{
  test.setTimeout(120_000);
  // Use the real server layout and validation. Only model decisions and image bytes are fixtures.
  const {normalizeDetailPagePlan,normalizeDetailPageRequest}=await import('../server/detail-page-planner.mjs');
  const creditQuote={unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'};
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,generation:{enabled:true,creditQuote}}}));
  const bytes=await sharp(png('tumbler-front.png').buffer).resize(80,80).png().toBuffer();
  const hash=createHash('sha256').update(bytes).digest('hex');
  const dataUrl='data:image/png;base64,'+bytes.toString('base64');
  const sources:string[]=[];
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    const {request}=route.request().postDataJSON();
    sources.push(request.source.sha256);
    return route.fulfill({json:{job:{id:'job-'+sources.length,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl,width:80,height:80,role:'creative'}}}});
  });
  const roles=['러닝화 화보','러닝 장면','소재와 구조'];
  await page.route('**/api/detail-pages/plans',route=>{
    const r=normalizeDetailPageRequest(route.request().postDataJSON().request);
    expect(r.productCampaign).toBe(true);
    expect(r.category).toBe('sports');
    if(r.checkOnly){
      expect(r.roles).toEqual(roles);
      const art=roles.map((role,i)=>({role,photoId:i?'p1':'p2',accent:'studio-key-fill'}));
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{points:[],facts:[],art}}}});
    }
    expect(r.photos.slice(2).map((p:{alt:string})=>p.alt)).toEqual(roles);
    const result=normalizeDetailPagePlan(r,{blocks:{
      hero:{eyebrow:null,title:['가볍게 딛고','내 페이스로'],lead:[],badges:[]},
      empathy:{eyebrow:null,title:['발이 먼저 무겁다면?'],answer:['가벼운 폼으로 발을 받쳐 줘요']},
      'detail-p5':{eyebrow:null,title:['한 걸음을 받치는 힘'],items:[{photoId:'p5',title:'탄성 폼',chip:null,body:['가볍게 발을 받쳐 줘요']}],icons:[]},
      'detail-p2':{eyebrow:null,title:['옆에서 본 실루엣'],items:[{photoId:'p2',title:'측면',chip:null,body:[]}],icons:[]},
      buy:{eyebrow:null,title:['달릴 준비가 됐다면']},
    }});
    expect(result.page,JSON.stringify(result.issues)).toBeTruthy();
    return route.fulfill({json:{requestId:r.requestId,state:'completed',charged:true,credits:5,page:result.page}});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs');
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),png('tumbler-lid.png')]);
  await expect(s.locator('.dcs-thumb')).toHaveCount(2);
  await s.getByLabel('상품/서비스명').fill('로드 러닝화');
  await expect(s.getByText('상품/서비스의 장점', {exact: true})).toBeVisible();
  await s.getByLabel('상품/서비스의 장점').fill('발을 받쳐 주는 가벼운 탄성 폼');
  await expect(s.locator('.dcs-direction')).toContainText(roles.join(' · '));
  await s.getByRole('button',{name:'AI로 완성하기 · 20크레딧'}).click();
  const preview=page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await expect(preview.locator('.pr-action')).toContainText('제품 선택하기');
  await expect(preview.locator('.pr-name')).toHaveText('로드 러닝화');
  await expect(preview.locator('.pr-price,.pr-measure,.pr-rail')).toHaveCount(0);
  await expect(preview.locator('.pr-answer')).toContainText('가벼운 폼');
  expect(sources).toHaveLength(3);
  expect(sources[0]).not.toBe(sources[1]);
  const [file]=await Promise.all([page.waitForEvent('download'),s.getByRole('button',{name:'이미지로 받기'}).click()]);
  const jpgs=readStoreZip(readFileSync((await file.path())!));
  expect(jpgs).toHaveLength(6);
  for(const jpg of jpgs) expect(await sharp(jpg.bytes).metadata()).toMatchObject({format:'jpeg',width:1080});
});

test('사진 10장 기본값은 새 사진 없이 기획, 4장 선택 후 검수 실패 시 재생성 없이 초안 복구', async ({page})=>{
  let shots=0, checks=0, plans=0;
  const photo='data:image/png;base64,'+png('tumbler-front.png').buffer.toString('base64');
  const hash=createHash('sha256').update(png('tumbler-front.png').buffer).digest('hex');
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    shots++;
    return route.fulfill({json:{job:{id:'job'+shots,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:photo,width:1000,height:1000,role:'creative'}}}});
  });
  await page.route('**/api/detail-pages/plans**',route=>{
    const r=route.request().postDataJSON().request;
    if(r.checkOnly) {
      checks++;
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{points:[],facts:[]}}}});
    }
    plans++;
    expect(r.photos.filter((p:{role:string})=>p.role==='scene')).toHaveLength(4);
    return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'DETAIL_PAGE_REVIEW_FAILED',charged:false}});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs');
  await s.locator('input[type=file]').setInputFiles(Array.from({length:10},(_,i)=>({...png('tumbler-front.png'),name:'product'+i+'.png'})));
  await expect(s.locator('.dcs-thumb')).toHaveCount(10);
  await s.getByLabel('상품/서비스명').fill('로에 위빙 토트백');
  await s.getByLabel('상세설명').fill('블랙 짜임과 짧은 손잡이');
  await s.getByLabel('분야').selectOption('fashion');
  await s.getByLabel(/추가요청/).fill('AI추천');
  await expect(s.getByRole('button',{name:'올린 사진만 사용하기',pressed:true})).toBeVisible();
  await expect(s.getByRole('button',{name:'AI로 완성하기 · 5크레딧'})).toBeEnabled();
  const options=s.getByRole('group',{name:'AI가 새로 만들 사진'});
  await expect(options.getByRole('button')).toHaveCount(5);
  await options.getByRole('button',{name:'4장'}).click();
  await options.getByRole('button',{name:'올린 사진만 사용하기'}).click();
  await expect(options.getByRole('button',{pressed:true})).toHaveText('올린 사진만 사용하기');
  await options.getByRole('button',{name:'4장'}).click();
  await s.getByRole('button',{name:'AI로 완성하기 · 25크레딧'}).click();
  await expect(s.locator('.dcs-draft-photos img')).toHaveCount(4);
  expect([shots,checks,plans]).toEqual([4,1,1]);
  await s.getByRole('button',{name:'문구와 배치만 다시 만들기 · 5크레딧'}).click();
  await expect(s.getByRole('button',{name:/사진으로 초안 편집/})).toBeVisible();
  expect([shots,checks,plans]).toEqual([4,1,2]);
  await page.reload();
  await s.getByRole('button',{name:/제작 결과 다시 열기/}).click();
  await expect(s.locator('.dcs-notice')).toContainText('편집용 초안');
  await expect(s.frameLocator('iframe').locator('body')).toContainText('로에 위빙 토트백');
  await expect(s.frameLocator('iframe').locator('img')).toHaveCount(14);
  expect([shots,checks,plans]).toEqual([4,1,2]);
});

for (const failed of [false,true]) test('가상 상품명과 참고용 사진 9장 · '+(failed?'화보 실패 시 기획 중단':'새 사진만 기획하고 검수 실패 후 복구'),async({page})=>{
  const result=png('tumbler-lid.png').buffer;
  const hash=createHash('sha256').update(result).digest('hex');
  const name='가상의 해외 명품 브랜드 상품명으로 만들어주세요.';
  const description='첨부 이미지를 참고해서  만들어 주세요.';
  let checks=0,shots=0,plans=0;
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    const body=route.request().postData()!;
    expect(body).not.toContain(name);
    expect(body).not.toContain(description);
    expect(body).toContain('위빙 토트백');
    shots++;
    if(failed)return route.fulfill({json:{job:{state:'failed',errorCode:'PROVIDER_FAILED'}}});
    return route.fulfill({json:{job:{id:'job'+shots,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+result.toString('base64'),width:1000,height:1000,role:'creative'}}}});
  });
  await page.route('**/api/detail-pages/plans**',route=>{
    const r=route.request().postDataJSON().request;
    if(r.checkOnly) {
      checks++;
      expect(r.photos.map((p:{id:string})=>p.id)).toEqual(['p1','p3','p4','p5','p6','p7']);
      const reference={subject:'위빙 토트백',category:'fashion',points:[],facts:[],
        art:r.roles.map((role:string,i:number)=>({role,photoId:r.photos[i].id}))};
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference}}});
    }
    plans++;
    expect(r.category).toBe('detail2/fashion');
    expect(r.photos.map((p:{role:string})=>p.role)).toEqual(['scene','scene']);
    expect(r.reference).toBeUndefined();
    return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'DETAIL_PAGE_REVIEW_FAILED',charged:false}});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs'), capture=await textCapture();
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),capture,...Array.from({length:5},(_,i)=>({...png('tumbler-front.png'),name:'p'+i+'.png'})),
    ...[1,2].map(i=>({...capture,name:'doc'+i+'.png'}))]);
  await expect(s.locator('.dcs-thumb')).toHaveCount(9);
  await s.getByLabel('상품/서비스명').fill(name);
  await s.getByLabel('상세설명').fill(description);
  await expect(s.locator('.dcs-shot-heading')).toContainText('새 화보 2장');
  await expect(s.getByRole('button',{name:/올린 사진만 사용하기/})).toHaveCount(0);
  await s.getByRole('button',{name:'AI로 완성하기 · 15크레딧'}).click();
  if(failed){
    await expect(s).toContainText('새 화보를 만들지 못해');
    await expect(s.locator('iframe')).toHaveCount(0);
  } else {
    await expect(s.locator('.dcs-draft-photos img')).toHaveCount(2);
    await page.reload();
    await s.getByRole('button',{name:/제작 결과 다시 열기/}).click();
    await expect(s.frameLocator('iframe').locator('img')).toHaveCount(2);
    await expect(s.frameLocator('iframe').locator('body')).not.toContainText('만들어');
    await s.getByRole('button',{name:'입력으로 돌아가기'}).click();
    await expect(s.getByLabel('상품/서비스명')).toHaveValue(name);
    await expect(s.locator('.dcs-thumb')).toHaveCount(9);
  }
  expect([checks,shots,plans]).toEqual([1,2,failed?0:1]);
});

test('화보 기획에 실패해도 사진과 입력을 유지하고 선명도 경고나 촬영 요청을 보내지 않는다',async({page})=>{
  const creditQuote={unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'};
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,
    detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote},wallet:{...fixtureStatus.wallet,unlimited:true}}}));
  let checks=0,shots=0;
  await page.route('**/api/detail-pages/plans',route=>{
    const {request:r}=route.request().postDataJSON();
    expect(r.checkOnly).toBe(true);
    expect(r.campaign.count).toBe(4);
    expect(r.photos).toHaveLength(2);
    checks++;
    return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'DETAIL_DIRECTION_FAILED',charged:false,...(checks===2?{check:{claims:[],reference:null,directionIssue:'repeat'}}:{})}});
  });
  await page.route('**/api/generations**',route=>{shots++;return route.abort();});
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),png('tumbler-lid.png')]);
  await studio.getByLabel('상품/서비스명').fill('뚜껑이 있는 텀블러');
  await studio.getByLabel('상품/서비스의 장점').fill('은색 뚜껑');
  await studio.locator('[data-field="추가요청"]').fill('아침 햇살');
  const start=studio.getByRole('button',{name:'AI로 완성하기 · 0크레딧'});
  await start.click();
  await expect(studio).toContainText('사진과 입력은 그대로 두었어요. AI 기획 검수를 통과하지 못해 제작을 멈췄어요.');
  await expect(studio).not.toContainText('더 선명한 사진');
  await expect(studio.locator('.dcs-thumb')).toHaveCount(2);
  await expect(studio.getByLabel('상품/서비스명')).toHaveValue('뚜껑이 있는 텀블러');
  await expect(studio.locator('[data-field="추가요청"]')).toHaveValue('아침 햇살');
  await expect(start).toBeEnabled();
  expect([checks,shots]).toEqual([1,0]);
  await studio.locator('[data-field="추가요청"]').fill('음악을 즐기는 즐거움을 표현해주세요.\n최고의 이미지스킬을 적용해서 만들어줘.');
  await start.click();
  await expect(studio).toContainText('AI가 비슷한 장면을 반복해 제작을 멈췄어요.');
  await expect(studio).toContainText('기획 비용은 차감하지 않았어요.');
  await expect(studio.locator('.dcs-thumb')).toHaveCount(2);
  expect([checks,shots]).toEqual([2,0]);
});

test('화보 v3 · 이름 입력 방식 전환은 작성 중인 이름을 보존하고 제작을 요청하지 않는다',async({page,isMobile})=>{
  const requests:string[]=[];
  page.on('request',r=>{if(r.method()==='POST' && /\/api\/(?:generations|detail-pages)/.test(r.url()))requests.push(r.url());});
  await page.route('**/api/status',r=>r.fulfill({json:{...fixtureStatus,detailPagePlan:{...fixtureStatus.detailPagePlan,campaignVersion:3}}}));
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  const group=studio.getByRole('radiogroup',{name:'이름 입력 방식'});
  const manual=group.getByRole('radio',{name:'직접 입력'});
  const ai=group.getByRole('radio',{name:'AI로 짓기'});
  const title=studio.getByRole('textbox',{name:'상품/서비스명'});
  await group.waitFor({state:'visible'});
  await expect(manual).toBeChecked();
  await expect(ai).not.toBeChecked();
  await expect(group.getByRole('radio')).toHaveCount(2);
  const [left,right]=await Promise.all([manual.boundingBox(),ai.boundingBox()]);
  expect(left!.height).toBeGreaterThanOrEqual(44);
  expect(right!.height).toBeGreaterThanOrEqual(44);
  expect(left!.y).toBe(right!.y);
  expect(Math.abs(left!.width-right!.width)).toBeLessThan(1);
  await title.fill('아침 텀블러 500ml');
  await studio.getByLabel('상세설명').fill('한 손으로 여는 뚜껑');
  if(isMobile)await ai.tap();
  else await manual.press('ArrowRight');
  await expect(ai).toBeChecked();
  await expect(manual).not.toBeChecked();
  await expect(title).toHaveCount(0);
  await expect(studio.getByText('브랜드와 상품명을 함께 지어요.')).toBeVisible();
  await expect(studio.getByRole('button',{name:/AI로 완성하기/})).toBeDisabled();
  if(isMobile)await manual.tap();
  else await ai.press('ArrowLeft');
  await expect(title).toHaveValue('아침 텀블러 500ml');
  await expect(studio.getByLabel('상세설명')).toHaveValue('한 손으로 여는 뚜껑');
  expect(requests).toEqual([]);
});

test('화보 v3 · 10장 중 검수 응답 오류는 자동 재구매하지 않고 진행 확인 중지 지원',async({page},info)=>{
  const direction={category:'living',subject:'텀블러',item:'텀블러',brand:'',makeName:false,referenceOnly:false,
    look:'daylight',identity:'은색 뚜껑',lighting:'아침 햇살',
    shots:Array.from({length:10},(_,i)=>({role:i?'detail':'cover',views:['p1'],
      label:i?'뚜껑 디테일':'첫인상',scene:'촬영 '+i,benefit:'특징 '+i}))};
  const creditQuote={unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'};
  await page.route('**/api/status',r=>r.fulfill({json:{...fixtureStatus,wallet:{...fixtureStatus.wallet,unlimited:true},
    detailPagePlan:{available:true,credits:5,campaignVersion:3},generation:{enabled:true,creditQuote}}}));
  await page.route('**/api/detail-pages/plans**',r=>{
    expect(r.request().postDataJSON().request.checkOnly).toBe(true);
    return r.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
  });
  const data=await sharp(png('tumbler-lid.png').buffer).resize(512,512).png().toBuffer();
  const hash=createHash('sha256').update(data).digest('hex');
  const orders:string[]=[];
  await page.route('**/api/generations**',r=>{
    const running={job:{state:'running',id:'in-progress'}};
    if(r.request().method()==='GET')return r.fulfill({json:running});
    const body=r.request().postDataJSON();
    expect(body.request.brief).toContain(orders.length<2?'첫인상':'뚜껑 디테일');
    orders.push(body.requestId);
    if(orders.length===2)return r.fulfill({json:{job:{state:'accepted',id:'job1',projectId:'p',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+data.toString('base64'),width:512,height:512,role:'creative'}}}});
    if(orders.length>=4)return r.fulfill({json:running});
    return r.fulfill({json:{job:{state:'failed',errorCode:'DETAIL_REVIEW_FAILED'}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByLabel('상품/서비스명').fill('텀블러');
  await studio.getByRole('button',{name:'10장',exact:true}).click();
  await studio.getByRole('button',{name:'AI로 완성하기 · 0크레딧'}).click();
  const alert=studio.getByRole('alert');
  await expect(alert).toContainText('AI 화보 1번 · 첫인상');
  await expect(alert).toContainText('10장 중 0장 완성');
  await expect(alert.locator('.dcs-draft-photos')).toHaveCount(0);
  await studio.getByRole('button',{name:'1번부터 다시 만들기 · 0크레딧'}).click();
  await expect(alert).toContainText('AI 화보 2번 · 뚜껑 디테일');
  await expect(alert).toContainText('10장 중 1장 완성');
  await expect(alert).toContainText('남은 9장');
  await expect(alert.getByRole('img',{name:'완성한 화보 1번'})).toHaveAttribute('src','data:image/png;base64,'+data.toString('base64'));
  const footer=studio.locator('.dcs-foot');
  if(process.env.DP_SAVE_DIR)await footer.screenshot({path:process.env.DP_SAVE_DIR+'/'+info.project.name+'-notice.png'});
  await studio.getByRole('button',{name:'2번부터 이어 만들기 · 0크레딧'}).click();
  await expect.poll(()=>orders.length).toBe(4);
  await expect(alert).toHaveCount(0);
  const progress=studio.locator('.dcs-progress'),stop=studio.getByRole('button',{name:'진행 확인 중지'});
  await expect(progress).toContainText('2/10');
  await expect(stop).toBeEnabled();
  const upper=(await progress.boundingBox())!,lower=(await stop.boundingBox())!;
  expect(lower.height).toBeGreaterThanOrEqual(54);
  expect(lower.width).toBe((await footer.boundingBox())!.width);
  expect([lower.x,lower.width,lower.height]).toEqual([upper.x,upper.width,upper.height]);
  if(process.env.DP_SAVE_DIR)await footer.screenshot({path:process.env.DP_SAVE_DIR+'/'+info.project.name+'-stop.png'});
  await stop.click();
  await expect(stop).toHaveCount(0,{timeout:8000});
  expect([orders.length,new Set(orders).size]).toEqual([4,4]);
});

test('화보 v3 · 상품명 자동 작성과 여러 각도 선택, 검수 실패 뒤 해당 장면부터 이어서 제작',async({page})=>{
  // Only the client contract is exercised here. Use two distinguishable test assets for each side of the boundary.
  const inputs=[png('tumbler-front.png'),png('tumbler-lid.png')];
  const scenes=await Promise.all(inputs.map(v=>sharp(v.buffer).resize(512,512).png().toBuffer()));
  let checks=0,plans=0;
  const orders:string[]=[];
  const direction={category:'living',subject:'텀블러',item:'아침 텀블러',brand:'DEMO',makeName:true,referenceOnly:true,
    look:'daylight',identity:'은색 뚜껑',lighting:'아침 햇살',palette:'ice',shots:[
      {role:'cover',label:'정면',scene:'주방 창가',views:['p1','p2'],benefit:'아침 식탁에서 돋보이는 색'},
      {role:'detail',label:'뚜껑',scene:'뚜껑을 가까이',views:['p2','p1'],benefit:'뚜껑의 은색 테두리'},
    ]};
  await page.route('**/api/version',r=>r.fulfill({headers:{'X-Aiadcast-Detail-Campaign':'3'},json:{schemaVersion:1,service:'aiadcast-next'}}));
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans**',route=>{
    const r=route.request().postDataJSON().request;
    expect(r.category).toMatch(/^detail3\//);
    expect(r.sellerRequest).toBe('인물 없이 아침 분위기로 만들어 주세요.');
    expect(r.productName).toBe('가상의 브랜드와 상품명을 지어주세요');
    if(r.checkOnly) {
      checks++;
      expect(r.campaign.count).toBe(2);
      expect(r.photos.map((photo:{id:string})=>photo.id)).toEqual(['p1','p2']);
      expect(r.campaign.styles).toEqual([{tone:'dark',accent:'cool',space:expect.stringMatching(/^(top|bottom|full)$/)}]);
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    expect(r.campaign.direction).toEqual(direction);
    expect(r.photos.map((p:{role:string})=>p.role)).toEqual(['scene','scene']);
    return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'DETAIL_PAGE_REVIEW_FAILED',charged:false}});
  });
  await page.route('**/api/generations**',route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    const body=route.request().postDataJSON();
    expect(body.request.brief).toContain('상세페이지 화보 v3');
    expect(body.request.brief).toContain('인물·모델 없이 제품만 촬영');
    expect(body.request.brief).toContain(orders.length?'뚜껑의 은색 테두리':'아침 식탁에서 돋보이는 색');
    expect(body.request.brief).not.toContain('지어주세요');
    expect(body.request.productName).toBe('텀블러');
    const roles=body.request.references.map((v:{purpose:string})=>v.purpose);
    expect(roles).toEqual(orders.length?['subject','style']:['subject']);
    orders.push(body.requestId);
    if(orders.length===2)return route.fulfill({json:{job:{state:'failed',errorCode:'DETAIL_SHOT_REJECTED',billingStatus:'released',creditCaptured:false}}});
    const data=scenes[orders.length===1?0:1],hash=createHash('sha256').update(data).digest('hex');
    return route.fulfill({json:{job:{id:'job'+orders.length,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+data.toString('base64'),width:512,height:512,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([...inputs,await textCapture()]);
  await studio.getByLabel('상품/서비스명').fill('전송하지 않을 상품명');
  await studio.getByRole('radio',{name:'AI로 짓기'}).check();
  await studio.locator('[data-field="추가요청"]').fill('인물 없이 아침 분위기로 만들어 주세요.');
  await expect(studio.getByRole('button',{name:/올린 사진만 사용하기/})).toHaveCount(0);
  await studio.getByRole('button',{name:'2장',exact:true}).click();
  await studio.getByRole('button',{name:'AI로 완성하기 · 15크레딧'}).click();
  // The alternate is reviewed automatically with no additional click or claim prompt.
  await expect(studio.locator('.dcs-draft-photos img')).toHaveCount(2);
  expect([checks,orders.length,new Set(orders).size,plans]).toEqual([1,3,3,1]);
  await studio.getByRole('button',{name:/사진으로 초안 편집/}).click();
  const frame=studio.frameLocator('iframe');
  await expect(frame.locator('body')).toContainText('아침 텀블러');
  await expect(frame.locator('body')).not.toContainText('지어주세요');
  await studio.getByRole('button',{name:'입력으로 돌아가기'}).click();
  await expect(studio.getByRole('radio',{name:'AI로 짓기'})).toBeChecked();
  await studio.getByRole('radio',{name:'직접 입력'}).check();
  await expect(studio.getByLabel('상품/서비스명')).toHaveValue('전송하지 않을 상품명');
  await studio.getByRole('button',{name:'새 상품으로 시작'}).click();
  await expect(studio.getByRole('radio',{name:'직접 입력'})).toBeChecked();
  await expect(studio.getByLabel('상품/서비스명')).toHaveValue('');
});

for(const uncertain of [false,true,'billing'])test('화보 v3 · 네 번째 사진 '+(uncertain==='billing'?'차감 미확정 시 중복 주문 차단':uncertain?'응답 미확정 시 축소 주문 차단':'탈락 시 통과한 3장만 선택해 문구와 배치 주문'),async({page})=>{
  const direction={category:'living',subject:'텀블러',item:'아침 텀블러',brand:'',makeName:false,referenceOnly:true,
    look:'daylight',identity:'은색 뚜껑',lighting:'아침 햇살',palette:'ice',
    shots:['cover','detail','use','finish'].map((role,i)=>({role,views:['p1'],label:'사진 '+i,scene:'촬영 '+i,benefit:'특징 '+i}))};
  let orders=0,plans=0,checks=0;
  const attempts:{id:string;brief:string}[]=[];
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans**',route=>{
    const r=route.request().postDataJSON().request;
    if(r.checkOnly){
      checks++;
      expect(r.campaign.count).toBe(4);
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    expect(r.campaign.count).toBe(3);
    expect(r.campaign.direction.shots).toEqual(direction.shots.slice(0,3));
    expect(r.photos.map((p:{role:string})=>p.role)).toEqual(['scene','scene','scene']);
    expect(r.adConsent).toBe(true);
    return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'DETAIL_PAGE_REVIEW_FAILED',charged:false}});
  });
  await page.route('**/api/generations**',async route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    orders++;
    if(orders>=4){
      const body=route.request().postDataJSON();
      attempts.push({id:body.requestId,brief:body.request.brief});
      return route.fulfill({json:{job:{state:'failed',billingStatus:uncertain?'running':'released',creditCaptured:uncertain==='billing',errorCode:uncertain===true?'SCENE_TIMEOUT':'DETAIL_SHOT_REJECTED'}}});
    }
    const data=await sharp({create:{width:512,height:512,channels:3,background:['red','green','blue'][orders-1]}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    await route.fulfill({json:{job:{id:'job'+orders,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+data.toString('base64'),width:512,height:512,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByLabel('상품/서비스명').fill('아침 텀블러');
  await studio.getByLabel('상세설명').fill('업계 최고의 보온력');
  const confirm=page.getByRole('dialog',{name:'광고 표현 확인'}).getByRole('button',{name:'무시하고 진행하기',exact:true});
  await studio.getByRole('button',{name:'AI로 완성하기 · 25크레딧'}).click();
  await confirm.click();
  await expect(studio.getByRole('alert')).toContainText('4장 중 3장 완성');
  await expect(studio.getByRole('alert')).toContainText('AI 화보 4번');
  expect([checks,orders,plans]).toEqual([1,uncertain?4:7,0]);
  const use=studio.getByRole('button',{name:'이 3장으로 완성하기 · 5크레딧'});
  if(uncertain){
    await expect(use).toHaveCount(0);
    await studio.getByRole('button',{name:'4번 결과 확인 후 계속 · 10크레딧'}).click();
    await confirm.click();
    await expect.poll(()=>attempts.length).toBe(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await expect(use).toHaveCount(0);
    return;
  }
  await expect(studio.getByRole('alert')).toContainText('내 프로젝트에 저장했어요');
  await expect(studio.getByRole('alert')).toContainText('대체 구도도');
  await expect(studio.locator('.dcs-draft-photos img')).toHaveCount(3);
  expect(new Set(attempts.map(v=>v.id)).size).toBe(4);
  expect(new Set(attempts.map(v=>v.brief)).size).toBe(4);
  for(const [i,strategy] of ['alternate','studio','reserve'].entries())
    expect(attempts[i+1].brief).toContain('@retry['+strategy+']');
  await expect(studio.getByRole('button',{name:'남은 1장 다시 기획하기'})).toBeEnabled();
  await expect(studio.getByRole('button',{name:'이 3장으로 초안 열기 · 추가 차감 없음'})).toBeVisible();
  await use.click();
  await confirm.click();
  await expect(studio.getByRole('button',{name:'문구와 배치만 다시 만들기 · 5크레딧'})).toBeVisible();
  expect([checks,orders,plans]).toEqual([1,7,1]);
});

test('사이즈표를 사진에서 제외하고 모션 재생 후에도 편집 가능한 표로 유지한다',async({page},info)=>{
  test.setTimeout(90000);
  const rows=[['34 IT','33 KR'],['36 IT','44 KR'],['38 IT','55 KR'],['40 IT','55 / 66 KR'],['42 IT','66 KR'],['44 IT','66/77 KR'],['46 IT','77 KR'],['48 IT','77/88 KR'],['50 IT','88 KR'],['52 IT','99 KR']];
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900"><rect width="800" height="900" fill="white"/>'+
    rows.map(([a,b],i)=>'<g transform="translate(0 '+(80+i*72)+')"><rect x="180" y="-37" width="440" height="72" fill="'+(i%2?'white':'#eef2f5')+'"/><g font-family="sans-serif" font-size="19" text-anchor="middle"><text x="290">'+a+'</text><text x="510">'+b+'</text></g></g>').join('')+
    '<circle cx="630" cy="750" r="28" fill="none" stroke="black"/><path d="M100 870H700M560 875H745" stroke="black" stroke-width="3"/></svg>';
  const chart={name:'information.png',mimeType:'image/png',buffer:await sharp(Buffer.from(svg)).png().toBuffer()};
  const documents=[{kind:'size',photoId:'p2',guide:{columns:['이탈리아','대한민국'],rows}}];
  let checks=0,plans=0;
  await page.route('**/api/detail-pages/plans',route=>{
    const r=route.request().postDataJSON().request;
    expect(r.photos[1].text).toBe(true);
    expect(r.photos[0].text).toBeUndefined();
    if(r.checkOnly){
      checks++;
      return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{points:[],facts:[],documents}}}});
    }
    plans++;
    expect(r.reference.documents).toEqual(documents);
    const out=confirmed(r);
    out.page.productCampaign=true;
    return route.fulfill({json:out});
  });
  await page.goto('/#detail-page');
  const s=page.locator('.dcs'), preview=page.frameLocator('iframe[title="상세페이지 미리보기"]');
  await s.locator('input[type=file]').setInputFiles([png('tumbler-front.png'),chart]);
  await expect(s.locator('.dcs-thumb-warn')).toHaveText('참고용');
  await s.getByLabel('상품/서비스명').fill('테스트 코트');
  await s.getByLabel('분야').selectOption('fashion');
  await s.getByRole('button',{name:/AI로 완성하기/}).click();
  const guide=preview.locator('.size-guide');
  await expect(guide.locator('tbody tr')).toHaveCount(10);
  await expect(guide.locator('tbody tr').nth(3)).toContainText('55 / 66 KR');
  await expect(guide.locator('img')).toHaveCount(0);
  await expect(preview.locator('img')).toHaveCount(1);
  expect(await guide.evaluate(g=>g.scrollWidth<=g.clientWidth+1)).toBe(true);
  const notice=await s.locator('.dcs-notice').boundingBox(), frame=await s.locator('.dcs-page-frame').boundingBox();
  expect(frame!.y-notice!.y-notice!.height).toBeGreaterThanOrEqual(15);
  const photo=preview.locator('.prd-hero img');
  await expect(s.getByRole('button',{name:'정지 이미지'})).toHaveAttribute('aria-pressed','true');
  await expect(photo).toHaveCSS('animation-name','none');
  await expect(preview.locator('.preview-motion')).toHaveCount(0);
  await s.getByRole('button',{name:'모션 보기'}).click();
  await expect(s.locator('.dcs-movie canvas')).toBeVisible({timeout:15000});
  await expect(s.locator('.dcs-movie')).toContainText('바람결');
  await expect(s.locator('.preview-motion')).toHaveCount(0);
  await s.getByRole('button',{name:'모션 일시정지'}).click();
  await s.getByLabel('모션 재생 위치').fill('1.5');
  await expect(s.getByLabel('모션 재생 위치')).toHaveValue('1.5');
  await s.getByRole('button',{name:'정지 이미지'}).click();
  await expect(photo).toHaveCSS('animation-name','none');
  await expect(preview.locator('.preview-motion')).toHaveCount(0);
  await expect(preview.getByRole('button',{name:/모션 · 확대/})).toHaveCount(0);
  await expect(s.locator('.dcs-movie')).toHaveCount(0);
  // Keep the row clear of the app's fixed footer and tab bar.
  const fourth=guide.locator('tbody tr').nth(3);
  const bounds=await fourth.boundingBox();
  await page.evaluate(y=>window.scrollBy(0,y-innerHeight/2),bounds!.y);
  await fourth.click();
  const sheet=page.getByRole('dialog',{name:'사이즈 가이드 고치기'});
  await sheet.getByLabel('4행 대한민국',{exact:true}).fill('55/66 KR');
  await sheet.getByRole('button',{name:'완료',exact:true}).click();
  await expect(guide.locator('tbody tr').nth(3)).toContainText('55/66 KR');
  await s.getByRole('button',{name:'입력으로 돌아가기'}).click();
  await page.goto('/#projects?media=detail');
  await page.locator('.detail-history-open').filter({hasText:'테스트 코트'}).first().click();
  await expect(guide.locator('tbody tr').nth(3)).toContainText('55/66 KR');
  if(info.project.name==='desktop') {
    const [download]=await Promise.all([page.waitForEvent('download'),s.getByRole('button',{name:'이미지로 받기'}).click()]);
    const entries=readStoreZip(readFileSync((await download.path())!));
    expect(entries.length).toBe(await preview.locator('section[data-section]').count()+1);
    const idx=await guide.evaluate(g=>Number(g.closest('section')?.dataset.section?.split('-')[0]));
    const meta=await sharp(entries[idx].bytes).metadata();
    expect(meta.height!).toBeGreaterThan(900);
    expect(meta.format).toBe('jpeg');
    const bottom=await sharp(entries[idx].bytes).extract({left:0,top:meta.height!-5,width:meta.width!,height:5}).greyscale().raw().toBuffer();
    expect(Math.min(...bottom)).toBeGreaterThan(225);
    if(process.env.DP_SAVE_DIR)await download.saveAs(process.env.DP_SAVE_DIR+'/size-guide.zip');
  }
  expect([checks,plans]).toEqual([1,1]);
});

test('상품명을 쓰기 전에도 사진 연결을 복구하고 원본 선택을 유지한다',async({page})=>{
  let enabled=false;
  const calls:string[]=[];
  page.on('request',r=>{if(r.method()==='POST' && /\/api\/(generations|detail-pages)/.test(r.url())) calls.push(r.url());});
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  const group=studio.getByRole('group',{name:'AI가 새로 만들 사진'});
  const ten=group.getByRole('button',{name:'10장'});
  await expect(ten).toBeDisabled();
  await group.getByRole('button',{name:'올린 사진만 사용하기'}).click();
  const reconnect=studio.getByRole('button',{name:'사진 생성 다시 연결'});
  await expect(reconnect).toBeVisible();
  enabled=true;
  await reconnect.click();
  await expect(ten).toBeEnabled();
  await expect(group.getByRole('button',{pressed:true})).toHaveText('올린 사진만 사용하기');
  await ten.click();
  await expect(studio.getByRole('button',{name:'AI로 완성하기 · 55크레딧'})).toBeDisabled();
  await studio.getByLabel('상품/서비스명').fill('데일리 텀블러');
  await expect(studio.getByRole('button',{name:'AI로 완성하기 · 55크레딧'})).toBeEnabled();
  expect(calls).toHaveLength(0);
});

test('좁은 화면과 펼친 화면에서 원본만 사용하다가 9장과 10장을 바로 선택한다',async({page},info)=>{
  test.skip(info.project.name!=='mobile','터치 화면 전용');
  const calls:string[]=[];
  page.on('request',r=>{if(r.method()==='POST' && /\/api\/(generations|detail-pages)/.test(r.url())) calls.push(r.url());});
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByLabel('상품/서비스명').fill('가죽 토트백');
  await studio.getByLabel('분야').selectOption('fashion');
  const group=studio.getByRole('group',{name:'AI가 새로 만들 사진'});
  const numbers=group.getByRole('button',{name:/^\d+장$/});
  await expect(numbers).toHaveCount(10);
  for(const viewport of [{width:320,height:568},{width:692,height:720}]){
    await page.setViewportSize(viewport);
    await group.getByRole('button',{name:'올린 사진만 사용하기'}).tap();
    await group.evaluate(el=>el.scrollIntoView({block:'center'}));
    // Check all ten targets together. A locator tap alone could auto-scroll past a clipped row.
    const targets=await numbers.evaluateAll(buttons=>buttons.map(button=>{
      const {left,top,width,height}=button.getBoundingClientRect();
      const x=left+width/2,y=top+height/2;
      return {x,y,top,visible:width>=44 && height>=44 && document.elementFromPoint(x,y)===button};
    }));
    expect(new Set(targets.map(t=>t.top)).size).toBe(2);
    expect(targets.every(t=>t.visible)).toBe(true);
    for(const n of [9,10]){
      const {x,y}=targets[n-1];
      await page.touchscreen.tap(x,y);
      await expect(group.getByRole('button',{pressed:true})).toHaveText(n+'장');
      await expect(studio.getByRole('button',{name:'AI로 완성하기 · '+(n*5+5)+'크레딧'})).toBeEnabled();
    }
  }
  expect(calls).toHaveLength(0);
});

test('새 화보 10장 · 10번째만 재시도하고 구매 안내까지 저장한다',async({page},info)=>{
  test.setTimeout(120_000);
  const {buildCampaignPage}=await import('../server/detail-campaign.mjs');
  const {normalizeDetailPageRequest}=await import('../server/detail-page-planner.mjs');
  const native=info.project.name==='mobile';
  const title='데일리 텀블러';
  const labels=['전면','뚜껑','한 모금','바닥','책상','손잡이','출근길','입구','옆면','마무리'];
  const roles=['cover','detail','use','alternate','context','detail','use','detail','alternate','finish'];
  const direction={category:'living',subject:'텀블러',item:title,brand:'',makeName:false,referenceOnly:false,look:'daylight',
    identity:'은색 뚜껑',lighting:'아침 햇살',
    shots:roles.map((role,i)=>({role,label:labels[i],scene:labels[i]+' 구도',benefit:labels[i]+' 특징',views:['p1']}))};
  const images:string[]=[];
  let checks=0,orders=0,plans=0;
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans**',route=>{
    const r=route.request().postDataJSON().request;
    expect(r.campaign.count).toBe(10);
    if(r.checkOnly){
      checks++;
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    expect(r.photos.map((p:{id:string})=>p.id)).toEqual(labels.map((_,i)=>'p'+(i+1)));
    const captions=labels.slice(1).map((title,i)=>({photoId:'p'+(i+2),title,line:title+'의 모습을 확인해요.'}));
    const result=buildCampaignPage(normalizeDetailPageRequest(r),
      {hook:'아침 한 모금',close:'매일 함께',action:'텀블러 선택하기',captions});
    return route.fulfill({json:{requestId:r.requestId,state:'completed',charged:true,credits:5,page:result}});
  });
  await page.route('**/api/generations**',async route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    orders++;
    expect(route.request().postDataJSON().request.brief).toContain(labels[images.length]);
    if(orders===10)return route.fulfill({json:{job:{state:'failed',errorCode:'DETAIL_SHOT_REJECTED',billingStatus:'released',creditCaptured:false}}});
    // Stress the single-image height limit on desktop. Keep 4:5 on mobile.
    const height=native?640:960;
    const data=await sharp({create:{width:512,height,channels:3,background:{r:orders*20,g:70,b:45}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    const dataUrl='data:image/png;base64,'+data.toString('base64');
    images.push(dataUrl);
    await route.fulfill({json:{job:{id:'job'+orders,projectId:'p',state:'ready',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl,width:512,height,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByLabel('상품/서비스명').fill(title);
  await studio.getByLabel('상품/서비스의 장점').fill('은색 뚜껑');
  const count=studio.getByRole('group',{name:'AI가 새로 만들 사진'});
  await expect(count.getByRole('button',{pressed:true})).toHaveText('4장');
  await expect(count.getByRole('button',{name:/^\d+장$/})).toHaveCount(10);
  const choose=async (name:string)=>{
    const button=count.getByRole('button',{name,exact:true});
    if(native) await button.tap();
    else await button.click();
    await expect(count.getByRole('button',{pressed:true})).toHaveText(name);
  };
  await choose('올린 사진만 사용하기');
  await expect(studio.getByRole('button',{name:'AI로 완성하기 · 5크레딧'})).toBeEnabled();
  for(let n=1;n<=10;n++){
    await choose(n+'장');
    await expect(studio.getByRole('button',{name:'AI로 완성하기 · '+(n*5+5)+'크레딧'})).toBeEnabled();
  }
  await studio.getByRole('button',{name:'자동으로 복귀'}).click();
  await expect(count.getByRole('button',{pressed:true})).toHaveText('4장');
  await choose('10장');
  expect([checks,orders,plans]).toEqual([0,0,0]);
  await studio.getByRole('button',{name:'AI로 완성하기 · 55크레딧'}).click();
  const frame=studio.frameLocator('iframe');
  await expect(frame.locator('img')).toHaveCount(10,{timeout:25000});
  expect([checks,orders,plans]).toEqual([1,11,1]);
  expect(await frame.locator('img').evaluateAll(els=>els.map(e=>e.getAttribute('src')))).toEqual(images);
  await expect(frame.locator('.folio-coda')).toContainText('마무리');
  await expect(frame.locator('.folio-end')).toContainText('텀블러 선택하기');
  await expect(studio.locator('.dcs-notice')).toContainText('10장');
  await studio.getByRole('button',{name:'입력으로 돌아가기'}).click();
  // Reopen a saved project before its fonts resolve. Late fonts must not
  // replace the preview document even briefly or discard the user's selection.
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/fonts/pretendard/Pretendard-Regular.subset.woff2',async route=>{
    await held;
    await route.continue();
  });
  await page.reload();
  if(native)await page.evaluate(()=>{
    const files:string[]=[],counts:number[]=[];
    Object.assign(window,{files,counts,AiadcastNative:{postMessage(raw:string){
      const msg=JSON.parse(raw);
      if(msg.type!=='batch-export')return;
      if(msg.op==='begin')counts.push(msg.count);
      if(msg.op==='file')files.push(msg.name);
      setTimeout(()=>window.dispatchEvent(new CustomEvent('aiadcast-batch-export',{detail:{id:msg.id,ok:!(msg.count>10)}})),0);
    }}});
  });
  await page.evaluate(()=>{location.hash='#projects?media=detail';});
  await page.locator('.detail-history-open').filter({hasText:title}).click();
  try{
    await expect(frame.locator('img')).toHaveCount(10);
    await frame.locator('#page').evaluate(el=>el.setAttribute('data-same-preview','yes'));
  }finally{release();}
  const sections=await frame.locator('#page>section').count();
  expect(sections).toBeGreaterThanOrEqual(11);
  await expect(frame.locator('#preview-fonts')).toHaveCount(1);
  await expect(frame.locator('#page')).toHaveAttribute('data-same-preview','yes');
  await expect(frame.locator('#page>section')).toHaveCount(sections);
  await expect(frame.locator('img')).toHaveCount(10);
  if(native){
    await studio.getByRole('button',{name:'사진첩에 저장하기'}).click();
    await expect(studio.locator('.dcs-notice')).toContainText('사진첩에 저장했어요',{timeout:60000});
    const {counts,files}=await page.evaluate(()=>({counts:(window as any).counts,files:(window as any).files}));
    expect(counts).toEqual([10,sections+1-10]);
    expect(new Set(files).size).toBe(sections+1);
    for(const f of files)expect(f).toMatch(nativeName);
  }else{
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:60000}),studio.getByRole('button',{name:'이미지로 받기'}).click()]);
    const entries=readStoreZip(readFileSync((await download.path())!));
    expect(entries).toHaveLength(sections+1);
    const [full,...parts]=await Promise.all(entries.map(e=>sharp(e.bytes).metadata()));
    expect(full.height).toBeLessThanOrEqual(16384);
    expect(full.width).toBeLessThan(860);
    expect(parts.every(m=>m.width===1080)).toBe(true);
    expect(full.height).toBe(Math.round(parts.reduce((sum,m)=>sum+m.height!,0)*full.width!/1080));
  }
  expect([checks,orders,plans]).toEqual([1,11,1]);
});

test('내 프로젝트에서 기존 상세페이지 검색, 최신본 편집, 뒤로 가기와 계정 분리', async ({page}) => {
  const {studio, paid} = await start(page);
  const preview = studio.frameLocator('iframe');
  await expect(sectionOf(preview, 'hero')).toContainText('보온 텀블러');
  await studio.getByRole('button', {name:'입력으로 돌아가기'}).click();
  await expect(studio.locator('.dcs-recent')).toHaveCount(0);
  await expect(studio.getByRole('button',{name:'새 상품으로 시작'})).toBeVisible();

  // Previous builds save just the title, timestamps and revision count in summaries.
  // Add older entries, a deleted page, and one owned by a different account.
  const id = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve,reject) => {
      const req = indexedDB.open('aiadcast-detail-pages');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['summaries','pages'],'readwrite');
    const summaries = tx.objectStore('summaries');
    const list = summaries.getAll();
    let first = '';
    list.onsuccess = () => {
      const original = list.result[0];
      first = original.id;
      const source = tx.objectStore('pages').get([original.scope,first]);
      source.onsuccess = () => {
        for (let i=1; i<=12; i++) {
          const name = i===1 ? original.name : i===12 ? '다른 계정 상품' : '이전 코트 '+i;
          const id = 'dp-history-'+i;
          const scope = i===12 ? 'other' : original.scope;
          const updatedAt = new Date(Date.parse(original.updatedAt)-i*60000).toISOString();
          summaries.put({name,id,scope,updatedAt,versions:1});
          if (i===1 || i===12) {
            const version = structuredClone(source.result.versions[0]);
            version.page.projectId = id;
            version.page.product.name = name;
            version.page.blocks[0].title = [i===1 ? '이전 상품 문구' : '다른 계정 상품'];
            tx.objectStore('pages').put({name,id,scope,updatedAt,versions:[version]});
          }
        }
      };
    };
    await new Promise<void>((resolve,reject) => {tx.oncomplete=()=>resolve(); tx.onabort=()=>reject(tx.error);});
    db.close();
    return first;
  });
  const requests = paid.length;
  await page.locator('.mobile-app-nav').getByRole('link',{name:'내 프로젝트'}).click();
  await page.getByRole('button',{name:'상세페이지',exact:true}).click();
  const list = page.locator('.detail-history');
  const rows = list.locator('.detail-history-open');
  const tab = page.getByRole('button',{name:'상세페이지',exact:true});
  await expect(tab).toHaveAttribute('aria-pressed','true');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('보온 텀블러');
  await expect(rows.nth(1)).toContainText('보온 텀블러');
  expect(await rows.nth(1).locator('time').textContent()).not.toEqual(await rows.first().locator('time').textContent());
  await list.getByRole('button',{name:'상세페이지 더 보기'}).click();
  await expect(rows).toHaveCount(12);
  await expect(list).not.toContainText('다른 계정 상품');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  const search = list.getByLabel('상세페이지 검색');
  await search.fill('이전 코트 11');
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(studio.getByRole('alert')).toContainText('열지 못했어요');
  const back = studio.getByRole('button',{name:'내 프로젝트로 돌아가기'});
  await back.click();
  await expect(search).toHaveValue('이전 코트 11');
  await search.fill('텀블러');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).click();
  await expect(sectionOf(preview,'hero')).toContainText('이전 상품 문구');
  await page.goBack();
  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await expect(sectionOf(preview,'hero')).toContainText('보온 텀블러');
  await sectionOf(preview,'features').click();
  const dialog = page.getByRole('dialog',{name:'선택 이유 고치기'});
  await dialog.getByLabel('이유 1').fill('편리한 원터치 뚜껑');
  await dialog.getByRole('button',{name:'완료'}).click();
  await back.click();
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(tab).toHaveAttribute('aria-pressed','true');
  await rows.first().click();
  await expect(sectionOf(preview,'features')).toContainText('편리한 원터치 뚜껑');
  await studio.getByRole('button',{name:'입력 고치고 다시 만들기'}).click();
  await expect(studio.getByLabel('상세설명')).toHaveValue(/오후까지 따뜻하게/);
  await back.click();
  await page.getByRole('button',{name:'이미지',exact:true}).click();
  await expect(page.locator('.project-import')).toBeVisible();
  await tab.click();
  await expect(rows.first()).toContainText('보온 텀블러');
  // A direct link, even with someone else's scope appended, must never cross accounts.
  await page.goto('/#projects?media=detail&open=dp-history-12&scope=other');
  await expect(studio.getByRole('alert')).toContainText('열지 못했어요');
  await expect(studio.locator('iframe')).toHaveCount(0);
  await back.click();
  await expect(rows.first()).toBeVisible();
  page.once('dialog',d=>d.accept());
  await list.locator('li').first().getByRole('button',{name:/기기에서 지우기/}).click();
  await search.fill('텀블러');
  await expect(rows).toHaveCount(1);
  expect(id).toMatch(/^dp/);
  expect(paid).toHaveLength(requests);
});

test('새 화보 전체 지면을 검토하고 가려진 여백을 풀어 원본과 구분해 저장한다',async({page})=>{
  test.setTimeout(90_000);
  const {normalizeDetailPageRequest,runDetailPagePlan}=await import('../server/detail-page-planner.mjs');
  const labels=['밤의 시작','물방울의 결','볼을 따라','한 병의 구성'];
  const direction={category:'beauty',subject:'나이트 세럼',item:'나이트 세럼',brand:'',makeName:false,referenceOnly:false,
    identity:'남색 스포이트 병',lighting:'남색에서 여명으로',palette:'midnight',look:'ritual',story:'routine',
    concept:{ideas:['밤의 빛','물의 표면','하루의 리듬'],pick:0,motif:'달빛에서 아침으로',headline:'밤을 여는 한 방울'},
    shots:['cover','detail','use','finish'].map((role,i)=>({role,label:labels[i],views:['p1'],scene:labels[i]+' 장면',benefit:labels[i]+' 설명',
      art:{purpose:['opening','material','application','finish'][i],tone:i>1?'paper':'ink',edge:'top',skills:['backlighting-glow','glass']}}))};
  let shots=0,checks=0,plans=0,proofs=0;
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans**',async route=>{
    const r=route.request().postDataJSON().request;
    const input=normalizeDetailPageRequest(r);
    if(r.checkOnly){
      checks++;
      expect(input.campaign.studio).toBe(true);
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    const result=await runDetailPagePlan(input,{apiKey:'offline',fetchImpl:async(_:string,init:RequestInit)=>{
      const content=JSON.parse(String(init.body)).messages[1].content;
      expect(content.filter((v:{image_url?:unknown})=>v.image_url)).toHaveLength(5);
      const proof=content.at(-1).image_url.url;
      const meta=await sharp(Buffer.from(proof.split(',')[1],'base64')).metadata();
      expect(meta.height).toBeGreaterThan(300);proofs++;
      const data={hook:'밤을 여는 한 방울',lead:'투명한 젤을 가볍게 펴 바르세요',close:'오늘 밤의 루틴',action:'나이트 세럼 담기',
        captions:labels.slice(1).map((title,i)=>({title,line:title+'을 담아요',photoId:'p'+(i+2)})),safeEdges:['none','top','none','none']};
      return Response.json({usage:{prompt_tokens:100,completion_tokens:100},choices:[{message:{content:JSON.stringify(data)}}]});
    }});
    expect(result.page.campaign.frames[0].edge).toBe('none');
    expect(JSON.stringify(result.page)).not.toContain(input.campaign.proof);
    return route.fulfill({json:{requestId:r.requestId,state:'completed',charged:true,credits:5,page:result.page}});
  });
  await page.route('**/api/generations**',async route=>{
    if(route.request().url().endsWith('/accept'))return route.fulfill({json:{ok:true}});
    expect(route.request().postDataJSON().request.brief).toContain('backlighting-glow,glass');
    ++shots;
    const data=await sharp({create:{width:512,height:640,channels:3,background:{r:shots*40,g:60,b:66}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    const dataUrl='data:image/png;base64,'+data.toString('base64');
    await route.fulfill({json:{job:{id:'job'+shots,projectId:'p',state:'ready',artifactId:hash,artifact:{id:hash,sha256:hash,dataUrl,width:512,height:640,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByLabel('상품/서비스명').fill('나이트 세럼');
  await studio.getByLabel('상품/서비스의 장점').fill('투명한 젤\n용량: 30 mL');
  await studio.getByRole('button',{name:'AI로 완성하기 · 25크레딧'}).click();
  const frame=studio.frameLocator('iframe');
  await expect(frame.locator('.s-hero.s-none')).toContainText('밤을 여는 한 방울',{timeout:25000});
  await expect(frame.locator('.s-close')).toContainText('나이트 세럼 담기');
  await expect(frame.locator('img')).toHaveCount(4);
  expect([shots,checks,plans,proofs]).toEqual([4,1,1,1]);
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:50000}),studio.getByRole('button',{name:'이미지로 받기'}).click()]);
  const jpgs=readStoreZip(readFileSync((await download.path())!));
  expect(jpgs.length).toBe(7);
  expect((await sharp(jpgs[0].bytes).metadata()).width).toBe(1080);
  expect([shots,checks,plans,proofs]).toEqual([4,1,1,1]);
});

for (const admin of [false,true]) test('화보 공급 한도 · 3장 보존 및 '+(admin?'남은 장면만 명시적으로 재시도':'기기 초안 복구'),async({page})=>{
  const direction={category:'living',subject:'텀블러',item:'아침 텀블러',brand:'',makeName:false,referenceOnly:true,
    look:'daylight',identity:'은색 뚜껑',lighting:'아침 햇살',palette:'ice',
    shots:['cover','detail','use','finish'].map((role,i)=>({role,views:['p1'],label:'사진 '+i,scene:'촬영 '+i}))};
  const ids:string[]=[];
  let plans=0,checks=0;
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,wallet:{...fixtureStatus.wallet,unlimited:admin},
    detailPagePlan:{available:true,credits:5,campaignVersion:3},generation:{enabled:true,creditQuote:admin?
      {unit:'legacy-ticket',amount:0,policy:'legacy-accept-v1'}:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans',route=>{
    const r=route.request().postDataJSON().request;
    if (r.checkOnly) {
      checks++;
      return route.fulfill({json:{requestId:r.requestId,state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    expect(r.photos).toHaveLength(4);
    return route.fulfill({json:confirmed(r)});
  });
  await page.route('**/api/generations',async route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{jobs:[]}});
    ids.push(route.request().postDataJSON().requestId);
    if(ids.length===4)return route.fulfill({json:{job:{state:'failed',errorCode:admin?'PROVIDER_BALANCE_EXHAUSTED':'PROVIDER_QUOTA_EXHAUSTED'}}});
    const data=await sharp({create:{width:512,height:512,channels:3,background:{r:ids.length*35,g:80,b:100}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    await route.fulfill({json:{job:{id:'job'+ids.length,state:'accepted',artifactId:hash,
      artifact:{id:hash,sha256:hash,dataUrl:'data:image/png;base64,'+data.toString('base64'),width:512,height:512,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles([png('tumbler-front.png')]);
  await studio.getByLabel('상품/서비스명').fill('아침 텀블러');
  await studio.getByRole('button',{name:'AI로 완성하기 · '+(admin?0:25)+'크레딧'}).click();
  await expect(studio.locator('.dcs-error')).toContainText(admin?'공급사 잔액 소진으로 진행할 수 없습니다.':'앱 크레딧을 충전할 필요는 없어요');
  await expect(studio.locator('.dcs-draft-photos img')).toHaveCount(3);
  await expect(studio.getByRole('button',{name:/이 3장으로 초안 열기/})).toBeVisible();
  await expect(studio).not.toContainText('다시 눌러');
  expect([checks,ids.length,plans]).toEqual([1,4,0]);
  if(admin){
    await studio.getByRole('button',{name:/남은 1장 이어서 만들기/}).click();
    await expect(studio.locator('.dcs-notice')).toContainText('기존 장면 3장 재사용');
    expect([checks,ids.length,new Set(ids).size,plans]).toEqual([1,5,5,1]);
  }else{
    await studio.getByRole('button',{name:/이 3장으로 초안 열기/}).click();
    await expect(studio.frameLocator('iframe').locator('img')).toHaveCount(3);
    await page.reload();
    await expect(studio.getByText('최근 만든 상세페이지')).toHaveCount(0);
    await page.goto('/#projects?media=detail');
    await page.locator('.detail-history-open').filter({hasText:'편집용 초안'}).click();
    await expect(studio.frameLocator('iframe').locator('img')).toHaveCount(3);
    expect([checks,ids.length,plans]).toEqual([1,4,0]);
  }
});

test('원본 고정 화보는 실물 사진을 유지하고 확대 위치를 편집해 저장한다',async({page})=>{
  test.setTimeout(90_000);
  const {normalizeDetailPageRequest,runDetailPagePlan}=await import('../server/detail-page-planner.mjs');
  await page.route('**/api/status',route=>route.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  let orders=0,paid=0;
  await page.route('**/api/generations**',r=>{orders++;return r.abort();});
  await page.route('**/api/detail-pages/plans**',async route=>{
    const req=route.request().postDataJSON().request;
    expect(req.campaign).toEqual({count:1,originals:true});
    paid++;
    const result=await runDetailPagePlan(normalizeDetailPageRequest(req),{apiKey:'fixture',fetchImpl:async()=>Response.json({
      usage:{prompt_tokens:10,completion_tokens:10},choices:[{message:{content:JSON.stringify({
        brand:'',story:'craft',look:'atelier',palette:'emerald',hook:'짙은 초록',lead:'은빛 위에 놓인 녹색',close:'손목 위의 투톤',action:'시계 살펴보기',
        views:[{id:'p1',surface:'front',visible:'막대 눈금',tone:'ink',purpose:'opening',treatment:'auto',title:'',line:'',
          detail:{show:true,x:46,y:51,title:'다이얼의 색',line:'밝은 눈금과 대비됩니다.'}}]
      })}}]})});
    return route.fulfill({json:{state:'completed',charged:true,credits:5,requestId:req.requestId,page:result.page}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByLabel('상품/서비스명').fill('그린 손목시계');
  await studio.getByLabel('상품/서비스의 장점').fill('녹색 다이얼과 은빛 밴드');
  await expect(studio.getByText('원본 고정 화보',{exact:true})).toBeVisible();
  await expect(studio.getByRole('button',{name:'올린 사진만 사용하기',pressed:true})).toBeVisible();
  await studio.getByRole('button',{name:'AI로 완성하기 · 5크레딧'}).click();
  const frame=studio.frameLocator('iframe');
  await expect(studio.getByRole('button',{name:/기존 구성|화보형 구성|상품별 구성/})).toHaveCount(0);
  await expect(studio.getByRole('button',{name:'모션으로 받기'})).toBeEnabled();
  const zoom=frame.locator('.s-loupe');
  await expect(zoom).toBeVisible({timeout:15000});
  expect(await zoom.locator('img').getAttribute('src')).toEqual(await frame.locator('.s-hero img').getAttribute('src'));
  // The outer page scrolls, not the scaled iframe. Bring the actual photo
  // above the sticky download controls before clicking it.
  await zoom.evaluate(el=>el.ownerDocument.fonts.ready.then(()=>true));
  const lens=await zoom.boundingBox();
  await page.evaluate(y=>window.scrollBy(0,y-innerHeight/2),lens!.y+lens!.height/2);
  await expect.poll(async()=>{
    const box=await zoom.boundingBox(),foot=await studio.locator('.dcs-foot').boundingBox();
    return !!box && !!foot && box.y+box.height/2<foot.y;
  }).toBe(true);
  await zoom.click();
  await expect(page.getByLabel('확대 위치 좌우')).toBeVisible();
  await page.getByLabel('확대 위치 좌우').fill('55');
  await page.getByRole('button',{name:'완료',exact:true}).click();
  await expect(zoom).toHaveAttribute('style',/--x:55%/);
  const [file]=await Promise.all([page.waitForEvent('download'),studio.getByRole('button',{name:'이미지로 받기'}).click()]);
  const entries=readStoreZip(readFileSync((await file.path())!));
  expect(entries.length).toBeGreaterThanOrEqual(4);
  expect((await sharp(entries[0].bytes).metadata()).width).toBe(1080);
  expect([orders,paid]).toEqual([0,1]);

  await studio.getByRole('button',{name:'모션 보기'}).click();
  const canvas=studio.locator('.dcs-movie canvas');
  await expect(canvas).toBeVisible({timeout:15000});
  await expect(canvas).toHaveAttribute('aria-label',/금속 광택/);
  await studio.getByRole('button',{name:'모션 일시정지'}).click();
  const seek=studio.getByLabel('모션 재생 위치');
  // Both timestamps are within the opening hold. Any pixel difference
  // must come from the reflection, not scrolling or a new photograph.
  const frameAt=async(t:string)=>{
    await seek.fill(t);
    return canvas.evaluate(el=>{
      const c=el as HTMLCanvasElement;
      const pixels=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
      let hash=0;
      for(let i=0;i<pixels.length;i+=64)hash=Math.imul(hash^pixels[i],16777619);
      return hash;
    });
  };
  expect(await frameAt('0.7')).not.toEqual(await frameAt('1.5'));
  await studio.getByRole('button',{name:'모션으로 받기'}).click();
  await studio.getByRole('button',{name:'취소',exact:true}).click();
  await expect(studio.getByRole('button',{name:'이미지로 받기'})).toBeEnabled();
  const [clip]=await Promise.all([page.waitForEvent('download',{timeout:45000}),studio.getByRole('button',{name:'모션으로 받기'}).click()]);
  expect(clip.suggestedFilename()).toMatch(/-motion\.(mp4|webm)$/);
  const movie=readFileSync((await clip.path())!);
  expect(movie.length).toBeGreaterThan(4096);
  if(clip.suggestedFilename().endsWith('.webm'))expect(movie.subarray(0,4).toString('hex')).toEqual('1a45dfa3');
  else expect(movie.toString('ascii',4,8)).toEqual('ftyp');
  expect([orders,paid]).toEqual([0,1]);
});

for(const reload of [false,true])test('모니터 10장 · 4번 탈락 후 '+(reload?'9장 초안에서 빠진 번호만 복구':'중단 없이 대체 구도와 원래 순서 완성'),async({page},info)=>{
  test.setTimeout(90000);
  const {normalizeDetailPageRequest}=await import('../server/detail-page-planner.mjs');
  const {buildCampaignPage}=await import('../server/detail-campaign.mjs');
  const labels=['넓은 시야','게임 속 움직임','색의 깊이','얇은 테두리','화면 곡선','작업 공간','영화 한 편','받침대 마감','책상 배치','나의 화면'];
  const backup={label:'책상 위 실루엣',scene:'옆에서 바라본 화면과 책상의 수평선',benefit:'책상에 놓인 화면의 가로 폭을 가늠해요'};
  const finalLabels=labels.map((s,i)=>!reload && i===3?backup.label:s);
  const roles=['cover','use','detail','detail','alternate','context','use','detail','context','finish'];
  const direction={publication:{finish:'carbon'},category:'tech',subject:'초와이드 모니터',item:'Arc49 QD',brand:'Verona',makeName:true,referenceOnly:true,
    look:'performance',identity:'가로로 긴 곡면 화면',lighting:'차분한 회색',palette:'ice',
    concept:{ideas:['깊이','거리','공간'],pick:0,motif:'빛의 경계',headline:'경계를 넓히다'},
    shots:roles.map((role,i)=>({role,topic:i===1?'width':i===5?'split':'scene',label:labels[i],scene:labels[i]+' 원래 연출',benefit:labels[i]+' 특징',views:['p1'],
      alternative:labels[i]+' 새로운 시점',...(i===3?{substitute:backup}:{}),art:{purpose:i===0?'opening':role==='detail'?'material':'experience',
        skills:['studio-key-fill'],tone:'ink',edge:'none'}}))};
  const timeline:number[]=[],accepted=new Map<number,string>();
  let checks=0,plans=0;
  const attempts=new Set<string>();
  await page.route('**/api/status',r=>r.fulfill({json:{...fixtureStatus,detailPagePlan:{available:true,credits:5,campaignVersion:3},
    generation:{enabled:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}}}}));
  await page.route('**/api/detail-pages/plans',route=>{
    const r=route.request().postDataJSON().request;
    expect(r.campaign.count).toBe(10);
    if(r.checkOnly){
      checks++;
      expect(r.campaign.publication).toBe(true);
      if(checks===2)expect(r.sellerRequest).toContain('5번 alternate');
      return route.fulfill({json:{state:'failed',error:'AD_CHECK_DONE',charged:false,check:{claims:[],reference:{direction}}}});
    }
    plans++;
    expect(accepted.size).toBe(10);
    expect(r.photos.map((p:{alt:string})=>p.alt)).toEqual(finalLabels);
    expect(r.campaign.direction.shots.map((s:{label:string})=>s.label)).toEqual(finalLabels);
    const captions=finalLabels.slice(1).map((title,i)=>({photoId:'p'+(i+2),title,line:title+'의 모습을 살펴보세요.'}));
    const result=buildCampaignPage(normalizeDetailPageRequest(r),{
      hook:'넓어진 시야',lead:'한 화면에 펼쳐진 게임 속 세계',close:'눈앞에 펼쳐지는 공간',action:'모니터 살펴보기',
      captions,safeEdges:labels.map(()=>'none')});
    return route.fulfill({json:{requestId:r.requestId,state:'completed',charged:true,credits:5,page:result}});
  });
  await page.route('**/api/generations',async route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{jobs:[]}});
    const {request,requestId}=route.request().postDataJSON();
    const isBackup=request.brief.includes(' · '+backup.label+' / ');
    const n=isBackup?4:labels.findIndex(label=>request.brief.includes(' · '+label+' / '))+1;
    expect(n).toBeGreaterThan(0);
    expect(accepted.has(n)).toBe(false);
    expect(attempts.has(requestId)).toBe(false);
    attempts.add(requestId);
    timeline.push(n);
    if(n===5){
      await expect(page.locator('.dcs-foot [role=status]')).toContainText('4번은 나머지 사진');
      await expect(page.locator('.dcs-progress')).toContainText('3/10장 완성');
      if(process.env.DP_SAVE_DIR)await page.locator('.dcs-foot').screenshot({path:process.env.DP_SAVE_DIR+'/'+info.project.name+'-auto.png'});
    }
    if(n===4 && checks===1){
      const pass=timeline.filter(v=>v===4).length;
      if(pass===2){
        expect(request.brief).toContain('얇은 테두리 새로운 시점');
        expect(request.brief).not.toContain('얇은 테두리 원래 연출');
        await expect(page.locator('.dcs-progress')).toContainText('9/10장 완성');
      }
      expect(isBackup).toBe(pass===4);
      if(isBackup){
        expect(request.brief).toContain(backup.scene);
        expect(request.brief).not.toContain(labels[3]);
      }
      if(pass<4 || reload)return route.fulfill({json:{job:{state:'failed',errorCode:'DETAIL_SHOT_REJECTED',
        billingStatus:'released',creditCaptured:false}}});
    }
    const data=await sharp({create:{width:512,height:512,channels:3,background:{r:n*21,g:90,b:135}}}).png().toBuffer();
    const hash=createHash('sha256').update(data).digest('hex');
    const dataUrl='data:image/png;base64,'+data.toString('base64');
    accepted.set(n,dataUrl);
    return route.fulfill({json:{job:{id:'shot-'+n,state:'accepted',artifactId:hash,creditCaptured:true,
      artifact:{id:hash,sha256:hash,dataUrl,width:512,height:512,role:'creative'}}}});
  });
  await page.goto('/#detail-page');
  const studio=page.locator('.dcs');
  await studio.locator('input[type=file]').setInputFiles(png('tumbler-front.png'));
  await studio.getByRole('radio',{name:'AI로 짓기'}).check();
  await studio.getByLabel('분야').selectOption('tech');
  await studio.getByLabel('상품/서비스의 장점 · 상세설명').fill('1. 32:9 화면비\n2. PBP\n3. 144Hz');
  await studio.getByRole('button',{name:'10장',exact:true}).click();
  await studio.getByRole('button',{name:'AI로 완성하기 · 55크레딧'}).click();
  if(reload){
    await expect(studio.getByRole('alert')).toContainText('10장 중 9장 완성',{timeout:30000});
    expect([accepted.size,checks,plans]).toEqual([9,1,0]);
    await expect(studio.getByRole('img',{name:'완성한 화보 4번'})).toHaveCount(0);
    await expect(studio.getByRole('img',{name:'완성한 화보 10번'})).toBeVisible();
    await page.reload();
    await page.goto('/#projects?media=detail');
    await page.locator('.detail-history-open').filter({hasText:'Arc49'}).first().click();
    await studio.getByRole('button',{name:'이어서 만들기',exact:true}).click();
    await studio.getByRole('button',{name:'총 10장으로 완성하기 · 10크레딧'}).click();
  }
  await expect(studio.locator('.dcs-notice')).toContainText(reload?'기존 장면 9장 재사용':'55크레딧 사용',{timeout:30000});
  expect(timeline).toEqual([1,2,3,4,5,6,7,8,9,10,4,4,4,...(reload?[4]:[])]);
  expect([accepted.size,checks,plans]).toEqual([10,reload?2:1,1]);
  const images=studio.frameLocator('iframe').locator('img');
  await expect(images).toHaveCount(10);
  expect(await images.evaluateAll(els=>els.map(e=>e.getAttribute('src')))).toEqual(labels.map((_,i)=>accepted.get(i+1)));
  const frame=studio.frameLocator('iframe');
  await expect(frame.locator('.pub-display img')).toHaveCount(10);
  await expect(frame.locator('[data-diagram]')).toHaveCount(2);
  await expect(frame.locator('.pub-compare')).toContainText('32:9');
});
