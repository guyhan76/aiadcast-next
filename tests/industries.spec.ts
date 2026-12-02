import {test,expect,type Page} from '@playwright/test';
import {protectedScreen,mockSession} from './helpers/authenticated-session';
// This spec exercises protected screens; guest/login contracts stay in their dedicated specs.
test.beforeEach(async({page})=>{await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));await protectedScreen(page,mockSession('protected-industries'));});
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {adFields,sportGroups} from '../src/ad-fields';
import {selectIndustry,selectCreationIndustry} from './helpers/industry';
async function backup(page:Page){const d=page.waitForEvent('download');await page.getByRole('button',{name:'프로젝트 백업',exact:true}).click();return JSON.parse(await readFile((await(await d).path())!,'utf8'));}
test('all current industries remain available through grouped product and service choices',async({page})=>{
 test.setTimeout(90_000);
 await page.goto('/#create');const wizard=page.locator('.create-page'),picker=wizard.locator('.ad-field-picker');
 await expect(picker.getByRole('group',{name:'광고 유형'}).getByRole('button')).toHaveCount(2);
 for(const kind of ['product','service'] as const){
  await picker.getByRole('button',{name:kind==='product'?'상품':'서비스',exact:true}).click();
  const fields=adFields.filter(field=>field.kind===kind),select=picker.getByRole('combobox',{name:'분야',exact:true});
  await expect(select.locator('option:not([disabled])')).toHaveCount(fields.length);
  expect(await select.locator('option:not([disabled])').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(fields.map(field=>field.id));
  for(const field of fields){
   await select.selectOption(field.id);await expect(select).toHaveValue(field.id);
   const items=picker.getByRole('combobox',{name:'세부 업종',exact:true});
   const expected=field.id==='sports'?[...sportGroups.flatMap(g=>field.items.filter(item=>item.group===g.id&&!item.other)),...field.items.filter(item=>item.other)]:field.items;
   await expect(items.locator('option:not([disabled])')).toHaveCount(expected.length);
   expect(await items.locator('option:not([disabled])').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(expected.map(item=>item.id));
   for(const item of expected){await items.selectOption(item.id);await expect(items).toHaveValue(item.id);if(kind==='service')await expect(wizard.getByLabel('규격 형식')).toHaveCount(0);}
  }
 }
 for(const width of [320,390,768]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
});
async function mockQuotedSubmission(page:Page){
 const admitted=new Set<string>();
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,photoPurposes:true,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:100,reserved:0}},budget:{limitMicros:1000000}}}));
 await page.route('**/api/generations',r=>{
  if(r.request().method()!=='POST')return r.fallback();
  const body=r.request().postDataJSON();
  expect(body.batch.quote.creditsUsed).toBe(5);
  expect(body.requestId).toBe(body.batch.id);
  expect(admitted.has(body.requestId)).toBe(false);
  expect(body.request.subjectType).toBe('service');
  admitted.add(body.requestId);
  return r.fulfill({status:202,json:{id:body.requestId}});
 });
 await page.route('**/api/ad-batches/*',r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!;
  expect(admitted.has(id)).toBe(true);
  return r.fulfill({json:{id,jobs:[]}});
 });
 return async function submit(){
  const before=admitted.size;
  const acknowledgment=page.getByRole('checkbox',{name:/위 내용을 확인했으며/});
  if(await acknowledgment.isVisible()){
   await acknowledgment.check();
   await page.getByRole('button',{name:'확인하고 진행',exact:true}).click();
  }
  await page.locator('.create-page').getByRole('button',{name:'광고 생성',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'광고 생성 확인'});
  await expect(dialog.locator('dd')).toHaveText(['100','5','95']);
  expect(admitted.size).toBe(before);
  await dialog.getByRole('button',{name:'확인',exact:true}).click();
  await expect.poll(()=>admitted.size).toBe(before+1);
  await expect(page).toHaveURL(/#studio$/);
 };
}
test('service industries can submit a brief without attaching a photo', async ({page}) => {
 test.setTimeout(90_000);
 const submit=await mockQuotedSubmission(page);
 for (const category of ['pilates','lodging','hospital','banking','tarot','astrology','myeongri','sinjeom']) {
  await page.goto('/#create');
  const wizard = page.locator('.create-page');
  await selectCreationIndustry(wizard,category);
  await expect(wizard.getByRole('heading', {name:/사진 첨부.*선택/})).toBeVisible();
  await expect(wizard.getByLabel('규격 형식')).toHaveCount(0);
  await wizard.getByLabel('서비스명', {exact:true}).fill(category+' 안내');
  await wizard.getByRole('textbox', {name:'상세설명', exact:true}).fill(category+' 서비스 안내');
  await submit();
 }
});
test('optional purpose and requests remain editable and persist through backup',async({page})=>{
 const submit=await mockQuotedSubmission(page);
 await page.goto('/#create');const wizard=page.locator('.create-page');await selectCreationIndustry(wizard,'pilates');await wizard.getByRole('textbox',{name:'상세설명',exact:true}).fill('조용한 필라테스 수업');await wizard.getByLabel('서비스명',{exact:true}).fill('온 필라테스');await wizard.getByLabel('목적 선택').selectOption('offer');await expect(wizard.locator('.creative-look-card')).toHaveCount(0);await wizard.getByRole('textbox',{name:'추가 요청',exact:true}).fill('조용한 스튜디오');for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}await wizard.getByLabel('참조사진 추가').setInputFiles({name:'studio.png',mimeType:'image/png',buffer:await sharp({create:{width:400,height:300,channels:4,background:'#b87844'}}).png().toBuffer()});await submit();await page.goto('/#editor');const saved=await backup(page);expect(saved.campaign.creative).toMatchObject({look:'auto',directionId:'offer',note:'조용한 스튜디오'});
});

