import {test,expect} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {generationMatchKey} from '../src/generation-match';
import {normalizeGenerationRequest} from '../server/generation-service.mjs';

const imageFirst=process.env.VITE_AIADCAST_RELEASE_CHANNEL==='image-first';
test('launch channel keeps image routes and deliberately defers unreleased creation modes',async({page})=>{
 await protectedScreen(page,mockSession('image-launch-routes'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/'))writes.push(r.url());});
 const choices=page.locator('.creation-choices');
 async function startFromProjects(){
  await page.goto('/#projects');
  await page.locator('.projects-heading').getByRole('button',{name:'새 광고',exact:true}).click();
  await expect(page).toHaveURL(/#home$/);
 }
 await startFromProjects();
 // 상세페이지 만들기가 출시 화면에 포함된다(2026-12-12).
 await expect(choices.getByRole('link')).toHaveCount(3);
 await choices.getByRole('link',{name:imageFirst?'원페이지 광고 이미지 만들기':'피드 광고 만들기',exact:true}).click();
 await expect(page.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'피드 광고 형식',exact:true})).toHaveCount(imageFirst?0:1);
 if(imageFirst){
  await startFromProjects();
  await choices.locator('a[href="#carousel"]').click();
  const carousel=page.locator('.consumer-create');
  await expect(carousel.getByRole('heading',{name:'캐러셀 이미지 만들기'})).toBeVisible();
  await expect(carousel.getByRole('combobox',{name:'출력 비율'})).toHaveValue('4:5');
  await expect(carousel.getByRole('combobox',{name:'캐러셀 장수'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'이미지·모션 카드'})).toHaveCount(0);
  for(const route of ['feed-motion','shortform','carousel-media','video']){
   await page.goto('/#'+route);await expect(choices.getByRole('link')).toHaveCount(3);
   await expect(page.locator('.feed-motion,.sf-page,.vd-page')).toHaveCount(0);
  }
 }
 await page.goto('/#projects');
 await expect(page.getByRole('heading',{name:'내 프로젝트',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'영상',exact:true})).toHaveCount(imageFirst?0:1);
 for(const route of ['checkout','plans']){
  await page.goto('/#'+route);
  const actions=page.locator('.checkout-creator-actions');
  await expect(actions.getByRole('link',{name:'광고 이미지 만들기',exact:true})).toHaveAttribute('href','#create');
  const videoLink=actions.getByRole('link',{name:'광고 영상 만들기',exact:true});
  if(imageFirst)await expect(videoLink).toHaveCount(0);
  else await expect(videoLink).toHaveAttribute('href','#video');
 }
 expect(writes).toEqual([]);
});

test('Korean home cards keep wide photos and complete captions at mobile and desktop widths', async ({page}) => {
 test.skip(!imageFirst);
 await protectedScreen(page,mockSession('image-home-copy'));
 await page.addInitScript(() => localStorage.setItem('aiadcast.ui-language','ko'));
 await page.goto('/#home');
 const choices = page.locator('.creation-choices');
 await expect(choices.locator('img')).toHaveCount(3);
 await choices.evaluate(nav => Promise.all(Array.from(nav.querySelectorAll('img'), image => image.decode())));
 await page.evaluate(() => document.fonts.ready);
 for (const width of [320, 360, 390, 412, 430, 1280]) {
  await page.setViewportSize({width, height: 800});
  const photoWidths: number[] = [];
  for (const [title, detail] of [
   ['원페이지\n광고 이미지 만들기', '사진과 정보로 만드는 1장 이미지'],
   ['캐러셀\n광고 이미지 만들기', '사진과 정보로 만드는 다중 이미지'],
   ['상세페이지\n만들기', '사진과 정보로 만드는 상세페이지'],
  ]) {
   const card = choices.getByRole('link', {name: title.replace('\n',' '), exact: true});
   await expect(card).toHaveAccessibleDescription(detail);
   await expect(card.locator('strong')).toHaveJSProperty('innerText', title);
   const layout = await card.evaluate(link => {
    const bounds = link.getBoundingClientRect();
    const photo = link.querySelector('img')!.getBoundingClientRect();
    const lines = (selector: string) => {
     const range = document.createRange();
     range.selectNodeContents(link.querySelector(selector)!);
     return Array.from(range.getClientRects()).filter(rect => rect.width > 0);
    };
    const heading = lines('strong'), caption = lines('span');
    return {
     width: photo.width, share: photo.width / bounds.width, aspect: photo.width / photo.height,
     titleLines: heading.length, captionLines: caption.length,
     fits: [...heading, ...caption].every(line => line.left >= bounds.left && line.right <= photo.left
      && line.top >= bounds.top && line.bottom <= bounds.bottom) && bounds.left >= 0 && bounds.right <= innerWidth,
    };
   });
   expect(layout.share).toBeGreaterThanOrEqual(.42);
   expect(layout.aspect).toBeCloseTo(1, 1);
   expect(layout.titleLines).toBe(2);
   expect(layout.captionLines).toBeGreaterThan(0);
   expect(layout.captionLines).toBeLessThanOrEqual(2);
   expect(layout.fits).toBe(true);
   photoWidths.push(layout.width);
  }
  expect(new Set(photoWidths).size).toBe(1);
 }
});

test('image launch uses the unchanged batch endpoint, exact quote and verified image receipt',async({page})=>{
 await protectedScreen(page,mockSession('image-launch-generation'));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 const png=await sharp({create:{width:864,height:1536,channels:4,background:'#527b80'}}).png().toBuffer();
 const hash=createHash('sha256').update(png).digest('hex');
 let posts=0,accepts=0,id='',job:any;
 await page.route('**/api/generations/image-launch-job/accept',r=>{
  expect(r.request().method()).toBe('POST');
  expect(r.request().postDataJSON().artifactId).toBe(hash);
  accepts++;job={...job,state:'accepted'};
  return r.fulfill({json:{job}});
 });
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,selectiveEdit:true,selectiveEditProofVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:30,reserved:0}},budget:{limitMicros:8000000}}}));
 await page.route('**/api/ad-batches/*',r=>r.fulfill({json:{id,jobs:[{...job,artifact:null}]}}));
 await page.route('**/api/generations/image-launch-job',r=>r.fulfill({json:{job}}));
 await page.route('**/api/generations',r=>{
  if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
  posts++;const b=r.request().postDataJSON();id=b.batch.id;
  expect(b.batch.count).toBe(1);expect(b.batch.quote.creditsUsed).toBe(5);expect(b.requestId).toBe(id);expect(b.projectId).toBe(id);expect(b.request.output.format).toBe('9:16');
  const fingerprint=createHash('sha256').update(generationMatchKey(normalizeGenerationRequest(b.request))).digest('hex');
  job={id:'image-launch-job',projectId:id+'-1',mode:'creative',state:'ready',sourceHash:null,requestFingerprint:fingerprint,artifactId:hash,composition:'complete-ad',compositionKey:b.request.output.compositionKey,model:'fixture',createdAt:new Date().toISOString(),creditUnit:'credit-v2',artifact:{id:hash,sha256:hash,width:864,height:1536,role:'creative',dataUrl:'data:image/png;base64,'+png.toString('base64')}};
  return r.fulfill({json:{id}});
 });
 await page.goto('/#create');const form=page.locator('.consumer-create');
 await form.getByRole('button',{name:'서비스',exact:true}).click();
 await form.getByLabel('분야',{exact:true}).selectOption('logistics');
 await form.getByLabel('세부 업종',{exact:true}).selectOption('parcel');
 await form.getByLabel('서비스명',{exact:true}).fill('지역 택배');
 await form.getByLabel('상세설명',{exact:true}).fill('지역 배송 서비스');
 const ratio=form.locator('[data-order="8"] select').first();await expect(ratio.locator('..')).toContainText('출력 비율');await ratio.selectOption('9:16');await expect(ratio).toHaveValue('9:16');
 await form.getByRole('button',{name:'1',exact:true}).click();
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'광고 생성 확인'});await expect(dialog.locator('dd')).toHaveText(['30','5','25']);expect(posts).toBe(0);
 await dialog.getByRole('button',{name:'취소',exact:true}).click();
 await expect(dialog).toBeHidden();
 expect(posts).toBe(0);
 await expect(form.getByLabel('서비스명',{exact:true})).toHaveValue('지역 택배');
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 await expect(dialog.locator('dd')).toHaveText(['30','5','25']);
 await dialog.getByRole('button',{name:'확인',exact:true}).click();
 const preview=page.locator('.batch-grid img');
 await expect(preview).toBeVisible();
 await page.reload();
 await expect(preview).toBeVisible();
 const previewHash=await preview.evaluate(async (image:HTMLImageElement)=>{
  const bytes=await (await fetch(image.src)).arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 });
 const downloaded=page.waitForEvent('download');
 await page.getByRole('button',{name:'선택 저장 (1)',exact:true}).click();
 const file=await downloaded;
 expect(file.suggestedFilename()).toMatch(/\.png$/);
 const bytes=await readFile((await file.path())!);
 expect(createHash('sha256').update(bytes).digest('hex')).toBe(previewHash);
 const metadata=await sharp(bytes).metadata();
 expect(metadata.format).toBe('png');
 expect(metadata.width!*16).toBe(metadata.height!*9);
 expect(posts).toBe(1);
 expect(accepts).toBe(1);
});

