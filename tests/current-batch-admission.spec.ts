import {test,expect} from '@playwright/test';
import {mockSession,protectedScreen} from './helpers/authenticated-session';

for(const mode of ['cancel','insufficient','lost-response'] as const)test('current batch admission: '+mode,async({page})=>{
 await protectedScreen(page,mockSession('batch-admission-'+mode));
 await page.addInitScript(()=>localStorage.setItem('aiadcast.ui-language','ko'));
 let posts=0,reads=0,id='';
 await page.route('**/api/status',r=>r.fulfill({json:{generation:{enabled:true,batchVersion:1,creditQuote:{unit:'credit-v2',amount:5,policy:'delivered-2026-10-18'}},wallet:{available:0,reserved:0,credits:{available:mode==='insufficient'?4:30,reserved:0}},budget:{limitMicros:8000000}}}));
 await page.route('**/api/generations',async r=>{
  if(r.request().method()!=='POST')return r.fulfill({json:{jobs:[]}});
  posts++;const body=r.request().postDataJSON();id=body.batch.id;
  expect(id).toMatch(/^ads-[a-f0-9]{64}$/);expect(body.requestId).toBe(id);expect(body.projectId).toBe(id);
  expect(body.batch.count).toBe(1);expect(body.batch.quote.creditsUsed).toBe(5);
  await r.abort('failed');
 });
 await page.route('**/api/ad-batches/*',r=>{
  reads++;expect(r.request().method()).toBe('GET');expect(r.request().url().endsWith('/'+id)).toBe(true);
  return r.fulfill({json:{id,jobs:[{id:'fixture-job',projectId:id+'-1',state:'running'}]}});
 });
 await page.goto('/#create');const form=page.locator('.consumer-create');
 await form.getByRole('button',{name:'서비스',exact:true}).click();
 await form.getByLabel('분야',{exact:true}).selectOption('logistics');
 await form.getByLabel('세부 업종',{exact:true}).selectOption('parcel');
 await form.getByLabel('서비스명',{exact:true}).fill('택배');
 await form.getByLabel('상세설명',{exact:true}).fill('지역 택배 배송 서비스');
 await form.getByRole('button',{name:'1',exact:true}).click();
 await form.getByRole('button',{name:'광고 생성',exact:true}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();expect(posts).toBe(0);
 const confirm=dialog.getByRole('button',{name:'확인',exact:true});
 if(mode==='insufficient'){await expect(confirm).toBeDisabled();expect(posts).toBe(0);return;}
 await expect(confirm).toBeEnabled();
 if(mode==='cancel'){await dialog.getByRole('button',{name:'취소'}).click();await expect(dialog).toHaveCount(0);expect(posts).toBe(0);return;}
 await confirm.click();await expect.poll(()=>reads).toBeGreaterThan(0);
 await expect(page.locator('.batch-results')).toBeVisible();expect(posts).toBe(1);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 expect(posts).toBe(1);
});