test('legacy fortune JSON and device projects keep their source and copy with migrated industries',async({page})=>{
 await page.goto('/#editor');await page.locator('.editor-details>summary').click();const bytes=await sharp({create:{width:400,height:300,channels:4,background:'#b87844'}}).png().toBuffer();
 await page.locator('.editor-container').getByLabel('참조사진 추가').setInputFiles({name:'original.png',mimeType:'image/png',buffer:bytes});await expect(page.locator('.editor-container .feedback[role="status"]')).toContainText('원본 사진');
 const legacy=await backup(page);if(legacy.campaign)delete legacy.campaign.creative;
 legacy.copy.ko.title='고객이 작성한 제목';legacy.background.color='#ffeedd';legacy.productProfile.category='fortunehouse';
 const confirmImport=page.waitForEvent('dialog').then(async dialog=>{expect(dialog.type()).toBe('confirm');expect(dialog.message()).toBe('저장하지 않은 편집을 닫고 프로젝트를 불러올까요?');await dialog.accept();});
 await page.getByLabel('프로젝트 파일 선택').setInputFiles({name:'legacy-project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});await confirmImport;await expect(page.locator('.editor-container .feedback[role="status"]')).toContainText('프로젝트를 열었습니다');
 const loaded=await backup(page);expect(loaded.copy).toEqual(legacy.copy);expect(loaded.background).toEqual(legacy.background);expect(loaded.product).toEqual(legacy.product);expect(loaded.productProfile).toEqual({...legacy.productProfile,category:'myeongri'});
 const deviceProject={...legacy,id:'legacy-divination-device',name:'이전 신점 프로젝트',productProfile:{...legacy.productProfile,category:'divination'}};
 await page.evaluate(async project=>{
  const database=await new Promise<IDBDatabase>((resolve,reject)=>{const request=indexedDB.open('aiadcast-editor-protected-industries',1);request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  try{await new Promise<void>((resolve,reject)=>{const transaction=database.transaction('projects','readwrite');transaction.objectStore('projects').put(project);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});}finally{database.close();}
 },deviceProject);
 await page.reload();await page.locator('.editor-details>summary').click();await page.getByRole('button',{name:'저장한 작업',exact:true}).click();await page.getByRole('button',{name:/이전 신점 프로젝트/}).click();
 const migrated=await backup(page);expect(migrated.productProfile).toEqual({...legacy.productProfile,category:'sinjeom'});expect(migrated.copy).toEqual(legacy.copy);expect(migrated.product).toEqual(legacy.product);expect(migrated.dimensions).toEqual(legacy.dimensions);
 const picker=page.locator('.editor-container:visible').getByRole('group',{name:'업종 선택',exact:true});
 await picker.getByRole('button',{name:/업종 변경/}).click();await expect(picker.getByRole('button',{name:'서비스',exact:true})).toHaveAttribute('aria-pressed','true');
 await picker.getByRole('button',{name:'상품',exact:true}).click();await picker.getByRole('button',{name:'포장재 업종 그룹',exact:true}).click();
 const browsing=await backup(page);expect(browsing.productProfile).toEqual(migrated.productProfile);expect(browsing.copy).toEqual(migrated.copy);expect(browsing.product).toEqual(migrated.product);expect(browsing.dimensions).toEqual(migrated.dimensions);
 await selectIndustry(page,'corporate');
 const options=page.locator('.editor-container:visible .creative-options-compact');await options.locator(':scope > summary').click();
 await expect(options.locator('.creative-look-card')).toHaveCount(0);await options.getByRole('textbox',{name:'요청사항 선택',exact:true}).fill('장비 구조를 잘 보여주세요.');let updated=await backup(page);
 expect(updated.copy).toEqual(legacy.copy);expect(updated.product).toEqual(legacy.product);expect(updated.dimensions.width).toBe(legacy.dimensions.width);expect(updated.productProfile.specType).toBe('none');
 await options.getByRole('button',{name:'추천 문구 적용',exact:true}).click();updated=await backup(page);expect(updated.copy.ko.title).not.toBe(legacy.copy.ko.title);expect(updated.copy.en).toEqual(legacy.copy.en);expect(updated.product).toEqual(legacy.product);
});