test('Play package keeps only image and carousel creation even with a shared web update',async({page})=>{
 await protectedScreen(page,mockSession('store-launch'));
 await page.addInitScript(()=>{
  localStorage.setItem('aiadcast.ui-language','ko');
  Object.assign(window,{__AIADCAST_NATIVE_VERSION__:{versionName:'0.2.128',versionCode:130,packageName:'com.selluplabs.aiadcast.next'}});
 });
 const posts:string[]=[];
 page.on('request',r=>{if(r.method()==='POST'&&/\/api\/(?:detail-pages|generations)/.test(r.url()))posts.push(r.url());});
 await page.goto('/#detail-page');
 const choices=page.locator('.creation-choices');
 await expect(choices.getByRole('link')).toHaveCount(2);
 await expect(page.locator('.dcs,#home-detail-title')).toHaveCount(0);
 await choices.locator('a[href="#carousel"]').click();
 await expect(page.getByRole('heading',{name:'캐러셀 이미지 만들기'})).toBeVisible();
 await page.goto('/#projects?media=detail');
 await expect(page.locator('.projects-heading')).toBeVisible();
 await expect(page.locator('.project-media-switch').getByRole('button',{name:'상세페이지'})).toHaveCount(0);
 await page.goto('/#home');
 await choices.locator('#home-image-title').click();
 await expect(page.getByRole('heading',{name:'광고 이미지 만들기',exact:true})).toBeVisible();
 expect(posts).toEqual([]);
});
